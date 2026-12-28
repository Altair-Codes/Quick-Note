use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::config::AppSettings;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOrigin {
    pub bound_path: Option<String>,
    pub override_save_dir: Option<String>,
    pub tree_target_dir: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnboundDirSource {
    DocumentOverride,
    ProjectTreeNewFile,
    CustomDefaultDir,
    SystemDefaultDir,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SaveTargetDecision {
    /// 已绑定磁盘路径：原地保存，绝不受默认目录变化影响
    WriteBoundPath(PathBuf),
    /// 未绑定磁盘路径：落入确定目录，且只有 SystemDefaultDir 允许首次按需创建
    CreateInDirectory {
        directory: PathBuf,
        source: UnboundDirSource,
        allow_create_dir_lazily: bool,
    },
}

pub fn resolve_save_target(
    origin: &SaveOrigin,
    settings: &AppSettings,
    system_documents_dir: &Path,
) -> SaveTargetDecision {
    if let Some(bound) = origin
        .bound_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return SaveTargetDecision::WriteBoundPath(PathBuf::from(bound));
    }

    if let Some(override_dir) = origin
        .override_save_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return SaveTargetDecision::CreateInDirectory {
            directory: PathBuf::from(override_dir),
            source: UnboundDirSource::DocumentOverride,
            allow_create_dir_lazily: false,
        };
    }

    if let Some(tree_dir) = origin
        .tree_target_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return SaveTargetDecision::CreateInDirectory {
            directory: PathBuf::from(tree_dir),
            source: UnboundDirSource::ProjectTreeNewFile,
            allow_create_dir_lazily: false,
        };
    }

    let default_dir = settings.effective_default_save_dir(system_documents_dir);
    if settings.is_using_system_default_dir() {
        SaveTargetDecision::CreateInDirectory {
            directory: default_dir,
            source: UnboundDirSource::SystemDefaultDir,
            allow_create_dir_lazily: true,
        }
    } else {
        SaveTargetDecision::CreateInDirectory {
            directory: default_dir,
            source: UnboundDirSource::CustomDefaultDir,
            allow_create_dir_lazily: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bound_path_never_moves_when_default_dir_changes() {
        let settings = AppSettings {
            default_save_dir: Some("/tmp/new-default".into()),
            ..Default::default()
        };
        let origin = SaveOrigin {
            bound_path: Some("/Users/test/Desktop/接口说明.md".into()),
            override_save_dir: Some("/tmp/other".into()),
            tree_target_dir: None,
        };
        let decision = resolve_save_target(&origin, &settings, Path::new("/Users/test/Documents"));
        assert_eq!(
            decision,
            SaveTargetDecision::WriteBoundPath(PathBuf::from("/Users/test/Desktop/接口说明.md"))
        );
    }

    #[test]
    fn unbound_priority_override_then_tree_then_default() {
        let settings = AppSettings::default();
        let docs = Path::new("/Users/test/Documents");

        let d1 = resolve_save_target(
            &SaveOrigin {
                bound_path: None,
                override_save_dir: Some("/tmp/doc-override".into()),
                tree_target_dir: Some("/tmp/proj/src".into()),
            },
            &settings,
            docs,
        );
        assert_eq!(
            d1,
            SaveTargetDecision::CreateInDirectory {
                directory: PathBuf::from("/tmp/doc-override"),
                source: UnboundDirSource::DocumentOverride,
                allow_create_dir_lazily: false,
            }
        );

        let d2 = resolve_save_target(
            &SaveOrigin {
                bound_path: None,
                override_save_dir: None,
                tree_target_dir: Some("/tmp/proj/src".into()),
            },
            &settings,
            docs,
        );
        assert_eq!(
            d2,
            SaveTargetDecision::CreateInDirectory {
                directory: PathBuf::from("/tmp/proj/src"),
                source: UnboundDirSource::ProjectTreeNewFile,
                allow_create_dir_lazily: false,
            }
        );

        let d3 = resolve_save_target(
            &SaveOrigin {
                bound_path: None,
                override_save_dir: None,
                tree_target_dir: None,
            },
            &settings,
            docs,
        );
        assert_eq!(
            d3,
            SaveTargetDecision::CreateInDirectory {
                directory: PathBuf::from("/Users/test/Documents/随手笔记"),
                source: UnboundDirSource::SystemDefaultDir,
                allow_create_dir_lazily: true,
            }
        );
    }

    #[test]
    fn custom_default_dir_does_not_silently_autocreate() {
        let settings = AppSettings {
            default_save_dir: Some("/Volumes/USB/Notes".into()),
            ..Default::default()
        };
        let d = resolve_save_target(
            &SaveOrigin {
                bound_path: None,
                override_save_dir: None,
                tree_target_dir: None,
            },
            &settings,
            Path::new("/Users/test/Documents"),
        );
        assert_eq!(
            d,
            SaveTargetDecision::CreateInDirectory {
                directory: PathBuf::from("/Volumes/USB/Notes"),
                source: UnboundDirSource::CustomDefaultDir,
                allow_create_dir_lazily: false,
            }
        );
    }
}
