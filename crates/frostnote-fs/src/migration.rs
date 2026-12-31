use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use frostnote_core::{EncodingSpec, LineEnding};
use serde::{Deserialize, Serialize};

use crate::atomic::atomic_replace_existing;

pub const LEGACY_BUNDLE_IDS: &[&str] = &["com.quicknote.app", "com.songh.frostnote"];
const MIGRATION_STATE_FILENAME: &str = "migration-state.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MigrationStatus {
    /// 全新安装，新旧目录均无历史数据
    FreshInstall,
    /// 已自动从旧标识目录完整复制并校验通过
    Migrated,
    /// 此前已完成或用户已明确处理，二次启动幂等跳过
    AlreadyHandled,
    /// 目标数据目录与旧标识目录均已有数据，保留新数据等待用户选择
    ConflictPending,
    /// 无法确定真实系统数据目录（回退至临时目录），严禁迁移
    SkippedTempFallback,
    /// 迁移中断或校验失败，保留原旧数据，允许下次启动重试
    FailedRetryable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacySourceSummary {
    pub bundle_id: String,
    pub path: String,
    pub has_settings: bool,
    pub has_session: bool,
    pub draft_count: usize,
    pub replace_history_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    pub status: MigrationStatus,
    pub source_bundle_id: Option<String>,
    pub source_dir: Option<String>,
    pub copied_files: usize,
    pub message: Option<String>,
    pub conflict_source: Option<LegacySourceSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrationStateFile {
    pub version: u32,
    pub status: String,
    pub source_bundle_id: Option<String>,
    pub handled_at_ms: i64,
    pub copied_files: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictMigrationAction {
    /// 保留当前新数据，忽略旧数据并标记已完成
    KeepNew,
    /// 仅把旧目录中不存在于新目录的草稿与替换记录补入，不覆盖新设置与会话
    ImportDraftsOnly,
    /// 先备份当前新设置，再用旧目录完整覆盖导入设置、会话、草稿与替换记录
    ImportOverwrite,
}

fn dir_has_json_files(dir: &Path) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    fs::read_dir(dir)
        .ok()
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("json"))
                .count()
        })
        .unwrap_or(0)
}

fn dir_entry_count(dir: &Path) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    fs::read_dir(dir)
        .ok()
        .map(|rd| {
            rd.flatten()
                .filter(|e| {
                    e.file_name()
                        .to_str()
                        .map(|n| !n.starts_with('.'))
                        .unwrap_or(false)
                })
                .count()
        })
        .unwrap_or(0)
}

fn inspect_data_dir(bundle_id: &str, dir: &Path) -> Option<LegacySourceSummary> {
    if !dir.is_dir() {
        return None;
    }
    let has_settings = dir.join("settings.json").is_file();
    let has_session = dir.join("session.json").is_file();
    let draft_count = dir_has_json_files(&dir.join("drafts"));
    let replace_history_count = dir_entry_count(&dir.join("replace-history"));

    if !has_settings && !has_session && draft_count == 0 && replace_history_count == 0 {
        return None;
    }

    Some(LegacySourceSummary {
        bundle_id: bundle_id.to_string(),
        path: dir.to_string_lossy().into_owned(),
        has_settings,
        has_session,
        draft_count,
        replace_history_count,
    })
}

fn copy_and_verify_file(src: &Path, dst: &Path, verify_json: bool) -> Result<(), String> {
    let src_bytes =
        fs::read(src).map_err(|e| format!("读取源文件失败 ({}): {e}", src.display()))?;
    let expected_hash = blake3::hash(&src_bytes);

    if verify_json {
        serde_json::from_slice::<serde_json::Value>(&src_bytes)
            .map_err(|e| format!("源文件 JSON 格式无效 ({}): {e}", src.display()))?;
    }

    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("创建目标目录失败 ({}): {e}", parent.display()))?;
    }

    atomic_replace_existing(
        dst,
        &src_bytes,
        EncodingSpec::Utf8,
        LineEnding::Lf,
        None,
        true,
    )
    .map_err(|e| format!("写入目标文件失败 ({}): {e}", dst.display()))?;

    let written_bytes =
        fs::read(dst).map_err(|e| format!("回读校验失败 ({}): {e}", dst.display()))?;
    if blake3::hash(&written_bytes) != expected_hash {
        return Err(format!("文件复制校验和不一致 ({})", dst.display()));
    }
    if verify_json {
        serde_json::from_slice::<serde_json::Value>(&written_bytes)
            .map_err(|e| format!("目标 JSON 校验失败 ({}): {e}", dst.display()))?;
    }
    Ok(())
}

