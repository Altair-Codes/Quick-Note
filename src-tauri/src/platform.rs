use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEnvironmentInfo {
    pub app_name: String,
    pub display_name_zh: String,
    pub version: String,
    pub platform: String,
    pub file_manager_name: String,
    pub documents_dir: String,
    pub system_default_save_dir: String,
    pub app_data_dir: String,
}

pub fn current_platform() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        "linux"
    }
}

pub fn current_arch() -> &'static str {
    std::env::consts::ARCH
}

pub fn file_manager_label() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "Finder"
    }
    #[cfg(target_os = "windows")]
    {
        "资源管理器"
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        "文件管理器"
    }
}

pub fn resolve_documents_dir() -> PathBuf {
    dirs::document_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join("Documents")))
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn resolve_home_dir() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

pub fn reveal_path_in_os_file_manager(target: &Path) -> Result<(), String> {
    let target_str = target.to_string_lossy().into_owned();
    if !target.exists() {
        return Err(format!("路径不存在：{target_str}"));
    }

    #[cfg(target_os = "macos")]
    {
        let status = if target.is_dir() {
            std::process::Command::new("open").arg(target).status()
        } else {
            std::process::Command::new("open")
                .arg("-R")
                .arg(target)
                .status()
        };
        status
            .map_err(|e| format!("无法唤起 Finder：{e}"))
            .and_then(|s| {
                if s.success() {
                    Ok(())
                } else {
                    Err("Finder 返回异常退出状态".into())
                }
            })
    }

    #[cfg(target_os = "windows")]
    {
        let status = if target.is_dir() {
            std::process::Command::new("explorer").arg(target).status()
        } else {
            std::process::Command::new("explorer")
                .arg(format!("/select,{target_str}"))
                .status()
        };
        status
            .map_err(|e| format!("无法唤起资源管理器：{e}"))
            .map(|_| ())
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let open_target = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        std::process::Command::new("xdg-open")
            .arg(open_target)
            .status()
            .map_err(|e| format!("无法打开文件管理器：{e}"))
            .map(|_| ())
    }
}

pub fn open_path_in_system_app(target: &Path) -> Result<(), String> {
    let target_str = target.to_string_lossy().into_owned();
    if !target.exists() {
        return Err(format!("文件不存在：{target_str}"));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(target)
            .status()
            .map_err(|e| format!("无法通过系统应用打开：{e}"))
            .and_then(|s| {
                if s.success() {
                    Ok(())
                } else {
                    Err("系统默认应用打开失败".into())
                }
            })
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &target_str])
            .status()
            .map_err(|e| format!("无法通过系统应用打开：{e}"))
            .map(|_| ())
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::process::Command::new("xdg-open")
            .arg(target)
            .status()
            .map_err(|e| format!("无法通过系统应用打开：{e}"))
            .map(|_| ())
    }
}

pub fn open_https_url_in_browser(url: &str) -> Result<(), String> {
    if !frostnote_core::is_allowed_https_url(url) {
        return Err("链接未通过 HTTPS 白名单校验，已拒绝打开".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(url)
            .status()
            .map_err(|e| format!("无法打开默认浏览器：{e}"))
            .and_then(|s| {
                if s.success() {
                    Ok(())
                } else {
                    Err("默认浏览器返回异常状态".to_string())
                }
            })
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .status()
            .map_err(|e| format!("无法打开默认浏览器：{e}"))
            .map(|_| ())
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .status()
            .map_err(|e| format!("无法打开默认浏览器：{e}"))
            .map(|_| ())
    }
}
