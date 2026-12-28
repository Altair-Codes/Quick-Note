use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use frostnote_core::{AppSettings, EncodingSpec, LineEnding};
use frostnote_fs::{atomic_replace_existing, DocumentWriteQueue, DraftStore, SessionStore};

pub struct AppState {
    pub app_data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub settings: Mutex<AppSettings>,
    pub write_queue: DocumentWriteQueue,
    pub draft_store: DraftStore,
    pub session_store: SessionStore,
    pub pending_open_paths: Mutex<Vec<String>>,
    pub active_search_cancel: Mutex<Option<Arc<AtomicBool>>>,
    pub allow_exit: AtomicBool,
    pub seq_counter: AtomicU32,
}

impl AppState {
    pub fn initialize(app_data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&app_data_dir);
        let settings_path = app_data_dir.join("settings.json");
        let drafts_dir = app_data_dir.join("drafts");
        let session_path = app_data_dir.join("session.json");

        let settings = load_settings_from_disk(&settings_path).unwrap_or_default();

        Self {
            app_data_dir,
            settings_path,
            settings: Mutex::new(settings),
            write_queue: DocumentWriteQueue::new(),
            draft_store: DraftStore::new(drafts_dir),
            session_store: SessionStore::new(session_path),
            pending_open_paths: Mutex::new(Vec::new()),
            active_search_cancel: Mutex::new(None),
            allow_exit: AtomicBool::new(false),
            seq_counter: AtomicU32::new(1),
        }
    }

    pub fn current_settings(&self) -> AppSettings {
        self.settings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn update_and_persist_settings(&self, next: AppSettings) -> Result<AppSettings, String> {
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

fn load_settings_from_disk(path: &Path) -> Option<AppSettings> {
    let bytes = fs::read(path).ok()?;
    let parsed: AppSettings = serde_json::from_slice(&bytes).ok()?;
    Some(parsed.sanitized())
}
