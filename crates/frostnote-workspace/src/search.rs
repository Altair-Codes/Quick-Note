use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use ignore::WalkBuilder;
use rayon::prelude::*;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};

use crate::tree::{name_matches_exclude, WorkspaceError};

const MAX_SEARCHABLE_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_MATCHES_PER_FILE: usize = 50;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSearchOptions {
    pub query: String,
    pub case_sensitive: bool,
    pub use_regex: bool,
    pub max_total_matches: usize,
    #[serde(default)]
    pub include_patterns: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchLineMatch {
    pub line_number: usize,
    pub column: usize,
    pub match_len: usize,
    pub line_text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSearchGroup {
    pub path: String,
    pub relative_path: String,
    pub matches: Vec<SearchLineMatch>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSearchResult {
    pub groups: Vec<FileSearchGroup>,
    pub total_matches: usize,
    pub truncated: bool,
    pub cancelled: bool,
}

pub(crate) fn looks_binary(bytes: &[u8]) -> bool {
    let sample_len = bytes.len().min(4096);
    bytes[..sample_len].contains(&0)
}

fn glob_to_simple_match(pattern: &str, relative_path: &str, file_name: &str) -> bool {
    let p = pattern.trim().replace('\\', "/");
    if p.is_empty() {
        return false;
    }
    let rel_lower = relative_path.to_lowercase();
    let name_lower = file_name.to_lowercase();
    let pat_lower = p.to_lowercase();

    if !pat_lower.contains('*') {
        return name_lower == pat_lower
            || rel_lower == pat_lower
            || rel_lower.contains(&format!("/{pat_lower}/"))
            || rel_lower.starts_with(&format!("{pat_lower}/"))
            || rel_lower.ends_with(&format!("/{pat_lower}"));
    }

    // 将简单通配符 * 与 ** 转为正则（仅匹配路径/文件名）
    let mut re_str = String::from("^");
    let chars: Vec<char> = pat_lower.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '*' {
            if i + 1 < chars.len() && chars[i + 1] == '*' {
                re_str.push_str(".*");
                i += 2;
            } else {
                re_str.push_str("[^/]*");
                i += 1;
            }
        } else {
            re_str.push_str(&regex::escape(&chars[i].to_string()));
            i += 1;
        }
    }
    re_str.push('$');

    if let Ok(re) = regex::Regex::new(&re_str) {
        if pat_lower.contains('/') {
            re.is_match(&rel_lower)
        } else {
            re.is_match(&name_lower) || re.is_match(&rel_lower)
        }
    } else {
        false
    }
}

pub fn matches_pattern_filters(
    relative_path: &str,
    file_name: &str,
    include_patterns: &[String],
    exclude_patterns: &[String],
) -> bool {
    let active_includes: Vec<&str> = include_patterns
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if !active_includes.is_empty()
        && !active_includes
            .iter()
            .any(|p| glob_to_simple_match(p, relative_path, file_name))
    {
        return false;
    }

    let active_excludes: Vec<&str> = exclude_patterns
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    !active_excludes
        .iter()
        .any(|p| glob_to_simple_match(p, relative_path, file_name))
}

pub(crate) fn collect_searchable_files(
    roots: &[PathBuf],
    include_patterns: &[String],
    exclude_patterns: &[String],
    cancel_flag: &AtomicBool,
) -> Result<Vec<(PathBuf, String)>, WorkspaceError> {
    let valid_roots: Vec<&PathBuf> = roots.iter().filter(|r| r.exists() && r.is_dir()).collect();
    if valid_roots.is_empty() {
        return Err(WorkspaceError::DirectoryUnavailable(
            "工作区无有效根目录".into(),
        ));
    }

    let multi_root = valid_roots.len() > 1;
    let mut files = Vec::new();
    let mut seen = HashSet::new();

    for root in valid_roots {
        let excludes = exclude_patterns.to_vec();
        let root_name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();

        let walker = WalkBuilder::new(root)
            .hidden(false)
            .git_ignore(true)
            .git_global(true)
            .git_exclude(true)
            .filter_entry(move |entry| {
                let name = entry.file_name().to_string_lossy();
                if matches!(
                    name.as_ref(),
                    ".git" | "node_modules" | "target" | ".DS_Store" | "__pycache__"
                ) {
                    return false;
                }
                if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false)
                    && name_matches_exclude(name.as_ref(), &excludes)
                {
                    return false;
                }
                true
            })
            .build();

        for entry in walker.flatten() {
            if cancel_flag.load(Ordering::Relaxed) {
                return Ok(Vec::new());
            }
            if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                continue;
            }
            let meta = match entry.metadata() {
                Ok(m) if m.len() <= MAX_SEARCHABLE_FILE_BYTES => m,
                _ => continue,
            };
            let _ = meta;

            let path = entry.into_path();
            if !seen.insert(path.clone()) {
                continue;
            }
            let raw_rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let file_name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| raw_rel.clone());

            if !matches_pattern_filters(&raw_rel, &file_name, include_patterns, exclude_patterns) {
                continue;
            }

            let display_rel = if multi_root && !root_name.is_empty() {
                format!("{root_name}/{raw_rel}")
            } else {
                raw_rel
            };
            files.push((path, display_rel));
        }
    }

    Ok(files)
}

