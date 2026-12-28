use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::config::{FavoriteFolder, FavoriteSource};
use crate::error::CoreError;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawShortcutItem {
    id: Option<String>,
    path: String,
    #[serde(alias = "display_name", alias = "name")]
    display_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawFavoritesSection {
    items: Vec<RawShortcutItem>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawQuickExtExport {
    favorites: Option<RawFavoritesSection>,
    items: Option<Vec<RawShortcutItem>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExtImportPreview {
    pub items: Vec<FavoriteFolder>,
    pub skipped_count: usize,
}

fn expand_tilde(raw: &str, home_dir: &Path) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        return home_dir.to_path_buf();
    }
    if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
    {
        let mut out = home_dir.to_path_buf();
        for seg in rest.split(['/', '\\']).filter(|s| !s.is_empty()) {
            out.push(seg);
        }
        return out;
    }
    PathBuf::from(trimmed)
}

/// 安全解析快捷扩展（frost-click）导出的脱敏设置 JSON 或独立常用目录清单 JSON。
/// 仅提取名称与路径，绝不读取敏感字段或访问凭据。
pub fn parse_quick_ext_favorites_json(
    json_str: &str,
    home_dir: &Path,
) -> Result<QuickExtImportPreview, CoreError> {
    let raw_items: Vec<RawShortcutItem> =
        if let Ok(arr) = serde_json::from_str::<Vec<RawShortcutItem>>(json_str) {
            arr
        } else {
            let parsed: RawQuickExtExport = serde_json::from_str(json_str)
                .map_err(|e| CoreError::InvalidQuickExtPayload(e.to_string()))?;
            if let Some(fav) = parsed.favorites {
                fav.items
            } else if let Some(items) = parsed.items {
                items
            } else {
                return Err(CoreError::InvalidQuickExtPayload(
                    "未找到 favorites.items 或 items 常用目录字段".into(),
                ));
            }
        };

    let mut seen_paths = HashSet::new();
    let mut items = Vec::new();
    let mut skipped_count = 0usize;

    for raw in raw_items {
        let trimmed_path = raw.path.trim();
        if trimmed_path.is_empty() || trimmed_path.contains('\0') {
            skipped_count += 1;
            continue;
        }
        let resolved = expand_tilde(trimmed_path, home_dir);
        let path_str = resolved.to_string_lossy().into_owned();
        if !seen_paths.insert(path_str.clone()) {
            skipped_count += 1;
            continue;
        }

        let display_name = raw
            .display_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| {
                resolved
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| path_str.clone());

        let id = raw
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        items.push(FavoriteFolder {
            id,
            display_name,
            path: path_str,
            source: FavoriteSource::QuickExtensions,
        });
    }

    Ok(QuickExtImportPreview {
        items,
        skipped_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_frost_click_sanitized_export_and_expands_tilde() {
        let json = r#"{
            "schemaVersion": 1,
            "favorites": {
                "enabled": true,
                "items": [
                    { "id": "fav-1", "path": "~/Documents/工作记录", "displayName": "工作记录" },
                    { "id": "fav-2", "path": "~/Documents/工作记录", "displayName": "重复项" },
                    { "id": "fav-3", "path": "/tmp/项目文档", "displayName": "" }
                ]
            }
        }"#;
        let home = Path::new("/Users/tester");
        let preview = parse_quick_ext_favorites_json(json, home).unwrap();
        assert_eq!(preview.items.len(), 2);
        assert_eq!(preview.skipped_count, 1);
        assert_eq!(preview.items[0].display_name, "工作记录");
        assert_eq!(
            preview.items[0].path,
            home.join("Documents").join("工作记录").to_string_lossy()
        );
        assert_eq!(preview.items[1].display_name, "项目文档");
    }
}
