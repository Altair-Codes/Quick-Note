use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use chrono::Local;
use frostnote_core::{
    compute_line_diff, encode_text_strict, generate_auto_filename, generate_candidate_stem,
    parse_quick_ext_favorites_json, preview_next_save_path, resolve_save_target,
    revert_single_hunk, AppSettings, DiffHunk, EncodingSpec, FavoriteFolder, LineEnding,
    NamingRule, SaveOrigin, SaveTargetDecision,
};
use frostnote_fs::{
    check_external_change, create_exclusive_auto_named, create_exclusive_explicit,
    inspect_file_size, read_document_relative_image, read_file_document, read_large_file_chunk,
    save_document_bytes, save_pasted_image_asset, save_to_explicit_target,
    search_large_file_stream, ConflictMigrationAction, DraftRecord, DraftSummary,
    ExplicitConflictResolution, ExternalChangeState, FileIdentity, FsError, LargeFileChunk,
    LargeFileInspection, LargeFileMatch, LoadedDocument, LoadedImageAsset, MigrationReport,
    SaveOutcome, SavedImageAsset, SessionSnapshot,
};
use frostnote_workspace::{
    apply_replace_in_roots, create_directory_in_tree, detect_git_branch, extract_symbols_from_text,
    find_definitions_in_roots, find_references_in_roots, fuzzy_find_files,
    fuzzy_find_files_in_roots, get_git_file_revision, get_git_file_statuses,
    index_workspace_symbols, language_capability_matrix, list_directory_entries,
    list_directory_entries_with_excludes, list_replace_history, preview_replace_in_roots,
    rename_entry_in_tree, restore_replace_batch, search_in_project, search_in_roots,
    DocumentSymbol, FuzzyFileMatch, GitDiffTarget, LanguageCapability, ProjectReplacePreview,
    ProjectSearchOptions, ProjectSearchResult, ReferenceMatch, ReplaceApplyReport,
    ReplaceBatchSummary, ReplaceRestoreReport, TreeEntry,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::platform::{
    current_platform, detect_quick_extensions_companion, file_manager_label,
    launch_quick_extensions_app, open_https_url_in_browser, open_path_in_system_app,
    resolve_documents_dir, resolve_home_dir, reveal_path_in_os_file_manager, AppEnvironmentInfo,
    QuickExtCompanionStatus,
};
use crate::state::AppState;
use crate::updater::{self, UpdateStateSnapshot};
use crate::window::{open_new_editor_window, open_or_focus_settings_window};

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IpcErrorDetails {
    pub conflict_disk_text: Option<String>,
    pub conflict_disk_hash: Option<String>,
    pub existing_identity: Option<FileIdentity>,
    pub suggested_copy_name: Option<String>,
    pub target_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IpcError {
    pub code: String,
    pub message: String,
    #[serde(flatten)]
    pub details: Option<Box<IpcErrorDetails>>,
}

impl From<FsError> for IpcError {
    fn from(err: FsError) -> Self {
        let code = serde_json::to_value(err.code())
            .ok()
            .and_then(|v| v.as_str().map(ToOwned::to_owned))
            .unwrap_or_else(|| "io_error".to_string());
        match err {
            FsError::ExternalConflict {
                path,
                disk_text,
                disk_hash,
            } => Self {
                code,
                message: format!("磁盘文件已被其他程序修改：{path}"),
                details: Some(Box::new(IpcErrorDetails {
                    conflict_disk_text: Some(disk_text),
                    conflict_disk_hash: Some(disk_hash),
                    target_path: Some(path),
                    ..Default::default()
                })),
            },
            FsError::AlreadyExistsWithIdentity {
                path,
                existing_identity,
                suggested_copy_name,
            } => Self {
                code,
                message: format!("目标位置已存在同名文件：{path}"),
                details: Some(Box::new(IpcErrorDetails {
                    existing_identity: existing_identity.map(|b| *b),
                    suggested_copy_name: Some(suggested_copy_name),
                    target_path: Some(path),
                    ..Default::default()
                })),
            },
            FsError::TargetChangedDuringConfirmation {
                path,
                current_identity,
            } => Self {
                code,
                message: format!("等待确认期间目标文件已被修改或移除，请重新核对：{path}"),
                details: Some(Box::new(IpcErrorDetails {
                    existing_identity: current_identity.map(|b| *b),
                    target_path: Some(path),
                    ..Default::default()
                })),
            },
            other => Self {
                code,
                message: other.to_string(),
                details: None,
            },
        }
    }
}

impl IpcError {
    fn simple(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            details: None,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocumentRequest {
    pub doc_id: String,
    pub origin: SaveOrigin,
    pub text: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub revision: u64,
    pub explicit_filename: Option<String>,
    pub overwrite_explicit: bool,
    pub expected_identity: Option<FileIdentity>,
    pub force_overwrite: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocumentResponse {
    pub outcome: SaveOutcome,
    pub saved_revision: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocumentAsRequest {
    pub doc_id: String,
    pub target_path: String,
    pub text: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub revision: u64,
    #[serde(default)]
    pub conflict_resolution: Option<ExplicitConflictResolution>,
    #[serde(default)]
    pub bound_path: Option<String>,
    #[serde(default)]
    pub expected_bound_identity: Option<FileIdentity>,
    #[serde(default)]
    pub force_overwrite: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveToTargetRequest {
    pub doc_id: String,
    pub target_dir: String,
    pub filename: String,
    /// 是否使用的是系统默认目录（仅当与真实系统默认目录一致时才允许首次按需创建）
    #[serde(default)]
    pub use_system_default_dir: bool,
    pub text: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub revision: u64,
    pub conflict_resolution: ExplicitConflictResolution,
    /// 若当前文档已绑定路径且本次保存目标恰好为同一路径，改走原位外部冲突检查
    #[serde(default)]
    pub current_bound_path: Option<String>,
    #[serde(default)]
    pub expected_bound_identity: Option<FileIdentity>,
    #[serde(default)]
    pub force_overwrite_bound: bool,
    /// 是否消耗顺序编号计数器（仅在首次按顺序规则实际落盘成功后递增）
    #[serde(default)]
    pub consume_sequence_counter: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationStatusResponse {
    pub report: MigrationReport,
    pub settings_load_warning: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCandidateSuggestion {
    pub stem: String,
    pub default_dir: String,
    pub is_system_default_dir: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExtPreviewEntry {
    pub folder: FavoriteFolder,
    pub exists: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExtFilePreviewResponse {
    pub items: Vec<QuickExtPreviewEntry>,
    pub skipped_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryCheckResult {
    pub exists: bool,
    pub is_dir: bool,
    pub writable: bool,
}

#[tauri::command]
pub fn get_app_info(state: State<'_, AppState>) -> AppEnvironmentInfo {
    let docs = resolve_documents_dir();
    let default_dir = AppSettings::default().effective_default_save_dir(&docs);
    AppEnvironmentInfo {
        app_name: "QuickNote".to_string(),
        display_name_zh: "快捷笔记".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: current_platform().to_string(),
        file_manager_name: file_manager_label().to_string(),
        documents_dir: docs.to_string_lossy().into_owned(),
        system_default_save_dir: default_dir.to_string_lossy().into_owned(),
        app_data_dir: state.app_data_dir.to_string_lossy().into_owned(),
    }
}

#[tauri::command]
pub fn get_migration_status(state: State<'_, AppState>) -> MigrationStatusResponse {
    MigrationStatusResponse {
        report: state.current_migration_report(),
        settings_load_warning: state.current_settings_load_warning(),
    }
}

#[tauri::command]
pub fn resolve_legacy_migration(
    app: AppHandle,
    state: State<'_, AppState>,
    action: ConflictMigrationAction,
) -> Result<MigrationStatusResponse, IpcError> {
    let (report, settings) = state
        .resolve_legacy_conflict(action)
        .map_err(|msg| IpcError::simple("migration_error", msg))?;
    let _ = app.emit("frostnote:settings-changed", &settings);
    Ok(MigrationStatusResponse {
        report,
        settings_load_warning: state.current_settings_load_warning(),
    })
}

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> AppSettings {
    state.current_settings()
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, IpcError> {
    let saved = state
        .update_and_persist_settings(settings)
        .map_err(|msg| IpcError::simple("settings_save_failed", msg))?;
    let _ = app.emit("frostnote:settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn preview_next_path(settings: AppSettings) -> String {
    let docs = resolve_documents_dir();
    preview_next_save_path(&settings, &docs, Local::now())
}

#[tauri::command]
pub fn suggest_save_candidate(
    state: State<'_, AppState>,
    content: String,
) -> SaveCandidateSuggestion {
    let settings = state.current_settings();
    let docs = resolve_documents_dir();
    // 仅窥视当前序号，不递增；重复打开面板、切换格式、取消均不消耗序号
    let seq = state.peek_sequence_number();
    let stem = generate_candidate_stem(&content, &settings, Local::now(), seq);
    let default_dir = settings.effective_default_save_dir(&docs);
    SaveCandidateSuggestion {
        stem,
        default_dir: default_dir.to_string_lossy().into_owned(),
        is_system_default_dir: settings.is_using_system_default_dir(),
    }
}

#[tauri::command]
pub fn open_with_system_app(path: String) -> Result<(), IpcError> {
    open_path_in_system_app(Path::new(&path))
        .map_err(|msg| IpcError::simple("open_external_failed", msg))
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle, tab: Option<String>) -> Result<(), IpcError> {
    open_or_focus_settings_window(&app, tab.as_deref())
        .map_err(|m| IpcError::simple("window_error", m))
}

#[tauri::command]
pub fn inspect_file(path: String) -> Result<LargeFileInspection, IpcError> {
    inspect_file_size(Path::new(&path)).map_err(Into::into)
}

#[tauri::command]
pub fn open_file(
    path: String,
    forced_encoding: Option<EncodingSpec>,
) -> Result<LoadedDocument, IpcError> {
    read_file_document(Path::new(&path), forced_encoding).map_err(Into::into)
}

#[tauri::command]
pub fn read_large_file_chunk_cmd(
    path: String,
    byte_offset: u64,
    max_bytes: usize,
) -> Result<LargeFileChunk, IpcError> {
    read_large_file_chunk(Path::new(&path), byte_offset, max_bytes).map_err(Into::into)
}

#[tauri::command]
pub fn search_large_file_cmd(
    path: String,
    query: String,
    case_sensitive: bool,
    max_matches: usize,
) -> Result<Vec<LargeFileMatch>, IpcError> {
    search_large_file_stream(Path::new(&path), &query, case_sensitive, max_matches)
        .map_err(Into::into)
}

#[tauri::command]
pub fn save_document(
    state: State<'_, AppState>,
    req: SaveDocumentRequest,
) -> Result<SaveDocumentResponse, IpcError> {
    // 同一文档串行写入锁，防止连按 ⌘S 或中途继续输入导致并发竞争
    let doc_lock = state.write_queue.lock_for(&req.doc_id);
    let _guard = doc_lock.lock().unwrap_or_else(|e| e.into_inner());

    let settings = state.current_settings();
    let docs_dir = resolve_documents_dir();
    let decision = resolve_save_target(&req.origin, &settings, &docs_dir);

    let outcome = match decision {
        SaveTargetDecision::WriteBoundPath(path) => save_document_bytes(
            &req.text,
            req.encoding,
            req.line_ending,
            &path,
            req.expected_identity.as_ref(),
            req.force_overwrite,
        )?,
        SaveTargetDecision::CreateInDirectory {
            directory,
            allow_create_dir_lazily,
            ..
        } => {
            let bytes = encode_text_strict(&req.text, req.encoding, req.line_ending)
                .map_err(FsError::from)?;
            if let Some(raw_name) = req
                .explicit_filename
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                create_exclusive_explicit(
                    &directory,
                    allow_create_dir_lazily,
                    raw_name,
                    &bytes,
                    req.encoding,
                    req.line_ending,
                    req.overwrite_explicit,
                )?
            } else {
                let seq = state.next_sequence_number();
                let generated = generate_auto_filename(&req.text, &settings, Local::now(), seq);
                create_exclusive_auto_named(
                    &directory,
                    allow_create_dir_lazily,
                    &generated.stem,
                    &generated.extension,
                    &bytes,
                    req.encoding,
                    req.line_ending,
                )?
            }
        }
    };

    Ok(SaveDocumentResponse {
        outcome,
        saved_revision: req.revision,
    })
}

fn same_path_target(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => false,
    }
}

#[tauri::command]
pub fn save_to_target(
    state: State<'_, AppState>,
    req: SaveToTargetRequest,
) -> Result<SaveDocumentResponse, IpcError> {
    let doc_lock = state.write_queue.lock_for(&req.doc_id);
    let _guard = doc_lock.lock().unwrap_or_else(|e| e.into_inner());

    let settings = state.current_settings();
    let docs_dir = resolve_documents_dir();
    let sys_default_dir = AppSettings::default().effective_default_save_dir(&docs_dir);

    let target_dir = PathBuf::from(req.target_dir.trim());
    if req.target_dir.trim().is_empty() {
        return Err(IpcError::simple(
            "directory_unavailable",
            "保存目录不能为空",
        ));
    }

    // 仅当目标确实为系统默认目录（<Documents>/随手笔记）且来源声明为系统默认时，才允许首次按需创建
    let allow_create_dir_lazily = req.use_system_default_dir
        && settings.is_using_system_default_dir()
        && target_dir == sys_default_dir;

    let candidate_path = target_dir.join(req.filename.trim());

    // 若目标路径恰好是当前文档已绑定的原路径，走原地外部冲突检查，不静默无条件覆盖
    let is_same_as_bound = req
        .current_bound_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|bound| same_path_target(Path::new(bound), &candidate_path))
        .unwrap_or(false);

    let outcome = if is_same_as_bound {
        save_document_bytes(
            &req.text,
            req.encoding,
            req.line_ending,
            &candidate_path,
            req.expected_bound_identity.as_ref(),
            req.force_overwrite_bound,
        )?
    } else {
        let bytes =
            encode_text_strict(&req.text, req.encoding, req.line_ending).map_err(FsError::from)?;
        save_to_explicit_target(
            &target_dir,
            allow_create_dir_lazily,
            &req.filename,
            &bytes,
            req.encoding,
            req.line_ending,
            req.conflict_resolution,
        )?
    };

    if req.consume_sequence_counter && settings.naming_rule == NamingRule::Sequential {
        let _ = state.next_sequence_number();
    }

    Ok(SaveDocumentResponse {
        outcome,
        saved_revision: req.revision,
    })
}

#[tauri::command]
pub fn save_document_as(
    state: State<'_, AppState>,
    req: SaveDocumentAsRequest,
) -> Result<SaveDocumentResponse, IpcError> {
    let doc_lock = state.write_queue.lock_for(&req.doc_id);
    let _guard = doc_lock.lock().unwrap_or_else(|e| e.into_inner());

    let target = PathBuf::from(&req.target_path);
    let parent_dir = target
        .parent()
        .ok_or_else(|| IpcError::simple("directory_unavailable", "目标路径缺少父目录"))?;
    let filename = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| IpcError::simple("invalid_path", "目标文件名无效"))?;

    let is_same_as_bound = req
        .bound_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|bound| same_path_target(Path::new(bound), &target))
        .unwrap_or(false);

    let outcome = if is_same_as_bound {
        save_document_bytes(
            &req.text,
            req.encoding,
            req.line_ending,
            &target,
            req.expected_bound_identity.as_ref(),
            req.force_overwrite,
        )?
    } else {
        let bytes =
            encode_text_strict(&req.text, req.encoding, req.line_ending).map_err(FsError::from)?;
        // 默认先排他创建，不再无条件静默覆盖已有目标
        let resolution = req
            .conflict_resolution
            .unwrap_or(ExplicitConflictResolution::FailIfExists);
        save_to_explicit_target(
            parent_dir,
            false,
            filename,
            &bytes,
            req.encoding,
            req.line_ending,
            resolution,
        )?
    };

    Ok(SaveDocumentResponse {
        outcome,
        saved_revision: req.revision,
    })
}

#[tauri::command]
pub fn check_document_external_change(
    path: String,
    expected_identity: FileIdentity,
    forced_encoding: Option<EncodingSpec>,
) -> Result<ExternalChangeState, IpcError> {
    check_external_change(Path::new(&path), &expected_identity, forced_encoding).map_err(Into::into)
}

#[tauri::command]
pub fn save_draft(state: State<'_, AppState>, record: DraftRecord) -> Result<(), IpcError> {
    state.draft_store.save_draft(record).map_err(Into::into)
}

#[tauri::command]
pub fn load_draft(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<Option<DraftRecord>, IpcError> {
    state.draft_store.load_draft(&doc_id).map_err(Into::into)
}

#[tauri::command]
pub fn remove_draft(state: State<'_, AppState>, doc_id: String) -> Result<(), IpcError> {
    state.draft_store.remove_draft(&doc_id).map_err(Into::into)
}

#[tauri::command]
pub fn list_drafts(state: State<'_, AppState>) -> Result<Vec<DraftSummary>, IpcError> {
    state.draft_store.list_summaries().map_err(Into::into)
}

#[tauri::command]
pub fn load_session(state: State<'_, AppState>) -> Result<Option<SessionSnapshot>, IpcError> {
    state.session_store.load().map_err(Into::into)
}

#[tauri::command]
pub fn save_session(state: State<'_, AppState>, snapshot: SessionSnapshot) -> Result<(), IpcError> {
    state.session_store.save(snapshot).map_err(Into::into)
}

#[tauri::command]
pub fn consume_pending_open_paths(state: State<'_, AppState>) -> Vec<String> {
    state.drain_open_paths()
}

#[tauri::command]
pub fn confirm_app_exit(app: AppHandle, state: State<'_, AppState>) {
    state.allow_exit.store(true, Ordering::SeqCst);
    if let Some(settings_win) = app.get_webview_window("settings") {
        let _ = settings_win.destroy();
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.destroy();
    }
    app.exit(0);
}

#[tauri::command]
pub fn list_directory(dir: String, show_ignored: bool) -> Result<Vec<TreeEntry>, IpcError> {
    list_directory_entries(Path::new(&dir), show_ignored)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))
}

#[tauri::command]
pub fn create_tree_file(parent_dir: String, filename: String) -> Result<SaveOutcome, IpcError> {
    create_exclusive_explicit(
        Path::new(&parent_dir),
        false,
        &filename,
        b"",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        false,
    )
    .map_err(Into::into)
}

#[tauri::command]
pub fn create_tree_folder(parent_dir: String, folder_name: String) -> Result<String, IpcError> {
    let created = create_directory_in_tree(Path::new(&parent_dir), &folder_name)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))?;
    Ok(created.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn rename_tree_entry(old_path: String, new_name: String) -> Result<String, IpcError> {
    let renamed = rename_entry_in_tree(Path::new(&old_path), &new_name)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))?;
    Ok(renamed.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn delete_tree_entry(target_path: String) -> Result<(), IpcError> {
    let p = Path::new(&target_path);
    if !p.exists() {
        return Err(IpcError::simple(
            "not_found",
            format!("路径不存在：{target_path}"),
        ));
    }
    let res = if p.is_dir() {
        fs::remove_dir_all(p)
    } else {
        fs::remove_file(p)
    };
    res.map_err(|e| FsError::from_io(target_path, e).into())
}

#[tauri::command]
pub fn fuzzy_find_project_files(
    root: String,
    query: String,
    limit: usize,
) -> Result<Vec<FuzzyFileMatch>, IpcError> {
    fuzzy_find_files(Path::new(&root), &query, limit)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))
}

#[tauri::command]
pub async fn search_project_text(
    state: State<'_, AppState>,
    root: String,
    options: ProjectSearchOptions,
) -> Result<ProjectSearchResult, IpcError> {
    let cancel_token = state.replace_search_cancel_token();
    tauri::async_runtime::spawn_blocking(move || {
        search_in_project(Path::new(&root), &options, &cancel_token)
            .map_err(|e| IpcError::simple("search_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("search_join_error", e.to_string()))?
}

#[tauri::command]
pub fn get_git_branch(path: String) -> Option<String> {
    detect_git_branch(Path::new(&path))
}

#[tauri::command]
pub fn reveal_in_file_manager(path: String) -> Result<(), IpcError> {
    reveal_path_in_os_file_manager(Path::new(&path))
        .map_err(|msg| IpcError::simple("reveal_failed", msg))
}

#[tauri::command]
pub fn check_directory_accessible(path: String) -> DirectoryCheckResult {
    let p = Path::new(&path);
    if !p.exists() {
        return DirectoryCheckResult {
            exists: false,
            is_dir: false,
            writable: false,
        };
    }
    let is_dir = p.is_dir();
    let writable = if is_dir {
        let probe = p.join(format!(".frostnote-probe-{}", uuid::Uuid::new_v4()));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&probe)
        {
            Ok(_) => {
                let _ = fs::remove_file(&probe);
                true
            }
            Err(_) => false,
        }
    } else {
        false
    };
    DirectoryCheckResult {
        exists: true,
        is_dir,
        writable,
    }
}

#[tauri::command]
pub fn check_path_kind(path: String) -> String {
    let p = Path::new(&path);
    if !p.exists() {
        "missing".to_string()
    } else if p.is_dir() {
        "dir".to_string()
    } else {
        "file".to_string()
    }
}

#[tauri::command]
pub fn preview_quick_ext_import(
    json_path: String,
) -> Result<QuickExtFilePreviewResponse, IpcError> {
    let raw = fs::read_to_string(&json_path).map_err(|e| FsError::from_io(&json_path, e))?;
    let home = resolve_home_dir();
    let preview = parse_quick_ext_favorites_json(&raw, &home).map_err(FsError::from)?;
    let items = preview
        .items
        .into_iter()
        .map(|folder| {
            let exists = PathBuf::from(&folder.path).is_dir();
            QuickExtPreviewEntry { folder, exists }
        })
        .collect();
    Ok(QuickExtFilePreviewResponse {
        items,
        skipped_count: preview.skipped_count,
    })
}

#[tauri::command]
pub fn detect_quick_extensions() -> QuickExtCompanionStatus {
    detect_quick_extensions_companion()
}

#[tauri::command]
pub fn preview_installed_quick_ext_favorites() -> Result<QuickExtFilePreviewResponse, IpcError> {
    let status = detect_quick_extensions_companion();
    if !status.installed {
        return Err(IpcError::simple(
            "companion_not_installed",
            "未检测到已安装的「快捷扩展 (QuickExtensions)」，无法直接同步常用目录。",
        ));
    }
    let Some(cfg_path) = status.config_path else {
        return Err(IpcError::simple(
            "companion_config_missing",
            "已检测到快捷扩展，但尚未找到其本地配置文件（请先打开一次快捷扩展）。",
        ));
    };
    preview_quick_ext_import(cfg_path)
}

#[tauri::command]
pub fn launch_quick_extensions() -> Result<(), IpcError> {
    launch_quick_extensions_app().map_err(|msg| IpcError::simple("companion_launch_failed", msg))
}

// ===== P2 进阶命令：多窗口、多根搜索与批量替换、行级 Diff、Git 差异与项目符号索引 =====

#[tauri::command]
pub fn open_new_window(app: AppHandle) -> Result<String, IpcError> {
    open_new_editor_window(&app).map_err(|m| IpcError::simple("window_error", m))
}

#[tauri::command]
pub fn list_directory_with_excludes(
    dir: String,
    show_ignored: bool,
    excludes: Vec<String>,
) -> Result<Vec<TreeEntry>, IpcError> {
    list_directory_entries_with_excludes(Path::new(&dir), show_ignored, &excludes)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))
}

#[tauri::command]
pub fn fuzzy_find_workspace_files(
    roots: Vec<String>,
    query: String,
    limit: usize,
    excludes: Vec<String>,
) -> Result<Vec<FuzzyFileMatch>, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    fuzzy_find_files_in_roots(&paths, &query, limit, &excludes)
        .map_err(|e| IpcError::simple("workspace_error", e.to_string()))
}

#[tauri::command]
pub async fn search_workspace_text(
    state: State<'_, AppState>,
    roots: Vec<String>,
    options: ProjectSearchOptions,
) -> Result<ProjectSearchResult, IpcError> {
    let cancel_token = state.replace_search_cancel_token();
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        search_in_roots(&paths, &options, &cancel_token)
            .map_err(|e| IpcError::simple("search_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("search_join_error", e.to_string()))?
}

#[tauri::command]
pub async fn preview_project_replace(
    roots: Vec<String>,
    options: ProjectSearchOptions,
    replace_with: String,
) -> Result<ProjectReplacePreview, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        preview_replace_in_roots(&paths, &options, &replace_with)
            .map_err(|e| IpcError::simple("replace_preview_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("replace_join_error", e.to_string()))?
}

#[tauri::command]
pub async fn apply_project_replace(
    state: State<'_, AppState>,
    roots: Vec<String>,
    options: ProjectSearchOptions,
    replace_with: String,
    selected_paths: Option<Vec<String>>,
) -> Result<ReplaceApplyReport, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    let history_dir = state.app_data_dir.join("replace-history");
    tauri::async_runtime::spawn_blocking(move || {
        apply_replace_in_roots(
            &paths,
            &options,
            &replace_with,
            selected_paths.as_deref(),
            &history_dir,
        )
        .map_err(|e| IpcError::simple("replace_apply_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("replace_join_error", e.to_string()))?
}

#[tauri::command]
pub fn list_project_replace_history(
    state: State<'_, AppState>,
) -> Result<Vec<ReplaceBatchSummary>, IpcError> {
    let history_dir = state.app_data_dir.join("replace-history");
    list_replace_history(&history_dir)
        .map_err(|e| IpcError::simple("replace_history_error", e.to_string()))
}

#[tauri::command]
pub fn restore_project_replace(
    state: State<'_, AppState>,
    batch_id: String,
) -> Result<ReplaceRestoreReport, IpcError> {
    let history_dir = state.app_data_dir.join("replace-history");
    restore_replace_batch(&batch_id, &history_dir)
        .map_err(|e| IpcError::simple("replace_restore_error", e.to_string()))
}

#[tauri::command]
pub fn compute_document_diff(base_text: String, current_text: String) -> Vec<DiffHunk> {
    compute_line_diff(&base_text, &current_text)
}

#[tauri::command]
pub fn revert_document_hunk(current_text: String, hunk: DiffHunk) -> String {
    revert_single_hunk(&current_text, &hunk)
}

#[tauri::command]
pub fn get_git_file_statuses_cmd(path: String) -> HashMap<String, String> {
    get_git_file_statuses(Path::new(&path))
}

#[tauri::command]
pub fn get_git_file_revision_cmd(path: String, target: GitDiffTarget) -> Result<String, IpcError> {
    get_git_file_revision(Path::new(&path), target)
        .map_err(|msg| IpcError::simple("git_diff_error", msg))
}

#[tauri::command]
pub fn extract_document_symbols(
    text: String,
    language_id: String,
    path: String,
) -> Vec<DocumentSymbol> {
    let rel = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    extract_symbols_from_text(&text, &language_id, &path, &rel)
}

#[tauri::command]
pub async fn index_project_symbols(
    roots: Vec<String>,
    query: String,
    limit: usize,
    excludes: Vec<String>,
) -> Result<Vec<DocumentSymbol>, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        index_workspace_symbols(&paths, &query, limit, &excludes)
            .map_err(|e| IpcError::simple("symbol_index_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("symbol_join_error", e.to_string()))?
}

#[tauri::command]
pub async fn find_symbol_definitions(
    roots: Vec<String>,
    symbol_name: String,
    current_file: Option<String>,
    excludes: Vec<String>,
) -> Result<Vec<DocumentSymbol>, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        find_definitions_in_roots(&paths, &symbol_name, current_file.as_deref(), &excludes)
            .map_err(|e| IpcError::simple("symbol_def_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("symbol_join_error", e.to_string()))?
}

#[tauri::command]
pub async fn find_symbol_references(
    roots: Vec<String>,
    symbol_name: String,
    excludes: Vec<String>,
    limit: usize,
) -> Result<Vec<ReferenceMatch>, IpcError> {
    let paths: Vec<PathBuf> = roots.into_iter().map(PathBuf::from).collect();
    tauri::async_runtime::spawn_blocking(move || {
        find_references_in_roots(&paths, &symbol_name, &excludes, limit)
            .map_err(|e| IpcError::simple("symbol_ref_error", e.to_string()))
    })
    .await
    .map_err(|e| IpcError::simple("symbol_join_error", e.to_string()))?
}

#[tauri::command]
pub fn get_language_capabilities() -> Vec<LanguageCapability> {
    language_capability_matrix()
}

#[tauri::command]
pub fn get_update_state(state: State<'_, AppState>) -> UpdateStateSnapshot {
    state
        .update_state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    silent: bool,
) -> Result<UpdateStateSnapshot, IpcError> {
    updater::check_for_updates(app, silent)
        .await
        .map_err(|msg| IpcError::simple("update_check_failed", msg))
}

#[tauri::command]
pub async fn download_and_prepare_update(app: AppHandle) -> Result<UpdateStateSnapshot, IpcError> {
    updater::download_and_prepare_update(app)
        .await
        .map_err(|msg| IpcError::simple("update_download_failed", msg))
}

#[tauri::command]
pub fn request_update_relaunch(app: AppHandle) -> Result<(), IpcError> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("frostnote:prepare-update-relaunch", ());
        Ok(())
    } else {
        updater::apply_prepared_update_and_relaunch(&app)
            .map_err(|msg| IpcError::simple("update_apply_failed", msg))
    }
}

#[tauri::command]
pub fn apply_prepared_update_and_relaunch(app: AppHandle) -> Result<(), IpcError> {
    updater::apply_prepared_update_and_relaunch(&app)
        .map_err(|msg| IpcError::simple("update_apply_failed", msg))
}

#[tauri::command]
pub fn save_pasted_image(
    document_path: String,
    bytes: Vec<u8>,
    filename_prefix: Option<String>,
) -> Result<SavedImageAsset, IpcError> {
    save_pasted_image_asset(
        Path::new(&document_path),
        &bytes,
        filename_prefix.as_deref(),
    )
    .map_err(Into::into)
}

#[tauri::command]
pub fn read_markdown_relative_image(
    document_path: String,
    relative_src: String,
) -> Result<LoadedImageAsset, IpcError> {
    read_document_relative_image(Path::new(&document_path), &relative_src).map_err(Into::into)
}

#[tauri::command]
pub fn open_releases_page(url: Option<String>) -> Result<(), IpcError> {
    let target = url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(frostnote_core::DEFAULT_RELEASES_URL);
    open_https_url_in_browser(target).map_err(|msg| IpcError::simple("open_url_failed", msg))
}