pub fn search_in_project(
    root: &Path,
    options: &ProjectSearchOptions,
    cancel_flag: &AtomicBool,
) -> Result<ProjectSearchResult, WorkspaceError> {
    search_in_roots(&[root.to_path_buf()], options, cancel_flag)
}

pub fn search_in_roots(
    roots: &[PathBuf],
    options: &ProjectSearchOptions,
    cancel_flag: &AtomicBool,
) -> Result<ProjectSearchResult, WorkspaceError> {
    if options.query.is_empty() {
        return Ok(ProjectSearchResult {
            groups: Vec::new(),
            total_matches: 0,
            truncated: false,
            cancelled: false,
        });
    }

    let pattern = if options.use_regex {
        options.query.clone()
    } else {
        regex::escape(&options.query)
    };
    let regex = RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .build()
        .map_err(|e| {
            WorkspaceError::Io(std::io::Error::new(std::io::ErrorKind::InvalidInput, e))
        })?;

    let max_total = options.max_total_matches.clamp(1, 2000);
    let files = collect_searchable_files(
        roots,
        &options.include_patterns,
        &options.exclude_patterns,
        cancel_flag,
    )?;
    if cancel_flag.load(Ordering::Relaxed) {
        return Ok(ProjectSearchResult {
            groups: Vec::new(),
            total_matches: 0,
            truncated: false,
            cancelled: true,
        });
    }

    let counter = AtomicUsize::new(0);
    let truncated = AtomicBool::new(false);

    let mut groups: Vec<FileSearchGroup> = files
        .par_iter()
        .filter_map(|(path, relative_path)| {
            if cancel_flag.load(Ordering::Relaxed) {
                return None;
            }
            if counter.load(Ordering::Relaxed) >= max_total {
                truncated.store(true, Ordering::Relaxed);
                return None;
            }
            let bytes = fs::read(path).ok()?;
            if looks_binary(&bytes) {
                return None;
            }
            let text = String::from_utf8_lossy(&bytes);
            let mut file_matches = Vec::new();
            for (idx, line) in text.lines().enumerate() {
                if let Some(m) = regex.find(line) {
                    let prev = counter.fetch_add(1, Ordering::Relaxed);
                    if prev >= max_total {
                        truncated.store(true, Ordering::Relaxed);
                        break;
                    }
                    let col = line[..m.start()].chars().count() + 1;
                    let match_len = line[m.start()..m.end()].chars().count();
                    let clipped: String = line.chars().take(240).collect();
                    file_matches.push(SearchLineMatch {
                        line_number: idx + 1,
                        column: col,
                        match_len,
                        line_text: clipped,
                    });
                    if file_matches.len() >= MAX_MATCHES_PER_FILE {
                        break;
                    }
                }
            }
            if file_matches.is_empty() {
                return None;
            }
            Some(FileSearchGroup {
                path: path.to_string_lossy().into_owned(),
                relative_path: relative_path.clone(),
                matches: file_matches,
            })
        })
        .collect();

    groups.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    let total_matches: usize = groups.iter().map(|g| g.matches.len()).sum();

    Ok(ProjectSearchResult {
        groups,
        total_matches,
        truncated: truncated.load(Ordering::Relaxed),
        cancelled: cancel_flag.load(Ordering::Relaxed),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn finds_matches_with_include_exclude_and_skips_binary() {
        let tmp = TempDir::new().unwrap();
        fs::write(tmp.path().join("a.ts"), "export function saveNote() {}\n").unwrap();
        fs::write(tmp.path().join("b.md"), "saveNote doc\n").unwrap();
        fs::write(
            tmp.path().join("bin.dat"),
            [0u8, 1, 2, b's', b'a', b'v', b'e'],
        )
        .unwrap();

        let res = search_in_project(
            tmp.path(),
            &ProjectSearchOptions {
                query: "saveNote".into(),
                case_sensitive: true,
                use_regex: false,
                max_total_matches: 100,
                include_patterns: vec!["*.ts".into()],
                exclude_patterns: vec![],
            },
            &AtomicBool::new(false),
        )
        .unwrap();

        assert_eq!(res.total_matches, 1);
        assert_eq!(res.groups[0].relative_path, "a.ts");
    }
}
