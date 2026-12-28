use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};

use frostnote_core::{validate_explicit_filename, CoreError};
use serde::{Deserialize, Serialize};
use thiserror::Error;

const DEFAULT_IGNORED_NAMES: &[&str] = &[
    ".git",
    ".DS_Store",
    "Thumbs.db",
    "node_modules",
    "target",
    ".idea",
    "__pycache__",
];

#[derive(Debug, Error)]
pub enum WorkspaceError {
    #[error("{0}")]
    Core(#[from] CoreError),

    #[error("目录不存在或不可访问：{0}")]
    DirectoryUnavailable(String),

    #[error("目标已存在：{0}")]
    AlreadyExists(String),

    #[error("工作区文件系统操作失败：{0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
}

pub fn name_matches_exclude(name: &str, custom_excludes: &[String]) -> bool {
    for pat in custom_excludes {
        let p = pat.trim();
        if p.is_empty() {
            continue;
        }
        if p == name {
            return true;
        }
        if let Some(suffix) = p.strip_prefix('*') {
            if name.ends_with(suffix) {
                return true;
            }
        } else if let Some(prefix) = p.strip_suffix('*') {
            if name.starts_with(prefix) {
                return true;
            }
        }
    }
    false
}

pub fn list_directory_entries(
    dir: &Path,
    show_ignored: bool,
) -> Result<Vec<TreeEntry>, WorkspaceError> {
    list_directory_entries_with_excludes(dir, show_ignored, &[])
}

pub fn list_directory_entries_with_excludes(
    dir: &Path,
    show_ignored: bool,
    extra_excludes: &[String],
) -> Result<Vec<TreeEntry>, WorkspaceError> {
    if !dir.exists() || !dir.is_dir() {
        return Err(WorkspaceError::DirectoryUnavailable(
            dir.to_string_lossy().into_owned(),
        ));
    }

    let mut entries = Vec::new();
    for item in fs::read_dir(dir)? {
        let entry = match item {
            Ok(e) => e,
            Err(_) => continue,
        };
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !show_ignored
            && (DEFAULT_IGNORED_NAMES.contains(&file_name.as_str())
                || name_matches_exclude(&file_name, extra_excludes))
        {
            continue;
        }
        let path = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();
        let extension = if is_dir {
            None
        } else {
            path.extension().map(|e| e.to_string_lossy().to_lowercase())
        };
        entries.push(TreeEntry {
            name: file_name,
            path: path.to_string_lossy().into_owned(),
            is_dir,
            extension,
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(entries)
}

pub fn create_directory_in_tree(parent: &Path, raw_name: &str) -> Result<PathBuf, WorkspaceError> {
    let valid_name = validate_explicit_filename(raw_name)?;
    let target = parent.join(valid_name);
    if target.exists() {
        return Err(WorkspaceError::AlreadyExists(
            target.to_string_lossy().into_owned(),
        ));
    }
    fs::create_dir(&target)?;
    Ok(target)
}

pub fn rename_entry_in_tree(
    old_path: &Path,
    new_raw_name: &str,
) -> Result<PathBuf, WorkspaceError> {
    let valid_name = validate_explicit_filename(new_raw_name)?;
    let parent = old_path
        .parent()
        .ok_or_else(|| WorkspaceError::DirectoryUnavailable(old_path.to_string_lossy().into()))?;
    let new_path = parent.join(valid_name);
    if new_path == old_path {
        return Ok(new_path);
    }
    if new_path.exists() {
        return Err(WorkspaceError::AlreadyExists(
            new_path.to_string_lossy().into_owned(),
        ));
    }
    fs::rename(old_path, &new_path)?;
    Ok(new_path)
}
