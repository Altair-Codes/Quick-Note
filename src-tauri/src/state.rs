use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use frostnote_core::{AppSettings, EncodingSpec, LineEnding};
use frostnote_fs::{
    atomic_replace_existing, resolve_conflict_migration, run_startup_migration,
    ConflictMigrationAction, DocumentWriteQueue, DraftStore, MigrationReport, MigrationStatus,
    SessionStore, LEGACY_BUNDLE_IDS,
};

use crate::updater::{CachedAvailableUpdate, PreparedInstallPlan, UpdateStateSnapshot};

pub struct AppState {
    pub app_data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub settings: Mutex<AppSettings>,
    pub settings_load_warning: Mutex<Option<String>>,
    pub migration_report: Mutex<MigrationReport>,
    pub write_queue: DocumentWriteQueue,
    pub draft_store: DraftStore,
    pub session_store: SessionStore,
    pub pending_open_paths: Mutex<Vec<String>>,
    pub active_search_cancel: Mutex<Option<Arc<AtomicBool>>>,
    pub allow_exit: AtomicBool,
    pub seq_counter: AtomicU32,
    pub update_state: Mutex<UpdateStateSnapshot>,
    pub cached_available_update: Mutex<Option<CachedAvailableUpdate>>,
    pub prepared_update: Mutex<Option<PreparedInstallPlan>>,
    pub update_busy: AtomicBool,
}

impl AppState {
    pub fn initialize(app_data_dir: PathBuf, is_temp_fallback: bool) -> Self {
        let migration_report =
            run_startup_migration(&app_data_dir, LEGACY_BUNDLE_IDS, is_temp_fallback);

        let _ = fs::create_dir_all(&app_data_dir);
        let settings_path = app_data_dir.join("settings.json");
        let drafts_dir = app_data_dir.join("drafts");
        let session_path = app_data_dir.join("session.json");

        let (settings, load_warning) = load_and_migrate_settings(&app_data_dir, &settings_path);

        Self {
            app_data_dir,
            settings_path,
            settings: Mutex::new(settings),
            settings_load_warning: Mutex::new(load_warning),
            migration_report: Mutex::new(migration_report),
            write_queue: DocumentWriteQueue::new(),
            draft_store: DraftStore::new(drafts_dir),
            session_store: SessionStore::new(session_path),
            pending_open_paths: Mutex::new(Vec::new()),
            active_search_cancel: Mutex::new(None),
            allow_exit: AtomicBool::new(false),
            seq_counter: AtomicU32::new(1),
            update_state: Mutex::new(UpdateStateSnapshot::initial()),
            cached_available_update: Mutex::new(None),
            prepared_update: Mutex::new(None),
            update_busy: AtomicBool::new(false),
        }
    }

