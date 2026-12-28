use std::collections::HashSet;
use std::path::{Path, PathBuf};

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

use crate::tree::{name_matches_exclude, WorkspaceError};

const MAX_SCANNED_FILES: usize = 35_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FuzzyFileMatch {
    pub path: String,
    pub relative_path: String,
    pub name: String,
    pub score: i32,
}

fn fuzzy_score(query_lower: &str, candidate_lower: &str, name_lower: &str) -> Option<i32> {
    if query_lower.is_empty() {
        return Some(0);
    }
    if name_lower == query_lower {
        return Some(10_000);
    }
    if name_lower.starts_with(query_lower) {
        return Some(8_000 - name_lower.len() as i32);
    }
    if let Some(pos) = name_lower.find(query_lower) {
        return Some(6_000 - (pos as i32) * 10 - name_lower.len() as i32);
    }

    let mut score = 0i32;
    let mut prev_match_idx: Option<usize> = None;
    let mut cand_chars = candidate_lower.char_indices();

    for qch in query_lower.chars() {
        let mut matched_idx = None;
        for (idx, cch) in cand_chars.by_ref() {
            if cch == qch {
                matched_idx = Some(idx);
                break;
            }
        }
        let idx = matched_idx?;
        score += 100;
        if let Some(prev) = prev_match_idx {
            if idx == prev + 1 {
                score += 45;
            } else {
                score -= ((idx - prev) as i32).min(30);
            }
        } else if idx == 0 {
            score += 40;
        }
        if idx > 0 {
            let before = candidate_lower.as_bytes()[idx - 1];
            if matches!(before, b'/' | b'\\' | b'_' | b'-' | b'.' | b' ') {
                score += 35;
            }
        }
        prev_match_idx = Some(idx);
    }

    Some(score - (candidate_lower.len() as i32) / 2)
}

pub fn fuzzy_find_files(
    root: &Path,
    query: &str,
    limit: usize,
) -> Result<Vec<FuzzyFileMatch>, WorkspaceError> {
    fuzzy_find_files_in_roots(&[root.to_path_buf()], query, limit, &[])
}

pub fn fuzzy_find_files_in_roots(
    roots: &[PathBuf],
    query: &str,
    limit: usize,
    exclude_patterns: &[String],
) -> Result<Vec<FuzzyFileMatch>, WorkspaceError> {
    let valid_roots: Vec<&PathBuf> = roots.iter().filter(|r| r.exists() && r.is_dir()).collect();
    if valid_roots.is_empty() {
        return Err(WorkspaceError::DirectoryUnavailable(
            "工作区无有效根目录".into(),
        ));
    }

    let query_lower = query.trim().to_lowercase();
    let max_items = limit.clamp(1, 200);
    let multi_root = valid_roots.len() > 1;
    let mut matches = Vec::new();
    let mut seen = HashSet::new();
    let mut scanned = 0usize;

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
                !name_matches_exclude(name.as_ref(), &excludes)
            })
            .build();

        for result in walker {
            let entry = match result {
                Ok(e) => e,
                Err(_) => continue,
            };
            if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                continue;
            }
            scanned += 1;
            if scanned > MAX_SCANNED_FILES {
                break;
            }

            let path = entry.path();
            let path_str = path.to_string_lossy().into_owned();
            if !seen.insert(path_str.clone()) {
                continue;
            }

            let raw_rel = path
                .strip_prefix(root)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            let rel = if multi_root && !root_name.is_empty() {
                format!("{root_name}/{raw_rel}")
            } else {
                raw_rel
            };
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| rel.clone());

            if let Some(score) =
                fuzzy_score(&query_lower, &rel.to_lowercase(), &name.to_lowercase())
            {
                matches.push(FuzzyFileMatch {
                    path: path_str,
                    relative_path: rel,
                    name,
                    score,
                });
                if query_lower.is_empty() && matches.len() >= max_items {
                    break;
                }
            }
        }
    }

    matches.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    matches.truncate(max_items);
    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn fuzzy_ranks_basename_and_subsequence() {
        let tmp = TempDir::new().unwrap();
        fs::create_dir_all(tmp.path().join("src/editor")).unwrap();
        fs::write(tmp.path().join("src/editor/save.ts"), "").unwrap();
        fs::write(tmp.path().join("src/editor/theme.css"), "").unwrap();
        fs::write(tmp.path().join("README.md"), "").unwrap();

        let res = fuzzy_find_files(tmp.path(), "svt", 20).unwrap();
        assert!(!res.is_empty());
        assert_eq!(res[0].name, "save.ts");
    }
}
