use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffHunkKind {
    Added,
    Modified,
    Deleted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub id: usize,
    pub kind: DiffHunkKind,
    /// 原版本起始行（1-based；纯新增时指向插入点前一行，顶部插入为 0）
    pub old_start: usize,
    pub old_count: usize,
    /// 当前版本起始行（1-based；纯删除时指向删除位置邻近行）
    pub new_start: usize,
    pub new_count: usize,
    pub old_lines: Vec<String>,
    pub new_lines: Vec<String>,
}

fn split_lines(text: &str) -> Vec<&str> {
    if text.is_empty() {
        return Vec::new();
    }
    text.split('\n').collect()
}

/// 计算基准文本（磁盘 / Git 暂存区 / Git HEAD）与当前编辑内容的行级增量差异块。
/// 先剥离相同前后缀，再在差异窗口内做 LCS 回溯，兼顾精确度与响应速度。
pub fn compute_line_diff(base_text: &str, current_text: &str) -> Vec<DiffHunk> {
    if base_text == current_text {
        return Vec::new();
    }

    let old_all = split_lines(base_text);
    let new_all = split_lines(current_text);

    // 1. 剥离公共前缀
    let mut prefix = 0usize;
    let min_len = old_all.len().min(new_all.len());
    while prefix < min_len && old_all[prefix] == new_all[prefix] {
        prefix += 1;
    }

    // 2. 剥离公共后缀
    let mut suffix = 0usize;
    while suffix < (old_all.len() - prefix)
        && suffix < (new_all.len() - prefix)
        && old_all[old_all.len() - 1 - suffix] == new_all[new_all.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let old_mid = &old_all[prefix..old_all.len() - suffix];
    let new_mid = &new_all[prefix..new_all.len() - suffix];

    if old_mid.is_empty() && new_mid.is_empty() {
        return Vec::new();
    }

    // 超过安全矩阵上限时直接归并为单个差异块，防止极端大文件 O(N*M) 内存膨胀
    if old_mid.len().saturating_mul(new_mid.len()) > 2_000_000 {
        let kind = match (old_mid.is_empty(), new_mid.is_empty()) {
            (true, false) => DiffHunkKind::Added,
            (false, true) => DiffHunkKind::Deleted,
            _ => DiffHunkKind::Modified,
        };
        return vec![DiffHunk {
            id: 0,
            kind,
            old_start: prefix + 1,
            old_count: old_mid.len(),
            new_start: prefix + 1,
            new_count: new_mid.len(),
            old_lines: old_mid.iter().map(|s| (*s).to_string()).collect(),
            new_lines: new_mid.iter().map(|s| (*s).to_string()).collect(),
        }];
    }

    let n = old_mid.len();
    let m = new_mid.len();
    let mut dp = vec![0u32; (n + 1) * (m + 1)];
    let stride = m + 1;

    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i * stride + j] = if old_mid[i] == new_mid[j] {
                dp[(i + 1) * stride + (j + 1)] + 1
            } else {
                dp[(i + 1) * stride + j].max(dp[i * stride + (j + 1)])
            };
        }
    }

    // 回溯操作序列并聚合相邻变更成 Hunk
    let mut hunks = Vec::new();
    let mut i = 0usize;
    let mut j = 0usize;

    while i < n || j < m {
        if i < n && j < m && old_mid[i] == new_mid[j] {
            i += 1;
            j += 1;
            continue;
        }

        let start_old = i;
        let start_new = j;
        while i < n || j < m {
            if i < n && j < m && old_mid[i] == new_mid[j] {
                break;
            }
            if i < n && (j == m || dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
                i += 1;
            } else if j < m {
                j += 1;
            }
        }

        let old_slice = &old_mid[start_old..i];
        let new_slice = &new_mid[start_new..j];
        let kind = match (old_slice.is_empty(), new_slice.is_empty()) {
            (true, false) => DiffHunkKind::Added,
            (false, true) => DiffHunkKind::Deleted,
            _ => DiffHunkKind::Modified,
        };

        let old_start = if old_slice.is_empty() {
            prefix + start_old
        } else {
            prefix + start_old + 1
        };
        let new_start = if new_slice.is_empty() {
            (prefix + start_new).max(1).min(new_all.len().max(1))
        } else {
            prefix + start_new + 1
        };

        hunks.push(DiffHunk {
            id: hunks.len(),
            kind,
            old_start,
            old_count: old_slice.len(),
            new_start,
            new_count: new_slice.len(),
            old_lines: old_slice.iter().map(|s| (*s).to_string()).collect(),
            new_lines: new_slice.iter().map(|s| (*s).to_string()).collect(),
        });
    }

    hunks
}

/// 将指定单个差异块还原为基准版本内容，其余未选中的改动完整保留。
pub fn revert_single_hunk(current_text: &str, hunk: &DiffHunk) -> String {
    let mut lines: Vec<String> = split_lines(current_text)
        .into_iter()
        .map(ToOwned::to_owned)
        .collect();

    match hunk.kind {
        DiffHunkKind::Added => {
            let start_idx = hunk.new_start.saturating_sub(1).min(lines.len());
            let end_idx = (start_idx + hunk.new_count).min(lines.len());
            lines.drain(start_idx..end_idx);
        }
        DiffHunkKind::Modified => {
            let start_idx = hunk.new_start.saturating_sub(1).min(lines.len());
            let end_idx = (start_idx + hunk.new_count).min(lines.len());
            lines.splice(start_idx..end_idx, hunk.old_lines.clone());
        }
        DiffHunkKind::Deleted => {
            // 纯删除块：若 old_start == 1 说明在文件最顶部被删，插回 index 0；否则插在删除锚点处
            let insert_idx = if hunk.old_start <= 1 && hunk.new_start <= 1 {
                0
            } else {
                hunk.new_start.min(lines.len())
            };
            lines.splice(insert_idx..insert_idx, hunk.old_lines.clone());
        }
    }

    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_added_modified_deleted_hunks_and_reverts_selectively() {
        let base = "line1\nline2\nline3\nline4\nline5";
        let current = "line1\nline2-edited\nline3\nline5\nline6-added";

        let hunks = compute_line_diff(base, current);
        assert_eq!(hunks.len(), 3);
        assert_eq!(hunks[0].kind, DiffHunkKind::Modified);
        assert_eq!(hunks[0].new_start, 2);
        assert_eq!(hunks[1].kind, DiffHunkKind::Deleted);
        assert_eq!(hunks[1].old_lines, vec!["line4"]);
        assert_eq!(hunks[2].kind, DiffHunkKind::Added);
        assert_eq!(hunks[2].new_lines, vec!["line6-added"]);

        // 仅还原第 1 个修改块，其余两处改动必须保持不变
        let partial = revert_single_hunk(current, &hunks[0]);
        assert_eq!(partial, "line1\nline2\nline3\nline5\nline6-added");

        // 逐块把剩余两处也还原后，应当与 base 完全一致
        let hunks2 = compute_line_diff(base, &partial);
        assert_eq!(hunks2.len(), 2);
        let partial2 = revert_single_hunk(&partial, &hunks2[1]);
        let hunks3 = compute_line_diff(base, &partial2);
        assert_eq!(hunks3.len(), 1);
        let restored = revert_single_hunk(&partial2, &hunks3[0]);
        assert_eq!(restored, base);
    }

    #[test]
    fn identical_text_yields_no_hunks() {
        assert!(compute_line_diff("a\nb\nc", "a\nb\nc").is_empty());
    }
}
