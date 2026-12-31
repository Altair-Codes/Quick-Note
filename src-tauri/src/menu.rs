use serde::Serialize;
use tauri::menu::Menu;
#[cfg(target_os = "macos")]
use tauri::menu::{MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewWindow};

use crate::window::{open_new_editor_window, open_or_focus_settings_window};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuCommandPayload {
    pub command_id: String,
}

fn target_editor_window<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    for (label, win) in app.webview_windows() {
        if label != "settings" && win.is_focused().unwrap_or(false) {
            return Some(win);
        }
    }
    app.get_webview_window("main")
}

/// 构建 macOS 原生菜单栏；Windows 保持无传统菜单栏极简顶栏（命令由命令面板与快捷键统一驱动）。
#[cfg(target_os = "macos")]
pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let app_submenu = Submenu::with_items(
        app,
        "QuickNote",
        true,
        &[
            &PredefinedMenuItem::about(app, Some("关于快捷笔记 (QuickNote)"), None)?,
            &MenuItem::with_id(app, "app.checkForUpdates", "检查更新…", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "app.settings", "设置…", true, Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some("服务"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some("隐藏 QuickNote"))?,
            &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
            &PredefinedMenuItem::show_all(app, Some("全部显示"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "app.quit", "退出 QuickNote", true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;

    let file_submenu = Submenu::with_items(
        app,
        "文件",
        true,
        &[
            &MenuItem::with_id(app, "file.new", "新建文档", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(
                app,
                "window.new",
                "新建窗口",
                true,
                Some("CmdOrCtrl+Shift+N"),
            )?,
            &MenuItem::with_id(app, "file.open", "打开文件…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(
                app,
                "file.openFolder",
                "打开文件夹…",
                true,
                Some("CmdOrCtrl+Shift+O"),
            )?,
            &MenuItem::with_id(
                app,
                "workspace.addFolder",
                "向工作区添加文件夹…",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "file.save", "保存", true, Some("CmdOrCtrl+S"))?,
            &MenuItem::with_id(
                app,
                "file.saveAs",
                "另存为…",
                true,
                Some("CmdOrCtrl+Shift+S"),
            )?,
            &MenuItem::with_id(app, "file.saveCopy", "保存副本…", true, None::<&str>)?,
            &MenuItem::with_id(
                app,
                "file.saveAll",
                "全部保存",
                true,
                Some("CmdOrCtrl+Alt+S"),
            )?,
            &MenuItem::with_id(app, "file.revert", "恢复为磁盘版本", true, None::<&str>)?,
            &MenuItem::with_id(app, "file.print", "打印…", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "file.reopenClosed",
                "恢复关闭的标签",
                true,
                Some("CmdOrCtrl+Shift+T"),
            )?,
            &MenuItem::with_id(app, "file.closeTab", "关闭标签", true, Some("CmdOrCtrl+W"))?,
        ],
    )?;

    let edit_submenu = Submenu::with_items(
        app,
        "编辑",
        true,
        &[
            &PredefinedMenuItem::undo(app, Some("撤销"))?,
            &PredefinedMenuItem::redo(app, Some("重做"))?,
            &MenuItem::with_id(
                app,
                "edit.softUndo",
                "软撤销（含光标选区）",
                true,
                Some("CmdOrCtrl+U"),
            )?,
            &MenuItem::with_id(
                app,
                "edit.softRedo",
                "软重做（含光标选区）",
                true,
                Some("CmdOrCtrl+Shift+U"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("剪切"))?,
            &PredefinedMenuItem::copy(app, Some("复制"))?,
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
            &MenuItem::with_id(
                app,
                "edit.pasteHistory",
                "从历史剪贴板粘贴…",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::select_all(app, Some("全选"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "edit.duplicateLine",
                "复制当前行",
                true,
                Some("CmdOrCtrl+Shift+D"),
            )?,
            &MenuItem::with_id(app, "edit.joinLines", "合并行", true, Some("CmdOrCtrl+J"))?,
            &MenuItem::with_id(
                app,
                "edit.toggleComment",
                "切换注释",
                true,
                Some("CmdOrCtrl+/"),
            )?,
            &MenuItem::with_id(app, "edit.sortLines", "行排序", true, None::<&str>)?,
            &MenuItem::with_id(app, "edit.dedupeLines", "行去重", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "macro.toggleRecord",
                "开始/停止录制宏",
                true,
                Some("Ctrl+Q"),
            )?,
            &MenuItem::with_id(app, "macro.playback", "回放宏", true, Some("Ctrl+Shift+Q"))?,
            &MenuItem::with_id(
                app,
                "edit.toggleSpellCheck",
                "切换拼写检查",
                true,
                None::<&str>,
            )?,
        ],
    )?;

    let find_submenu = Submenu::with_items(
        app,
        "查找与跳转",
        true,
        &[
            &MenuItem::with_id(app, "find.open", "查找…", true, Some("CmdOrCtrl+F"))?,
            &MenuItem::with_id(
                app,
                "find.incremental",
                "增量查找…",
                true,
                Some("CmdOrCtrl+I"),
            )?,
            &MenuItem::with_id(app, "find.replace", "替换…", true, Some("CmdOrCtrl+Alt+F"))?,
            &MenuItem::with_id(
                app,
                "find.inProject",
                "在项目中查找与替换…",
                true,
                Some("CmdOrCtrl+Shift+F"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "nav.quickOpen",
                "快速打开文件…",
                true,
                Some("CmdOrCtrl+P"),
            )?,
            &MenuItem::with_id(
                app,
                "nav.gotoSymbol",
                "跳转到文件符号…",
                true,
                Some("CmdOrCtrl+R"),
            )?,
            &MenuItem::with_id(
                app,
                "nav.gotoProjectSymbol",
                "跳转到项目符号…",
                true,
                Some("CmdOrCtrl+Shift+R"),
            )?,
            &MenuItem::with_id(
                app,
                "nav.gotoDefinition",
                "跳转到定义 / 侧览",
                true,
                Some("F12"),
            )?,
            &MenuItem::with_id(
                app,
                "nav.findReferences",
                "查找项目引用",
                true,
                Some("Shift+F12"),
            )?,
            &MenuItem::with_id(app, "nav.gotoLine", "跳转到行…", true, Some("Ctrl+G"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "nav.toggleBookmark",
                "切换行书签",
                true,
                Some("CmdOrCtrl+F2"),
            )?,
            &MenuItem::with_id(app, "nav.nextBookmark", "下一个书签", true, Some("F2"))?,
            &MenuItem::with_id(
                app,
                "nav.prevBookmark",
                "上一个书签",
                true,
                Some("Shift+F2"),
            )?,
            &MenuItem::with_id(app, "nav.jumpBack", "后退导航", true, Some("Ctrl+-"))?,
            &MenuItem::with_id(
                app,
                "nav.jumpForward",
                "前进导航",
                true,
                Some("Ctrl+Shift+-"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "app.commandPalette",
                "命令面板…",
                true,
                Some("CmdOrCtrl+Shift+P"),
            )?,
        ],
    )?;

    let view_submenu = Submenu::with_items(
        app,
        "视图",
        true,
        &[
            &MenuItem::with_id(
                app,
                "view.toggleSidebar",
                "显示或隐藏侧栏",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(app, "view.layoutSingle", "单栏布局", true, None::<&str>)?,
            &MenuItem::with_id(
                app,
                "view.toggleSplit",
                "左右双栏布局",
                true,
                Some("CmdOrCtrl+\\"),
            )?,
            &MenuItem::with_id(app, "view.layoutRows", "上下双栏布局", true, None::<&str>)?,
            &MenuItem::with_id(app, "view.layoutGrid", "2×2 网格分栏", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "view.toggleTheme",
                "切换白日 / 夜晚模式",
                true,
                Some("CmdOrCtrl+Alt+T"),
            )?,
            &MenuItem::with_id(
                app,
                "view.toggleMarkdownPreview",
                "切换 Markdown 预览",
                true,
                Some("CmdOrCtrl+Shift+V"),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "diff.toggleInline",
                "查看当前行差异块",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(
                app,
                "diff.compareGitHead",
                "对比 Git HEAD",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(
                app,
                "diff.compareGitIndex",
                "对比 Git 暂存区",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "view.toggleWordWrap",
                "切换自动换行",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(
                app,
                "view.toggleLineNumbers",
                "切换行号显示",
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(app, "view.toggleMinimap", "切换缩略图", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "view.zoomIn", "增大字号", true, Some("CmdOrCtrl+="))?,
            &MenuItem::with_id(app, "view.zoomOut", "减小字号", true, Some("CmdOrCtrl+-"))?,
            &MenuItem::with_id(app, "view.zoomReset", "重置字号", true, Some("CmdOrCtrl+0"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, Some("切换全屏"))?,
        ],
    )?;

    let window_submenu = Submenu::with_items(
        app,
        "窗口",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("最小化"))?,
            &PredefinedMenuItem::maximize(app, Some("缩放"))?,
            &PredefinedMenuItem::close_window(app, Some("关闭窗口"))?,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            &app_submenu,
            &file_submenu,
            &edit_submenu,
            &find_submenu,
            &view_submenu,
            &window_submenu,
        ],
    )
}

#[cfg(not(target_os = "macos"))]
pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    Menu::new(app)
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, menu_id: &str) {
    match menu_id {
        "app.settings" => {
            let _ = open_or_focus_settings_window(app, None);
        }
        "app.checkForUpdates" => {
            let _ = open_or_focus_settings_window(app, Some("general"));
            if let Some(win) = target_editor_window(app) {
                let _ = win.emit(
                    "frostnote:command",
                    MenuCommandPayload {
                        command_id: "app.checkForUpdates".to_string(),
                    },
                );
            }
        }
        "window.new" => {
            let _ = open_new_editor_window(app);
        }
        "app.quit" => {
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.emit("frostnote:request-close", ());
            } else {
                app.exit(0);
            }
        }
        other => {
            if let Some(win) = target_editor_window(app) {
                let _ = win.show();
                let _ = win.set_focus();
                let _ = win.emit(
                    "frostnote:command",
                    MenuCommandPayload {
                        command_id: other.to_string(),
                    },
                );
            }
        }
    }
}