    pub fn current_settings(&self) -> AppSettings {
        self.settings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn current_migration_report(&self) -> MigrationReport {
        self.migration_report
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn current_settings_load_warning(&self) -> Option<String> {
        self.settings_load_warning
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn resolve_legacy_conflict(
        &self,
        action: ConflictMigrationAction,
    ) -> Result<(MigrationReport, AppSettings), String> {
        let current = self.current_migration_report();
        if current.status != MigrationStatus::ConflictPending {
            return Ok((current, self.current_settings()));
        }
        let Some(src_dir) = current.source_dir.as_deref() else {
            return Err("未找到待处理的旧数据目录".to_string());
        };
        let bundle_id = current.source_bundle_id.as_deref().unwrap_or("legacy");

        let next_report =
            resolve_conflict_migration(&self.app_data_dir, Path::new(src_dir), bundle_id, action)?;

        // 重新加载并按需升级设置
        let (reloaded, warn) = load_and_migrate_settings(&self.app_data_dir, &self.settings_path);
        *self.settings.lock().unwrap_or_else(|e| e.into_inner()) = reloaded.clone();
        *self
            .settings_load_warning
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = warn;
        *self
            .migration_report
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = next_report.clone();

        Ok((next_report, reloaded))
    }

    pub fn update_and_persist_settings(&self, next: AppSettings) -> Result<AppSettings, String> {
        // 若磁盘原有 settings.json 之前解析失败，首次覆盖写入前先留存备份，严禁静默丢失原始损坏配置
        let had_warning = self
            .settings_load_warning
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some();
        if had_warning && self.settings_path.is_file() {
            if let Ok(raw_old) = fs::read(&self.settings_path) {
                let ts = chrono::Utc::now().timestamp();
                let backup = self
                    .app_data_dir
                    .join(format!("settings.corrupt-{ts}.bak.json"));
                let _ = atomic_replace_existing(
                    &backup,
                    &raw_old,
                    EncodingSpec::Utf8,
                    LineEnding::Lf,
                    None,
                    true,
                );
            }
        }

        let sanitized = next.sanitized();
        let json =
            serde_json::to_vec_pretty(&sanitized).map_err(|e| format!("序列化设置失败：{e}"))?;
        atomic_replace_existing(
            &self.settings_path,
            &json,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        )
        .map_err(|e| e.to_string())?;

        let mut guard = self.settings.lock().unwrap_or_else(|e| e.into_inner());
        *guard = sanitized.clone();
        *self
            .settings_load_warning
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = None;
        Ok(sanitized)
    }

    pub fn enqueue_open_paths(&self, paths: Vec<String>) {
        if paths.is_empty() {
            return;
        }
        let mut guard = self
            .pending_open_paths
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        for p in paths {
            if !guard.contains(&p) {
                guard.push(p);
            }
        }
    }

    pub fn drain_open_paths(&self) -> Vec<String> {
        let mut guard = self
            .pending_open_paths
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *guard)
    }

    /// 预览候选序号时不消耗递增计数器（重复打开、切换格式、取消均不跳号）
    pub fn peek_sequence_number(&self) -> u32 {
        self.seq_counter.load(Ordering::Relaxed)
    }

    pub fn next_sequence_number(&self) -> u32 {
        self.seq_counter.fetch_add(1, Ordering::Relaxed)
    }

    pub fn replace_search_cancel_token(&self) -> Arc<AtomicBool> {
        let mut guard = self
            .active_search_cancel
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
        let token = Arc::new(AtomicBool::new(false));
        *guard = Some(Arc::clone(&token));
        token
    }
}

/// 安全加载并幂等升级设置文件：
/// - 磁盘不存在时返回 v2 默认设置；
/// - JSON 损坏/解析失败时绝不用空默认值覆盖磁盘原文件，仅返回警告；
/// - 从 v1 迁移至 v2 前先备份 `settings.v1.backup.json`，写回新版后立即回读校验，失败则恢复备份。
fn load_and_migrate_settings(app_data_dir: &Path, path: &Path) -> (AppSettings, Option<String>) {
    if !path.exists() {
        return (AppSettings::default(), None);
    }

    let raw_bytes = match fs::read(path) {
        Ok(b) => b,
        Err(err) => {
            return (
                AppSettings::default(),
                Some(format!(
                    "读取设置文件失败，已临时使用默认设置且未覆盖原文件：{err}"
                )),
            );
        }
    };

    let parsed: AppSettings = match serde_json::from_slice(&raw_bytes) {
        Ok(s) => s,
        Err(err) => {
            // 严禁覆盖损坏的旧设置文件！
            return (
                AppSettings::default(),
                Some(format!(
                    "原设置文件解析失败，已保留原文件未覆盖，当前以默认配置运行：{err}"
                )),
            );
        }
    };

    let (upgraded, did_migrate) = parsed.migrate_from_legacy();
    if !did_migrate {
        return (upgraded, None);
    }

    let backup_path = app_data_dir.join("settings.v1.backup.json");
    if !backup_path.exists() {
        let _ = atomic_replace_existing(
            &backup_path,
            &raw_bytes,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        );
    }

    if let Ok(next_json) = serde_json::to_vec_pretty(&upgraded) {
        if atomic_replace_existing(
            path,
            &next_json,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        )
        .is_ok()
        {
            // 写入后立即回读校验
            if let Ok(verify_bytes) = fs::read(path) {
                if serde_json::from_slice::<AppSettings>(&verify_bytes).is_ok() {
                    return (upgraded, None);
                }
            }
            // 回读失败时从备份恢复
            let _ = atomic_replace_existing(
                path,
                &raw_bytes,
                EncodingSpec::Utf8,
                LineEnding::Lf,
                None,
                true,
            );
            return (
                upgraded,
                Some("设置升级校验未通过，已自动还原旧版设置备份".to_string()),
            );
        }
    }

    (upgraded, None)
}