fn copy_directory_verified(
    src_dir: &Path,
    dst_dir: &Path,
    only_missing: bool,
    verify_json_ext: bool,
) -> Result<usize, String> {
    if !src_dir.is_dir() {
        return Ok(0);
    }
    fs::create_dir_all(dst_dir)
        .map_err(|e| format!("创建目录失败 ({}): {e}", dst_dir.display()))?;

    let mut copied = 0usize;
    let entries =
        fs::read_dir(src_dir).map_err(|e| format!("读取目录失败 ({}): {e}", src_dir.display()))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("枚举目录项失败: {e}"))?;
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if name_str.starts_with(".frostnote-tmp-") {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst_dir.join(&name);

        if src_path.is_dir() {
            copied += copy_directory_verified(&src_path, &dst_path, only_missing, verify_json_ext)?;
        } else if src_path.is_file() {
            if only_missing && dst_path.exists() {
                continue;
            }
            let is_json =
                verify_json_ext && src_path.extension().and_then(|s| s.to_str()) == Some("json");
            copy_and_verify_file(&src_path, &dst_path, is_json)?;
            copied += 1;
        }
    }

    Ok(copied)
}

fn write_migration_state(
    target_dir: &Path,
    status: &str,
    source_bundle_id: Option<&str>,
    copied_files: usize,
) -> Result<(), String> {
    fs::create_dir_all(target_dir)
        .map_err(|e| format!("创建迁移目录失败 ({}): {e}", target_dir.display()))?;
    let state = MigrationStateFile {
        version: 1,
        status: status.to_string(),
        source_bundle_id: source_bundle_id.map(ToOwned::to_owned),
        handled_at_ms: Utc::now().timestamp_millis(),
        copied_files,
    };
    let bytes =
        serde_json::to_vec_pretty(&state).map_err(|e| format!("序列化迁移状态失败: {e}"))?;
    let state_path = target_dir.join(MIGRATION_STATE_FILENAME);
    atomic_replace_existing(
        &state_path,
        &bytes,
        EncodingSpec::Utf8,
        LineEnding::Lf,
        None,
        true,
    )
    .map_err(|e| format!("保存迁移状态失败: {e}"))?;
    Ok(())
}

