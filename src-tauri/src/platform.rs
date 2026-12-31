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

pub const QUICK_EXTENSIONS_BUNDLE_ID: &str = "com.altair.quickextensions";
pub const QUICK_EXTENSIONS_RELEASES_URL: &str =
    "https://github.com/Altair-Codes/Quick-Extensions/releases";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExtCompanionStatus {
    pub installed: bool,
    pub app_path: Option<String>,
    pub version: Option<String>,
    pub bundle_id: String,
    pub config_path: Option<String>,
    pub favorite_count: usize,
    pub releases_url: String,
}

#[cfg(target_os = "macos")]
fn read_plist_value(plist: &Path, key: &str) -> Option<String> {
    let out = std::process::Command::new("/usr/bin/plutil")
        .args(["-extract", key, "raw"])
        .arg(plist)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let val = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

#[cfg(target_os = "macos")]
fn verify_quick_ext_bundle(candidate: &Path) -> Option<(PathBuf, Option<String>)> {
    let plist = candidate.join("Contents").join("Info.plist");
    if !plist.is_file() {
        return None;
    }
    let bid = read_plist_value(&plist, "CFBundleIdentifier")?;
    if bid != QUICK_EXTENSIONS_BUNDLE_ID {
        return None;
    }
    let version = read_plist_value(&plist, "CFBundleShortVersionString");
    Some((candidate.to_path_buf(), version))
}

#[cfg(target_os = "macos")]
fn locate_quick_extensions_app() -> Option<(PathBuf, Option<String>)> {
    let home = resolve_home_dir();
    let standard = [
        PathBuf::from("/Applications/QuickExtensions.app"),
        home.join("Applications").join("QuickExtensions.app"),
    ];
    for cand in standard {
        if let Some(found) = verify_quick_ext_bundle(&cand) {
            return Some(found);
        }
    }

    // 回退 Spotlight 按 Bundle ID 查找（排除废纸篓中的副本）
    if let Ok(out) = std::process::Command::new("/usr/bin/mdfind")
        .arg(format!(
            "kMDItemCFBundleIdentifier == '{QUICK_EXTENSIONS_BUNDLE_ID}'"
        ))
        .output()
    {
        if out.status.success() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                let p = line.trim();
                if p.is_empty() || p.contains("/.Trash/") {
                    continue;
                }
                if let Some(found) = verify_quick_ext_bundle(Path::new(p)) {
                    return Some(found);
                }
            }
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn locate_quick_extensions_config_file() -> Option<PathBuf> {
    let home = resolve_home_dir();
    let candidates = [
        home.join("Library")
            .join("Application Support")
            .join("QuickExtensions")
            .join("settings.json"),
        home.join("Library")
            .join("Application Support")
            .join("FrostClick")
            .join("settings.json"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

pub fn detect_quick_extensions_companion() -> QuickExtCompanionStatus {
    #[cfg(target_os = "macos")]
    {
        let located = locate_quick_extensions_app();
        let config_path = locate_quick_extensions_config_file();
        let home = resolve_home_dir();

        // 仅在检测到 QuickExtensions.app 实际存在时读取只读常用目录数量，未安装时不强绑定
        let favorite_count = if located.is_some() {
            config_path
                .as_ref()
                .and_then(|p| std::fs::read_to_string(p).ok())
                .and_then(|raw| frostnote_core::parse_quick_ext_favorites_json(&raw, &home).ok())
                .map(|preview| preview.items.len())
                .unwrap_or(0)
        } else {
            0
        };

        if let Some((app_path, version)) = located {
            QuickExtCompanionStatus {
                installed: true,
                app_path: Some(app_path.to_string_lossy().into_owned()),
                version,
                bundle_id: QUICK_EXTENSIONS_BUNDLE_ID.to_string(),
                config_path: config_path.map(|p| p.to_string_lossy().into_owned()),
                favorite_count,
                releases_url: QUICK_EXTENSIONS_RELEASES_URL.to_string(),
            }
        } else {
            QuickExtCompanionStatus {
                installed: false,
                app_path: None,
                version: None,
                bundle_id: QUICK_EXTENSIONS_BUNDLE_ID.to_string(),
                config_path: None,
                favorite_count: 0,
                releases_url: QUICK_EXTENSIONS_RELEASES_URL.to_string(),
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        QuickExtCompanionStatus {
            installed: false,
            app_path: None,
            version: None,
            bundle_id: QUICK_EXTENSIONS_BUNDLE_ID.to_string(),
            config_path: None,
            favorite_count: 0,
            releases_url: QUICK_EXTENSIONS_RELEASES_URL.to_string(),
        }
    }
}

pub fn launch_quick_extensions_app() -> Result<(), String> {
    let status = detect_quick_extensions_companion();
    let Some(app_path) = status.app_path.filter(|_| status.installed) else {
        return Err("未检测到已安装的「快捷扩展 (QuickExtensions)」".to_string());
    };

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg("-a")
            .arg(&app_path)
            .status()
            .map_err(|e| format!("无法启动快捷扩展：{e}"))
            .and_then(|s| {
                if s.success() {
                    Ok(())
                } else {
                    Err("快捷扩展启动返回异常退出状态".to_string())
                }
            })
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app_path;
        Err("快捷扩展当前仅支持 macOS".to_string())
    }
}
