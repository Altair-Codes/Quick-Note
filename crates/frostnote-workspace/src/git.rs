use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use frostnote_core::decode_bytes;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitDiffTarget {
    /// 相对 Git 暂存区（Index）
    Index,
    /// 相对 Git HEAD 提交
    Head,
}

pub fn find_git_repo_root(start_path: &Path) -> Option<PathBuf> {
    let mut cursor: Option<&Path> = if start_path.is_file() {
        start_path.parent()
    } else {
        Some(start_path)
    };

    while let Some(dir) = cursor {
        let dot_git = dir.join(".git");
        if dot_git.is_dir() || dot_git.is_file() {
            return Some(dir.to_path_buf());
        }
        cursor = dir.parent();
    }
    None
}

/// 纯 Rust 只读解析 `.git/HEAD` 探测当前 Git 分支（兼容普通仓库与 worktree，零外部进程开销）。
pub fn detect_git_branch(start_path: &Path) -> Option<String> {
    let root = find_git_repo_root(start_path)?;
    let dot_git = root.join(".git");
    if dot_git.is_dir() {
        return parse_head_file(&dot_git.join("HEAD"));
    }
    if dot_git.is_file() {
        if let Ok(content) = fs::read_to_string(&dot_git) {
            if let Some(raw_gitdir) = content.trim().strip_prefix("gitdir:") {
                let gitdir_path = PathBuf::from(raw_gitdir.trim());
                let resolved = if gitdir_path.is_absolute() {
                    gitdir_path
                } else {
                    root.join(gitdir_path)
                };
                return parse_head_file(&resolved.join("HEAD"));
            }
        }
    }
    None
}

fn parse_head_file(head_path: &Path) -> Option<String> {
    let raw = fs::read_to_string(head_path).ok()?;
    let trimmed = raw.trim();
    if let Some(ref_name) = trimmed.strip_prefix("ref:") {
        let ref_trimmed = ref_name.trim();
        let branch = ref_trimmed
            .strip_prefix("refs/heads/")
            .unwrap_or(ref_trimmed);
        if !branch.is_empty() {
            return Some(branch.to_string());
        }
    }
    if trimmed.len() >= 7 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(trimmed[..7].to_string());
    }
    None
}

/// 读取 Git 仓库文件状态映射（绝对路径 -> "M" | "A" | "D" | "?" | "R" | "U"）。
/// 未安装 git 或非 Git 仓库时静默返回空表，绝不阻塞编辑。
pub fn get_git_file_statuses(start_path: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(repo_root) = find_git_repo_root(start_path) else {
        return map;
    };

    let output = match Command::new("git")
        .arg("-C")
        .arg(&repo_root)
        .args(["status", "--porcelain", "-uall"])
        .output()
    {
        Ok(out) if out.status.success() => out,
        _ => return map,
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        if line.len() < 4 {
            continue;
        }
        let code_xy = &line[0..2];
        let raw_rel = line[3..].trim();
        let rel = raw_rel
            .rsplit_once(" -> ")
            .map(|(_, dst)| dst)
            .unwrap_or(raw_rel)
            .trim_matches('"');

        let badge = if code_xy == "??" {
            "?"
        } else if code_xy.contains('U') {
            "U"
        } else if code_xy.contains('D') {
            "D"
        } else if code_xy.contains('R') {
            "R"
        } else if code_xy.contains('A') {
            "A"
        } else if code_xy.contains('M') {
            "M"
        } else {
            continue;
        };

        let abs = repo_root.join(rel);
        let key = abs.to_string_lossy().into_owned();
        map.insert(key, badge.to_string());
    }

    map
}

/// 读取文件在 Git 暂存区（Index）或 HEAD 中的文本内容，供行级差异与 Diff 视图使用。
pub fn get_git_file_revision(file_path: &Path, target: GitDiffTarget) -> Result<String, String> {
    let repo_root =
        find_git_repo_root(file_path).ok_or_else(|| "当前文件不在 Git 仓库中".to_string())?;
    let canon_root = fs::canonicalize(&repo_root).unwrap_or(repo_root);
    let canon_file = fs::canonicalize(file_path).unwrap_or_else(|_| file_path.to_path_buf());
    let rel = canon_file
        .strip_prefix(&canon_root)
        .map_err(|_| "无法解析文件相对 Git 根目录的路径".to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    let spec = match target {
        GitDiffTarget::Index => format!(":{rel}"),
        GitDiffTarget::Head => format!("HEAD:{rel}"),
    };

    let output = Command::new("git")
        .arg("-C")
        .arg(&canon_root)
        .args(["show", &spec])
        .output()
        .map_err(|e| format!("无法执行 git 读取差异基线：{e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "该文件在目标 Git 版本中尚不存在（可能为未跟踪的新文件）".to_string()
        } else {
            stderr
        });
    }

    Ok(decode_bytes(&output.stdout, None).text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn parses_standard_git_branch_and_detached_head() {
        let tmp = TempDir::new().unwrap();
        let git_dir = tmp.path().join(".git");
        let sub_dir = tmp.path().join("src/nested");
        fs::create_dir_all(&git_dir).unwrap();
        fs::create_dir_all(&sub_dir).unwrap();

        fs::write(git_dir.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        assert_eq!(detect_git_branch(&sub_dir).as_deref(), Some("main"));

        fs::write(
            git_dir.join("HEAD"),
            "0123456789abcdef0123456789abcdef01234567\n",
        )
        .unwrap();
        assert_eq!(detect_git_branch(&sub_dir).as_deref(), Some("0123456"));
    }
}