fn load_migration_state(target_dir: &Path) -> Option<MigrationStateFile> {
    let bytes = fs::read(target_dir.join(MIGRATION_STATE_FILENAME)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn copy_all_legacy_artifacts(source_dir: &Path, target_dir: &Path) -> Result<usize, String> {
    fs::create_dir_all(target_dir)
        .map_err(|e| format!("创建目标数据目录失败 ({}): {e}", target_dir.display()))?;

    let mut copied = 0usize;

    let src_settings = source_dir.join("settings.json");
    if src_settings.is_file() {
        copy_and_verify_file(&src_settings, &target_dir.join("settings.json"), true)?;
        copied += 1;
    }

    let src_session = source_dir.join("session.json");
    if src_session.is_file() {
        copy_and_verify_file(&src_session, &target_dir.join("session.json"), true)?;
        copied += 1;
    }

    copied += copy_directory_verified(
        &source_dir.join("drafts"),
        &target_dir.join("drafts"),
        false,
        true,
    )?;

    copied += copy_directory_verified(
        &source_dir.join("replace-history"),
        &target_dir.join("replace-history"),
        false,
        true,
    )?;

    Ok(copied)
}

/// 在 AppState::initialize 加载配置前执行同级旧标识目录检查与安全迁移。
/// - `is_temp_fallback` 为 true 时拒绝迁移，避免把用户数据搬进临时目录；
/// - 仅旧目录有数据时自动复制并逐文件校验，不删除或改动旧目录；
/// - 双目录均有数据时保留新数据，返回 `ConflictPending` 交由用户决定；
/// - 完成后记录 `migration-state.json`，二次启动严格幂等。
pub fn run_startup_migration(
    target_app_data_dir: &Path,
    legacy_bundle_ids: &[&str],
    is_temp_fallback: bool,
) -> MigrationReport {
    if is_temp_fallback {
        return MigrationReport {
            status: MigrationStatus::SkippedTempFallback,
            source_bundle_id: None,
            source_dir: None,
            copied_files: 0,
            message: Some("未获取到系统应用数据目录，已跳过旧标识数据迁移".to_string()),
            conflict_source: None,
        };
    }

    if let Some(prev) = load_migration_state(target_app_data_dir) {
        if matches!(
            prev.status.as_str(),
            "completed" | "dismissed" | "fresh_install"
        ) {
            return MigrationReport {
                status: MigrationStatus::AlreadyHandled,
                source_bundle_id: prev.source_bundle_id,
                source_dir: None,
                copied_files: prev.copied_files,
                message: None,
                conflict_source: None,
            };
        }
    }

    let Some(parent_dir) = target_app_data_dir.parent() else {
        return MigrationReport {
            status: MigrationStatus::FreshInstall,
            source_bundle_id: None,
            source_dir: None,
            copied_files: 0,
            message: None,
            conflict_source: None,
        };
    };

    let target_name = target_app_data_dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");

    let legacy_source = legacy_bundle_ids
        .iter()
        .filter(|id| **id != target_name)
        .find_map(|id| {
            let candidate = parent_dir.join(id);
            inspect_data_dir(id, &candidate)
        });

    let target_existing = inspect_data_dir(target_name, target_app_data_dir);

    match (target_existing, legacy_source) {
        (None, None) => {
            let _ = write_migration_state(target_app_data_dir, "fresh_install", None, 0);
            MigrationReport {
                status: MigrationStatus::FreshInstall,
                source_bundle_id: None,
                source_dir: None,
                copied_files: 0,
                message: None,
                conflict_source: None,
            }
        }
        (Some(_), None) => {
            let _ = write_migration_state(target_app_data_dir, "completed", None, 0);
            MigrationReport {
                status: MigrationStatus::AlreadyHandled,
                source_bundle_id: None,
                source_dir: None,
                copied_files: 0,
                message: None,
                conflict_source: None,
            }
        }
        (Some(_), Some(legacy)) => MigrationReport {
            status: MigrationStatus::ConflictPending,
            source_bundle_id: Some(legacy.bundle_id.clone()),
            source_dir: Some(legacy.path.clone()),
            copied_files: 0,
            message: Some(format!(
                "检测到旧版本标识（{}）与应用新目录均存在配置或草稿，已保留当前新数据，可按需选择是否导入。",
                legacy.bundle_id
            )),
            conflict_source: Some(legacy),
        },
        (None, Some(legacy)) => {
            let src_path = PathBuf::from(&legacy.path);
            match copy_all_legacy_artifacts(&src_path, target_app_data_dir) {
                Ok(copied) => {
                    if let Err(err) = write_migration_state(
                        target_app_data_dir,
                        "completed",
                        Some(&legacy.bundle_id),
                        copied,
                    ) {
                        return MigrationReport {
                            status: MigrationStatus::FailedRetryable,
                            source_bundle_id: Some(legacy.bundle_id),
                            source_dir: Some(legacy.path),
                            copied_files: copied,
                            message: Some(err),
                            conflict_source: None,
                        };
                    }
                    MigrationReport {
                        status: MigrationStatus::Migrated,
                        source_bundle_id: Some(legacy.bundle_id.clone()),
                        source_dir: Some(legacy.path),
                        copied_files: copied,
                        message: Some(format!(
                            "已从旧版数据目录（{}）安全迁移 {} 个配置/草稿文件",
                            legacy.bundle_id, copied
                        )),
                        conflict_source: None,
                    }
                }
                Err(err) => {
                    // 迁移中途或校验失败：不写入 completed 标记，清理不完整副本，保留旧目录允许下次重试
                    let _ = fs::remove_file(target_app_data_dir.join("settings.json"));
                    let _ = fs::remove_file(target_app_data_dir.join("session.json"));
                    MigrationReport {
                        status: MigrationStatus::FailedRetryable,
                        source_bundle_id: Some(legacy.bundle_id),
                        source_dir: Some(legacy.path),
                        copied_files: 0,
                        message: Some(format!("旧数据迁移校验失败（原数据未改动，可重试）：{err}")),
                        conflict_source: None,
                    }
                }
            }
        }
    }
}

/// 当新旧两个标识目录都已有数据时，由用户显式决策处理，禁止静默覆盖。
pub fn resolve_conflict_migration(
    target_app_data_dir: &Path,
    source_dir: &Path,
    source_bundle_id: &str,
    action: ConflictMigrationAction,
) -> Result<MigrationReport, String> {
    match action {
        ConflictMigrationAction::KeepNew => {
            write_migration_state(target_app_data_dir, "dismissed", Some(source_bundle_id), 0)?;
            Ok(MigrationReport {
                status: MigrationStatus::AlreadyHandled,
                source_bundle_id: Some(source_bundle_id.to_string()),
                source_dir: Some(source_dir.to_string_lossy().into_owned()),
                copied_files: 0,
                message: Some("已保留当前新目录数据，未覆盖任何文件".to_string()),
                conflict_source: None,
            })
        }
        ConflictMigrationAction::ImportDraftsOnly => {
            let mut copied = 0usize;
            copied += copy_directory_verified(
                &source_dir.join("drafts"),
                &target_app_data_dir.join("drafts"),
                true,
                true,
            )?;
            copied += copy_directory_verified(
                &source_dir.join("replace-history"),
                &target_app_data_dir.join("replace-history"),
                true,
                true,
            )?;
            write_migration_state(
                target_app_data_dir,
                "completed",
                Some(source_bundle_id),
                copied,
            )?;
            Ok(MigrationReport {
                status: MigrationStatus::Migrated,
                source_bundle_id: Some(source_bundle_id.to_string()),
                source_dir: Some(source_dir.to_string_lossy().into_owned()),
                copied_files: copied,
                message: Some(format!("已补入旧版缺失草稿与记录共 {copied} 个文件")),
                conflict_source: None,
            })
        }
        ConflictMigrationAction::ImportOverwrite => {
            // 覆盖前先对现有 settings.json 留档备份，确保可回退
            let existing_settings = target_app_data_dir.join("settings.json");
            if existing_settings.is_file() {
                let ts = Utc::now().timestamp();
                let backup =
                    target_app_data_dir.join(format!("settings.before-import-{ts}.bak.json"));
                copy_and_verify_file(&existing_settings, &backup, false)?;
            }
            let copied = copy_all_legacy_artifacts(source_dir, target_app_data_dir)?;
            write_migration_state(
                target_app_data_dir,
                "completed",
                Some(source_bundle_id),
                copied,
            )?;
            Ok(MigrationReport {
                status: MigrationStatus::Migrated,
                source_bundle_id: Some(source_bundle_id.to_string()),
                source_dir: Some(source_dir.to_string_lossy().into_owned()),
                copied_files: copied,
                message: Some(format!("已备份当前设置并从旧版导入 {copied} 个文件")),
                conflict_source: None,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn seed_legacy_dir(dir: &Path) {
        fs::create_dir_all(dir.join("drafts")).unwrap();
        fs::create_dir_all(dir.join("replace-history")).unwrap();
        fs::write(
            dir.join("settings.json"),
            r#"{"schemaVersion":1,"firstSaveMode":"auto_name_direct","defaultExtension":"sql"}"#,
        )
        .unwrap();
        fs::write(
            dir.join("session.json"),
            r#"{"schemaVersion":1,"tabs":[],"activeDocId":null,"secondaryDocId":null,"splitOpen":false,"sidebarOpen":false,"workspaceRoot":null}"#,
        )
        .unwrap();
        fs::write(
            dir.join("drafts/doc-1.json"),
            r#"{"docId":"doc-1","title":"旧草稿","content":"SELECT 1;"}"#,
        )
        .unwrap();
        fs::write(
            dir.join("replace-history/batch-1.json"),
            r#"{"batchId":"batch-1"}"#,
        )
        .unwrap();
    }

    #[test]
    fn fresh_install_without_legacy_does_not_fail() {
        let tmp = TempDir::new().unwrap();
        let target = tmp.path().join("com.altair.quicknote");
        let rep = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(rep.status, MigrationStatus::FreshInstall);
        assert_eq!(rep.copied_files, 0);
    }

    #[test]
    fn skips_when_temp_fallback() {
        let tmp = TempDir::new().unwrap();
        let legacy = tmp.path().join("com.quicknote.app");
        seed_legacy_dir(&legacy);
        let target = tmp.path().join("com.altair.quicknote");
        let rep = run_startup_migration(&target, LEGACY_BUNDLE_IDS, true);
        assert_eq!(rep.status, MigrationStatus::SkippedTempFallback);
        assert!(!target.join("settings.json").exists());
    }

    #[test]
    fn migrates_legacy_preserves_old_dir_and_is_idempotent_on_second_launch() {
        let tmp = TempDir::new().unwrap();
        let legacy = tmp.path().join("com.quicknote.app");
        seed_legacy_dir(&legacy);
        let target = tmp.path().join("com.altair.quicknote");

        let first = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(first.status, MigrationStatus::Migrated);
        assert_eq!(first.source_bundle_id.as_deref(), Some("com.quicknote.app"));
        assert_eq!(first.copied_files, 4);
        assert!(target.join("settings.json").is_file());
        assert!(target.join("session.json").is_file());
        assert!(target.join("drafts/doc-1.json").is_file());
        assert!(target.join("replace-history/batch-1.json").is_file());
        // 旧目录保留不动
        assert!(legacy.join("drafts/doc-1.json").is_file());

        // 用户删除已迁移草稿后二次启动，绝不能重新复活旧草稿
        fs::remove_file(target.join("drafts/doc-1.json")).unwrap();
        let second = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(second.status, MigrationStatus::AlreadyHandled);
        assert!(!target.join("drafts/doc-1.json").exists());
    }

    #[test]
    fn both_dirs_existing_preserves_new_and_reports_conflict_pending() {
        let tmp = TempDir::new().unwrap();
        let legacy = tmp.path().join("com.quicknote.app");
        let target = tmp.path().join("com.altair.quicknote");
        seed_legacy_dir(&legacy);
        fs::create_dir_all(&target).unwrap();
        fs::write(
            target.join("settings.json"),
            r#"{"schemaVersion":2,"defaultExtension":"md"}"#,
        )
        .unwrap();

        let rep = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(rep.status, MigrationStatus::ConflictPending);
        assert!(rep.conflict_source.is_some());
        // 新目录数据未被静默覆盖
        assert!(fs::read_to_string(target.join("settings.json"))
            .unwrap()
            .contains("\"md\""));

        // 用户选择仅补入草稿
        let resolved = resolve_conflict_migration(
            &target,
            &legacy,
            "com.quicknote.app",
            ConflictMigrationAction::ImportDraftsOnly,
        )
        .unwrap();
        assert_eq!(resolved.status, MigrationStatus::Migrated);
        assert!(target.join("drafts/doc-1.json").is_file());
        assert!(fs::read_to_string(target.join("settings.json"))
            .unwrap()
            .contains("\"md\""));
    }

    #[test]
    fn corrupt_legacy_json_fails_retryably_and_succeeds_after_fix() {
        let tmp = TempDir::new().unwrap();
        let legacy = tmp.path().join("com.quicknote.app");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join("settings.json"), "{ broken json").unwrap();
        let target = tmp.path().join("com.altair.quicknote");

        let failed = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(failed.status, MigrationStatus::FailedRetryable);
        assert!(!target.join("settings.json").exists());

        // 修复源后重启应能再次重试并成功
        fs::write(legacy.join("settings.json"), r#"{"schemaVersion":1}"#).unwrap();
        let retried = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
        assert_eq!(retried.status, MigrationStatus::Migrated);
        assert!(target.join("settings.json").is_file());
    }
}
