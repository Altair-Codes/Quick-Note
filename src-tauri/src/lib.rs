mod commands;
mod menu;
mod platform;
mod state;
mod updater;
mod window;

use std::path::PathBuf;
use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};

use crate::menu::{build_app_menu, handle_menu_event};
use crate::state::AppState;
use crate::window::configure_main_window;

fn collect_cli_open_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut out = Vec::new();
    for raw in args.into_iter().skip(1) {
        let s = raw.as_ref().trim();
        if s.is_empty() || s.starts_with('-') {
            continue;
        }
        let p = PathBuf::from(s);
        if p.exists() {
            let canonical = std::fs::canonicalize(&p).unwrap_or(p);
            out.push(canonical.to_string_lossy().into_owned());
        }
    }
    out
}

fn dispatch_external_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(state) = app.try_state::<AppState>() {
        state.enqueue_open_paths(paths.clone());
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.show();
        let _ = main_win.unminimize();
        let _ = main_win.set_focus();
        let _ = main_win.emit("frostnote:open-paths", paths);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let paths = collect_cli_open_paths(argv);
            if paths.is_empty() {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.show();
                    let _ = main_win.unminimize();
                    let _ = main_win.set_focus();
                }
            } else {
                dispatch_external_paths(app, paths);
            }
        }))
        .setup(|app| {
            let (app_data_dir, is_temp_fallback) = match app.path().app_data_dir() {
                Ok(dir) => (dir, false),
                Err(_) => (std::env::temp_dir().join("quicknote"), true),
            };
            let state = AppState::initialize(app_data_dir, is_temp_fallback);

            let cli_paths = collect_cli_open_paths(std::env::args());
            if !cli_paths.is_empty() {
                state.enqueue_open_paths(cli_paths);
            }

            app.manage(state);

            if let Ok(app_menu) = build_app_menu(app.handle()) {
                let _ = app.set_menu(app_menu);
            }

            if let Some(main_win) = app.get_webview_window("main") {
                configure_main_window(&main_win);
            }

            Ok(())
        })
        .on_menu_event(|app, event| {
            handle_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let allow = window
                        .app_handle()
                        .try_state::<AppState>()
                        .map(|s| s.allow_exit.load(Ordering::SeqCst))
                        .unwrap_or(true);
                    if !allow {
                        api.prevent_close();
                        let _ = window.emit("frostnote:request-close", ());
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_migration_status,
            commands::resolve_legacy_migration,
            commands::load_settings,
            commands::save_settings,
            commands::preview_next_path,
            commands::suggest_save_candidate,
            commands::open_settings_window,
            commands::inspect_file,
            commands::open_file,
            commands::open_with_system_app,
            commands::read_large_file_chunk_cmd,
            commands::search_large_file_cmd,
            commands::save_document,
            commands::save_document_as,
            commands::save_to_target,
            commands::save_pasted_image,
            commands::read_markdown_relative_image,
            commands::check_document_external_change,
            commands::save_draft,
            commands::load_draft,
            commands::remove_draft,
            commands::list_drafts,
            commands::load_session,
            commands::save_session,
            commands::consume_pending_open_paths,
            commands::confirm_app_exit,
            commands::list_directory,
            commands::create_tree_file,
            commands::create_tree_folder,
            commands::rename_tree_entry,
            commands::delete_tree_entry,
            commands::fuzzy_find_project_files,
            commands::search_project_text,
            commands::get_git_branch,
            commands::reveal_in_file_manager,
            commands::check_directory_accessible,
            commands::check_path_kind,
            commands::preview_quick_ext_import,
            commands::detect_quick_extensions,
            commands::preview_installed_quick_ext_favorites,
            commands::launch_quick_extensions,
            commands::open_new_window,
            commands::list_directory_with_excludes,
            commands::fuzzy_find_workspace_files,
            commands::search_workspace_text,
            commands::preview_project_replace,
            commands::apply_project_replace,
            commands::list_project_replace_history,
            commands::restore_project_replace,
            commands::compute_document_diff,
            commands::revert_document_hunk,
            commands::get_git_file_statuses_cmd,
            commands::get_git_file_revision_cmd,
            commands::extract_document_symbols,
            commands::index_project_symbols,
            commands::find_symbol_definitions,
            commands::find_symbol_references,
            commands::get_language_capabilities,
            commands::get_update_state,
            commands::check_for_updates,
            commands::download_and_prepare_update,
            commands::request_update_relaunch,
            commands::apply_prepared_update_and_relaunch,
            commands::open_releases_page,
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("构建 QuickNote 应用实例失败");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = event {
            let mut paths = Vec::new();
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    let canonical = std::fs::canonicalize(&path).unwrap_or(path);
                    paths.push(canonical.to_string_lossy().into_owned());
                }
            }
            dispatch_external_paths(app_handle, paths);
            return;
        }

        if let RunEvent::ExitRequested { api, .. } = event {
            let allow = app_handle
                .try_state::<AppState>()
                .map(|s| s.allow_exit.load(Ordering::SeqCst))
                .unwrap_or(true);
            if !allow {
                api.prevent_exit();
                if let Some(main_win) = app_handle.get_webview_window("main") {
                    let _ = main_win.emit("frostnote:request-close", ());
                }
            }
        }
    });
}
