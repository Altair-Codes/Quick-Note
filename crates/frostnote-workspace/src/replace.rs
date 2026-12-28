use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use chrono::Utc;
use frostnote_core::{decode_bytes, encode_text_strict, EncodingSpec, LineEnding};
use frostnote_fs::atomic_replace_existing;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::search::{collect_searchable_files, looks_binary, ProjectSearchOptions};
use crate::tree::WorkspaceError;

struct PreparedReplacement {
    path: PathBuf,
    original_bytes: Vec<u8>,
    new_bytes: Vec<u8>,
    encoding: EncodingSpec,
    line_ending: LineEnding,
    count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplacePreviewLine {
    pub line_number: usize,
    pub before_line: String,
    pub after_line: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReplacePreview {
    pub path: String,
    pub relative_path: String,
    pub replacement_count: usize,
    pub lines: Vec<ReplacePreviewLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectReplacePreview {
    pub files: Vec<FileReplacePreview>,
    pub total_replacements: usize,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReplaceBackupFile {
    path: String,
    original_bytes: Vec<u8>,
    after_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReplaceBatchRecord {
    batch_id: String,
    query: String,
    replace_with: String,
    created_at_ms: i64,
    restored: bool,
    total_replacements: usize,
    files: Vec<ReplaceBackupFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceBatchSummary {
    pub batch_id: String,
    pub query: String,
    pub replace_with: String,
    pub created_at_ms: i64,
    pub file_count: usize,
    pub total_replacements: usize,
    pub restored: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceApplyReport {
    pub batch_id: String,
    pub files_modified: Vec<String>,
    pub total_replacements: usize,
    pub failed_files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceRestoreReport {
    pub batch_id: String,
    pub restored_files: Vec<String>,
    pub failed_files: Vec<String>,
}

fn compile_search_regex(options: &ProjectSearchOptions) -> Result<regex::Regex, WorkspaceError> {
    let pattern = if options.use_regex {
        options.query.clone()
    } else {
        regex::escape(&options.query)
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .build()
        .map_err(|e| WorkspaceError::Io(std::io::Error::new(std::io::ErrorKind::InvalidInput, e)))
}

fn replace_in_line(re: &regex::Regex, line: &str, replace_with: &str, use_regex: bool) -> String {
    if use_regex {
        re.replace_all(line, replace_with).into_owned()
    } else {
        re.replace_all(line, regex::NoExpand(replace_with))
            .into_owned()
    }
}

/// 纯只读预览项目内批量替换结果，不改动任何磁盘文件。
pub fn preview_replace_in_roots(
    roots: &[PathBuf],
    options: &ProjectSearchOptions,
    replace_with: &str,
) -> Result<ProjectReplacePreview, WorkspaceError> {
    if options.query.is_empty() {
        return Ok(ProjectReplacePreview {
            files: Vec::new(),
            total_replacements: 0,
            truncated: false,
        });
    }

    let re = compile_search_regex(options)?;
    let cancel = AtomicBool::new(false);
    let files = collect_searchable_files(
        roots,
        &options.include_patterns,
        &options.exclude_patterns,
        &cancel,
    )?;

    let mut preview_files = Vec::new();
    let mut total_replacements = 0usize;
    let mut truncated = false;

    for (path, relative_path) in files {
        let bytes = match fs::read(&path) {
            Ok(b) if !looks_binary(&b) => b,
            _ => continue,
        };
        let decoded = decode_bytes(&bytes, None);
        let mut lines = Vec::new();
        let mut file_count = 0usize;

        for (idx, line) in decoded.text.lines().enumerate() {
            let cnt = re.find_iter(line).count();
            if cnt == 0 {
                continue;
            }
            file_count += cnt;
            if lines.len() < 30 {
                let after = replace_in_line(&re, line, replace_with, options.use_regex);
                lines.push(ReplacePreviewLine {
                    line_number: idx + 1,
                    before_line: line.chars().take(240).collect(),
                    after_line: after.chars().take(240).collect(),
                });
            }
        }

        if file_count > 0 {
            total_replacements += file_count;
            preview_files.push(FileReplacePreview {
                path: path.to_string_lossy().into_owned(),
                relative_path,
                replacement_count: file_count,
                lines,
            });
            if preview_files.len() >= 300 {
                truncated = true;
                break;
            }
        }
    }

    preview_files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(ProjectReplacePreview {
        files: preview_files,
        total_replacements,
        truncated,
    })
}

/// 执行批量替换前先持久化字节级回滚快照至私有历史目录，再逐文件原子替换（保留原编码与换行）。
pub fn apply_replace_in_roots(
    roots: &[PathBuf],
    options: &ProjectSearchOptions,
    replace_with: &str,
    selected_paths: Option<&[String]>,
    history_dir: &Path,
) -> Result<ReplaceApplyReport, WorkspaceError> {
    if options.query.is_empty() {
        return Ok(ReplaceApplyReport {
            batch_id: String::new(),
            files_modified: Vec::new(),
            total_replacements: 0,
            failed_files: Vec::new(),
        });
    }

    let re = compile_search_regex(options)?;
    let cancel = AtomicBool::new(false);
    let candidates = collect_searchable_files(
        roots,
        &options.include_patterns,
        &options.exclude_patterns,
        &cancel,
    )?;

    let filter_set: Option<HashSet<&str>> =
        selected_paths.map(|list| list.iter().map(String::as_str).collect());

    let mut prepared: Vec<PreparedReplacement> = Vec::new();
    let mut failed_files = Vec::new();

    for (path, _) in candidates {
        let path_str = path.to_string_lossy().into_owned();
        if let Some(ref set) = filter_set {
            if !set.contains(path_str.as_str()) {
                continue;
            }
        }

        let original_bytes = match fs::read(&path) {
            Ok(b) if !looks_binary(&b) => b,
            _ => continue,
        };
        let decoded = decode_bytes(&original_bytes, None);
        let count = re.find_iter(&decoded.text).count();
        if count == 0 {
            continue;
        }

        let replaced_text = if options.use_regex {
            re.replace_all(&decoded.text, replace_with).into_owned()
        } else {
            re.replace_all(&decoded.text, regex::NoExpand(replace_with))
                .into_owned()
        };

        match encode_text_strict(&replaced_text, decoded.encoding, decoded.line_ending) {
            Ok(new_bytes) => {
                prepared.push(PreparedReplacement {
                    path,
                    original_bytes,
                    new_bytes,
                    encoding: decoded.encoding,
                    line_ending: decoded.line_ending,
                    count,
                });
            }
            Err(e) => {
                failed_files.push(format!("{path_str}: {e}"));
            }
        }
    }

    if prepared.is_empty() {
        return Ok(ReplaceApplyReport {
            batch_id: String::new(),
            files_modified: Vec::new(),
            total_replacements: 0,
            failed_files,
        });
    }

    let batch_id = format!("rep-{}", Uuid::new_v4());
    fs::create_dir_all(history_dir)?;

    let mut backup_entries = Vec::new();
    let mut files_modified = Vec::new();
    let mut total_replacements = 0usize;

    for item in prepared {
        let path = item.path;
        let orig_bytes = item.original_bytes;
        let new_bytes = item.new_bytes;
        let encoding = item.encoding;
        let line_ending = item.line_ending;
        let count = item.count;
        let path_str = path.to_string_lossy().into_owned();
        let after_hash = blake3::hash(&new_bytes).to_hex().to_string();
        match atomic_replace_existing(&path, &new_bytes, encoding, line_ending, None, true) {
            Ok(_) => {
                backup_entries.push(ReplaceBackupFile {
                    path: path_str.clone(),
                    original_bytes: orig_bytes,
                    after_hash,
                });
                files_modified.push(path_str);
                total_replacements += count;
            }
            Err(e) => {
                failed_files.push(format!("{path_str}: {e}"));
            }
        }
    }

    if !backup_entries.is_empty() {
        let record = ReplaceBatchRecord {
            batch_id: batch_id.clone(),
            query: options.query.clone(),
            replace_with: replace_with.to_string(),
            created_at_ms: Utc::now().timestamp_millis(),
            restored: false,
            total_replacements,
            files: backup_entries,
        };
        let record_path = history_dir.join(format!("{batch_id}.json"));
        let json = serde_json::to_vec(&record)
            .map_err(|e| WorkspaceError::Io(std::io::Error::other(e)))?;
        let _ = atomic_replace_existing(
            &record_path,
            &json,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        );
    }

    Ok(ReplaceApplyReport {
        batch_id,
        files_modified,
        total_replacements,
        failed_files,
    })
}

pub fn list_replace_history(
    history_dir: &Path,
) -> Result<Vec<ReplaceBatchSummary>, WorkspaceError> {
    if !history_dir.exists() {
        return Ok(Vec::new());
    }
    let mut summaries = Vec::new();
    for entry in fs::read_dir(history_dir)?.flatten() {
        let p = entry.path();
        if p.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        if let Ok(bytes) = fs::read(&p) {
            if let Ok(rec) = serde_json::from_slice::<ReplaceBatchRecord>(&bytes) {
                summaries.push(ReplaceBatchSummary {
                    batch_id: rec.batch_id,
                    query: rec.query,
                    replace_with: rec.replace_with,
                    created_at_ms: rec.created_at_ms,
                    file_count: rec.files.len(),
                    total_replacements: rec.total_replacements,
                    restored: rec.restored,
                });
            }
        }
    }
    summaries.sort_by_key(|s| std::cmp::Reverse(s.created_at_ms));
    summaries.truncate(20);
    Ok(summaries)
}

pub fn restore_replace_batch(
    batch_id: &str,
    history_dir: &Path,
) -> Result<ReplaceRestoreReport, WorkspaceError> {
    let record_path = history_dir.join(format!("{batch_id}.json"));
    let bytes = fs::read(&record_path)?;
    let mut record: ReplaceBatchRecord = serde_json::from_slice(&bytes)
        .map_err(|e| WorkspaceError::Io(std::io::Error::new(std::io::ErrorKind::InvalidData, e)))?;

    let mut restored_files = Vec::new();
    let mut failed_files = Vec::new();

    for item in &record.files {
        let target = Path::new(&item.path);
        match atomic_replace_existing(
            target,
            &item.original_bytes,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        ) {
            Ok(_) => restored_files.push(item.path.clone()),
            Err(e) => failed_files.push(format!("{}: {e}", item.path)),
        }
    }

    if failed_files.is_empty() {
        record.restored = true;
        if let Ok(json) = serde_json::to_vec(&record) {
            let _ = atomic_replace_existing(
                &record_path,
                &json,
                EncodingSpec::Utf8,
                LineEnding::Lf,
                None,
                true,
            );
        }
    }

    Ok(ReplaceRestoreReport {
        batch_id: batch_id.to_string(),
        restored_files,
        failed_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn preview_apply_and_rollback_batch_replace_preserves_encoding_and_eol() {
        let tmp = TempDir::new().unwrap();
        let proj = tmp.path().join("proj");
        let hist = tmp.path().join("history");
        fs::create_dir(&proj).unwrap();

        let f1 = proj.join("a.ts");
        let orig = b"\xEF\xBB\xBFconst oldName = 1;\r\nexport { oldName };\r\n";
        fs::write(&f1, orig).unwrap();

        let opts = ProjectSearchOptions {
            query: "oldName".into(),
            case_sensitive: true,
            use_regex: false,
            max_total_matches: 100,
            include_patterns: vec![],
            exclude_patterns: vec![],
        };

        let preview =
            preview_replace_in_roots(std::slice::from_ref(&proj), &opts, "newName").unwrap();
        assert_eq!(preview.total_replacements, 2);
        assert_eq!(fs::read(&f1).unwrap(), orig, "预览阶段严禁修改磁盘文件");

        let report =
            apply_replace_in_roots(std::slice::from_ref(&proj), &opts, "newName", None, &hist)
                .unwrap();
        assert_eq!(report.total_replacements, 2);
        assert_eq!(
            fs::read(&f1).unwrap(),
            b"\xEF\xBB\xBFconst newName = 1;\r\nexport { newName };\r\n"
        );

        let history = list_replace_history(&hist).unwrap();
        assert_eq!(history.len(), 1);
        assert!(!history[0].restored);

        // 一键回滚后必须恢复到字节级完全一致
        let restore = restore_replace_batch(&report.batch_id, &hist).unwrap();
        assert_eq!(restore.restored_files.len(), 1);
        assert_eq!(fs::read(&f1).unwrap(), orig);
    }
}
