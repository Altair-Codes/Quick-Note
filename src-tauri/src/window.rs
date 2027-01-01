use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

static NEXT_WINDOW_SEQ: AtomicU32 = AtomicU32::new(2);

#[cfg(target_os = "macos")]
const MAC_TRAFFIC_LIGHT_POS: (f64, f64) = (16.0, 24.0);

pub fn configure_main_window<R: Runtime>(window: &WebviewWindow<R>) {
    #[cfg(target_os = "windows")]
    {
        let _ = window.set_decorations(false);
        if !window.is_maximized().unwrap_or(false) {
            let _ = window.maximize();
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        // macOS 由 tauri.conf.json 的 maximized: true 在建窗阶段单次触发最大化，避免重复 zoom 还原
        let _ = window;
    }
}

/// 新建独立编辑窗口（P2 多窗口支持，双端一致外观，默认最大化铺满桌面，关闭时不退出主进程）。
pub fn open_new_editor_window<R: Runtime>(app: &AppHandle<R>) -> Result<String, String> {
    let seq = NEXT_WINDOW_SEQ.fetch_add(1, Ordering::Relaxed);
    let label = format!("main-{seq}");
    let url = format!("index.html?window={label}");

    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title("QuickNote")
        .inner_size(1120.0, 760.0)
        .min_inner_size(560.0, 400.0)
        .center()
        .maximized(true)
        .resizable(true);

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(
                MAC_TRAFFIC_LIGHT_POS.0,
                MAC_TRAFFIC_LIGHT_POS.1,
            ))
            .accept_first_mouse(true);
    }

    #[cfg(target_os = "windows")]
    {
        builder = builder.decorations(false);
    }

    let win = builder
        .build()
        .map_err(|e| format!("无法创建新编辑窗口：{e}"))?;
    let _ = win.set_focus();
    Ok(label)
}

/// 打开或聚焦独立原生设置窗口（无暗幕遮罩，macOS 原生交通灯 + 透明标题栏，Windows 无边框细标题栏）。
pub fn open_or_focus_settings_window<R: Runtime>(
    app: &AppHandle<R>,
    initial_tab: Option<&str>,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("settings") {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        if let Some(tab) = initial_tab {
            let _ = existing.emit("frostnote:settings-tab", tab);
        }
        return Ok(());
    }

    let url = match initial_tab {
        Some(tab) if matches!(tab, "general" | "save" | "appearance" | "keymap") => {
            format!("settings.html?tab={tab}")
        }
        _ => "settings.html".to_string(),
    };

    let mut builder = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App(url.into()))
        .title("快捷笔记设置")
        .inner_size(880.0, 620.0)
        .min_inner_size(720.0, 480.0)
        .center()
        .resizable(true);

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(
                MAC_TRAFFIC_LIGHT_POS.0,
                MAC_TRAFFIC_LIGHT_POS.1,
            ));
    }

    #[cfg(target_os = "windows")]
    {
        builder = builder.decorations(false);
    }

    let win = builder
        .build()
        .map_err(|e| format!("无法创建设置窗口：{e}"))?;
    let _ = win.set_focus();
    Ok(())
}
