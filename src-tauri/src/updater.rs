use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use frostnote_core::{
    is_allowed_https_url, is_newer_version, select_platform_asset, validate_manifest_basics,
    verify_sha256_hex_eq, UpdateAsset, UpdateManifest, DEFAULT_RELEASES_URL,
    DEFAULT_UPDATE_MANIFEST_URL,
};
use futures_util::StreamExt;
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

use crate::platform::{current_arch, current_platform};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    Idle,
    Checking,
    UpToDate,
    Available,
    Downloading,
    Verifying,
    ReadyToInstall,
    Installing,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStateSnapshot {
    pub phase: UpdatePhase,
    pub current_version: String,
    pub current_platform: String,
    pub current_arch: String,
    pub manifest_url: String,
    pub releases_url: String,
    pub last_checked_at_ms: Option<i64>,
    pub available_version: Option<String>,
    pub available_tag: Option<String>,
    pub published_at: Option<String>,
    pub release_notes: Option<String>,
    pub release_url: Option<String>,
    pub asset_size_bytes: Option<u64>,
    pub download_progress: f64,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub error_message: Option<String>,
}

impl UpdateStateSnapshot {
    pub fn initial() -> Self {
        Self {
            phase: UpdatePhase::Idle,
            current_version: env!("CARGO_PKG_VERSION").to_string(),
            current_platform: current_platform().to_string(),
            current_arch: current_arch().to_string(),
            manifest_url: DEFAULT_UPDATE_MANIFEST_URL.to_string(),
            releases_url: DEFAULT_RELEASES_URL.to_string(),
            last_checked_at_ms: None,
            available_version: None,
            available_tag: None,
            published_at: None,
            release_notes: None,
            release_url: None,
            asset_size_bytes: None,
            download_progress: 0.0,
            downloaded_bytes: 0,
            total_bytes: 0,
            error_message: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct CachedAvailableUpdate {
    pub manifest: UpdateManifest,
    pub asset: UpdateAsset,
}

#[derive(Debug, Clone)]
pub enum PreparedInstallPlan {
    #[cfg(target_os = "macos")]
    MacOsBundle {
        staged_app: PathBuf,
        target_app: PathBuf,
        staging_dir: PathBuf,
    },
    #[cfg(target_os = "windows")]
    WindowsInstaller { installer_path: PathBuf },
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    Unsupported,
}

struct BusyGuard<'a>(&'a AppState);

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.update_busy.store(false, Ordering::SeqCst);
    }
}

fn acquire_busy(state: &AppState) -> Result<BusyGuard<'_>, String> {
    if state
        .update_busy
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("已有更新任务正在执行，请稍候".to_string());
    }
    Ok(BusyGuard(state))
}

fn update_and_emit(
    app: &AppHandle,
    state: &AppState,
    mutate: impl FnOnce(&mut UpdateStateSnapshot),
) -> UpdateStateSnapshot {
    let snap = {
        let mut guard = state.update_state.lock().unwrap_or_else(|e| e.into_inner());
        mutate(&mut guard);
        guard.clone()
    };
    let _ = app.emit("frostnote:update-state", &snap);
    snap
}

fn build_http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    let policy = Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            return attempt.error("更新请求重定向次数过多");
        }
        if !is_allowed_https_url(attempt.url().as_str()) {
            return attempt.error("更新重定向目标未通过 HTTPS GitHub 白名单校验");
        }
        attempt.follow()
    });

    reqwest::Client::builder()
        .redirect(policy)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(format!("QuickNote/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化网络客户端失败：{e}"))
}

fn format_sha256_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub async fn check_for_updates(
    app: AppHandle,
    silent: bool,
) -> Result<UpdateStateSnapshot, String> {
    let state = app.state::<AppState>();
    let _guard = match acquire_busy(&state) {
        Ok(g) => g,
        Err(_) => {
            return Ok(state
                .update_state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone());
        }
    };

    if !silent {
        update_and_emit(&app, &state, |s| {
            s.phase = UpdatePhase::Checking;
            s.error_message = None;
        });
    }

    let result = fetch_and_evaluate_manifest().await;
    let now_ms = chrono::Utc::now().timestamp_millis();

    match result {
        Ok(CheckOutcome::Available(manifest, asset)) => {
            *state
                .cached_available_update
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(CachedAvailableUpdate {
                manifest: (*manifest).clone(),
                asset: asset.clone(),
            });

            let snap = update_and_emit(&app, &state, |s| {
                s.phase = UpdatePhase::Available;
                s.last_checked_at_ms = Some(now_ms);
                s.available_version = Some(manifest.version.clone());
                s.available_tag = Some(manifest.tag.clone());
                s.published_at = Some(manifest.published_at.clone());
                s.release_notes = Some(manifest.release_notes.clone());
                s.release_url = Some(manifest.release_url.clone());
                s.asset_size_bytes = Some(asset.size_bytes);
                s.download_progress = 0.0;
                s.downloaded_bytes = 0;
                s.total_bytes = asset.size_bytes;
                s.error_message = None;
            });
            Ok(snap)
        }
        Ok(CheckOutcome::UpToDate) => {
            *state
                .cached_available_update
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = None;

            let snap = update_and_emit(&app, &state, |s| {
                s.phase = if silent {
                    UpdatePhase::Idle
                } else {
                    UpdatePhase::UpToDate
                };
                s.last_checked_at_ms = Some(now_ms);
                s.available_version = None;
                s.available_tag = None;
                s.published_at = None;
                s.release_notes = None;
                s.release_url = None;
                s.asset_size_bytes = None;
                s.error_message = None;
            });
            Ok(snap)
        }
        Err(err_msg) => {
            let snap = update_and_emit(&app, &state, |s| {
                if silent {
                    if s.phase == UpdatePhase::Checking {
                        s.phase = UpdatePhase::Idle;
                    }
                } else {
                    s.phase = UpdatePhase::Failed;
                    s.error_message = Some(err_msg.clone());
                }
            });
            if silent {
                Ok(snap)
            } else {
                Err(err_msg)
            }
        }
    }
}

enum CheckOutcome {
    Available(Box<UpdateManifest>, UpdateAsset),
    UpToDate,
}

async fn fetch_and_evaluate_manifest() -> Result<CheckOutcome, String> {
    let client = build_http_client(20)?;
    let resp = client
        .get(DEFAULT_UPDATE_MANIFEST_URL)
        .header("Accept", "application/json")
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|e| format!("无法连接更新服务（请检查网络后重试）：{e}"))?;

    let status = resp.status();
    if status.as_u16() == 404 {
        return Err(
            "最新 Release 尚未包含 update-manifest.json 更新清单，请稍后再试或前往 GitHub Releases 查看。"
                .to_string(),
        );
    }
    if !status.is_success() {
        return Err(format!("检查更新失败（HTTP {}）。", status.as_u16()));
    }

    let manifest: UpdateManifest = resp
        .json()
        .await
        .map_err(|e| format!("解析更新清单失败：{e}"))?;

    validate_manifest_basics(&manifest)?;

    let platform = current_platform();
    let arch = current_arch();
    let Some(asset) = select_platform_asset(&manifest, platform, arch).cloned() else {
        return Err(format!(
            "最新版本暂未提供当前平台（{platform}/{arch}）的安装包。"
        ));
    };

    let Some(download_url) = asset.download_url_for_platform(platform) else {
        return Err("更新清单缺少当前平台的包下载地址。".to_string());
    };
    if !is_allowed_https_url(download_url) {
        return Err("更新下载地址未通过 HTTPS / GitHub 白名单校验，已拦截。".to_string());
    }

    let current_ver = env!("CARGO_PKG_VERSION");
    if is_newer_version(&manifest.version, current_ver) {
        Ok(CheckOutcome::Available(Box::new(manifest), asset))
    } else {
        Ok(CheckOutcome::UpToDate)
    }
}

pub async fn download_and_prepare_update(app: AppHandle) -> Result<UpdateStateSnapshot, String> {
    let state = app.state::<AppState>();
    let _guard = acquire_busy(&state)?;

    // 若已经完成校验等待重启替换，直接通知前端走安全落盘与重启链路
    let already_ready = state
        .prepared_update
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some();
    if already_ready {
        let snap = update_and_emit(&app, &state, |s| {
            s.phase = UpdatePhase::ReadyToInstall;
            s.error_message = None;
        });
        return Ok(snap);
    }

    let cached = state
        .cached_available_update
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .ok_or_else(|| "暂无待下载的新版本，请先检查更新。".to_string())?;

    let platform = current_platform();
    let download_url = cached
        .asset
        .download_url_for_platform(platform)
        .ok_or_else(|| "当前平台缺少更新包下载地址。".to_string())?
        .to_string();

    if !is_allowed_https_url(&download_url) {
        let msg = "更新下载地址未通过 HTTPS / GitHub 白名单校验，已取消。".to_string();
        update_and_emit(&app, &state, |s| {
            s.phase = UpdatePhase::Failed;
            s.error_message = Some(msg.clone());
        });
        return Err(msg);
    }

    // 在真正开始下载前先检查安装目标前置条件，避免白白下载几十 MB
    #[cfg(target_os = "macos")]
    let target_app = match precheck_macos_target_app() {
        Ok(p) => p,
        Err(msg) => {
            update_and_emit(&app, &state, |s| {
                s.phase = UpdatePhase::Failed;
                s.error_message = Some(msg.clone());
            });
            return Err(msg);
        }
    };

    update_and_emit(&app, &state, |s| {
        s.phase = UpdatePhase::Downloading;
        s.download_progress = 0.0;
        s.downloaded_bytes = 0;
        s.total_bytes = cached.asset.size_bytes;
        s.error_message = None;
    });

    let tmp_id = uuid::Uuid::new_v4().to_string();
    let ext = if platform == "windows" { "exe" } else { "zip" };
    let download_path = std::env::temp_dir().join(format!("quicknote-update-{tmp_id}.{ext}"));

    let download_res = stream_download_and_hash(
        &app,
        &state,
        &download_url,
        &download_path,
        cached.asset.size_bytes,
    )
    .await;

    let actual_sha256 = match download_res {
        Ok(hex) => hex,
        Err(msg) => {
            let _ = fs::remove_file(&download_path);
            update_and_emit(&app, &state, |s| {
                s.phase = UpdatePhase::Failed;
                s.error_message = Some(msg.clone());
            });
            return Err(msg);
        }
    };

    update_and_emit(&app, &state, |s| {
        s.phase = UpdatePhase::Verifying;
        s.download_progress = 1.0;
        s.error_message = None;
    });

    if !verify_sha256_hex_eq(&actual_sha256, &cached.asset.sha256) {
        let _ = fs::remove_file(&download_path);
        let msg = "更新包 SHA-256 完整性校验失败，文件可能已损坏或被篡改。".to_string();
        update_and_emit(&app, &state, |s| {
            s.phase = UpdatePhase::Failed;
            s.error_message = Some(msg.clone());
        });
        return Err(msg);
    }

    let expected_version = cached.manifest.version.clone();
    #[cfg(target_os = "macos")]
    let prepare_res = tauri::async_runtime::spawn_blocking(move || {
        prepare_macos_bundle(&download_path, &target_app, &expected_version)
    })
    .await
    .map_err(|e| format!("更新包校验任务异常中断：{e}"))?;

    #[cfg(target_os = "windows")]
    let prepare_res: Result<PreparedInstallPlan, String> = {
        let _ = expected_version;
        Ok(PreparedInstallPlan::WindowsInstaller {
            installer_path: download_path,
        })
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let prepare_res: Result<PreparedInstallPlan, String> = {
        let _ = (expected_version, fs::remove_file(&download_path));
        Err("当前系统暂不支持应用内自动替换，请前往 GitHub Releases 手动下载。".to_string())
    };

    match prepare_res {
        Ok(plan) => {
            *state
                .prepared_update
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(plan);
            let snap = update_and_emit(&app, &state, |s| {
                s.phase = UpdatePhase::ReadyToInstall;
                s.download_progress = 1.0;
                s.error_message = None;
            });
            Ok(snap)
        }
        Err(msg) => {
            update_and_emit(&app, &state, |s| {
                s.phase = UpdatePhase::Failed;
                s.error_message = Some(msg.clone());
            });
            Err(msg)
        }
    }
}

async fn stream_download_and_hash(
    app: &AppHandle,
    state: &AppState,
    url: &str,
    dest_path: &Path,
    fallback_total: u64,
) -> Result<String, String> {
    let client = build_http_client(600)?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("下载更新包失败：{e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "下载更新包失败（HTTP {}）。",
            resp.status().as_u16()
        ));
    }

    let total = resp.content_length().unwrap_or(fallback_total);
    let mut file = tokio::fs::File::create(dest_path)
        .await
        .map_err(|e| format!("创建临时下载文件失败：{e}"))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("读取更新包数据流中断：{e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("写入临时更新包失败：{e}"))?;
        hasher.update(&chunk);
        downloaded = downloaded.saturating_add(chunk.len() as u64);

        if last_emit.elapsed() >= Duration::from_millis(120) {
            last_emit = Instant::now();
            let ratio = if total > 0 {
                (downloaded as f64 / total as f64).clamp(0.0, 0.99)
            } else {
                0.0
            };
            update_and_emit(app, state, |s| {
                s.phase = UpdatePhase::Downloading;
                s.downloaded_bytes = downloaded;
                s.total_bytes = total;
                s.download_progress = ratio;
            });
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("刷新临时更新包缓冲失败：{e}"))?;

    update_and_emit(app, state, |s| {
        s.downloaded_bytes = downloaded;
        s.total_bytes = total.max(downloaded);
        s.download_progress = 1.0;
    });

    let digest = hasher.finalize();
    Ok(format_sha256_hex(&digest))
}

pub fn apply_prepared_update_and_relaunch(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let plan = state
        .prepared_update
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| "没有已校验待安装的更新包。".to_string())?;

    update_and_emit(app, &state, |s| {
        s.phase = UpdatePhase::Installing;
        s.error_message = None;
    });

    match plan {
        #[cfg(target_os = "macos")]
        PreparedInstallPlan::MacOsBundle {
            staged_app,
            target_app,
            staging_dir,
        } => {
            if let Err(err) = launch_macos_swap_script(&staged_app, &target_app, &staging_dir) {
                update_and_emit(app, &state, |s| {
                    s.phase = UpdatePhase::Failed;
                    s.error_message = Some(err.clone());
                });
                return Err(err);
            }
            state.allow_exit.store(true, Ordering::SeqCst);
            app.exit(0);
            Ok(())
        }
        #[cfg(target_os = "windows")]
        PreparedInstallPlan::WindowsInstaller { installer_path } => {
            std::process::Command::new(&installer_path)
                .spawn()
                .map_err(|e| format!("无法启动 Windows 更新安装程序：{e}"))?;
            state.allow_exit.store(true, Ordering::SeqCst);
            app.exit(0);
            Ok(())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        PreparedInstallPlan::Unsupported => Err("当前平台暂不支持应用内自动替换。".to_string()),
    }
}

#[cfg(target_os = "macos")]
fn locate_running_app_bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let canonical = fs::canonicalize(&exe).unwrap_or(exe);
    for ancestor in canonical.ancestors() {
        let is_app = ancestor
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("app"));
        if is_app && ancestor.join("Contents").join("Info.plist").is_file() {
            return Some(ancestor.to_path_buf());
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn precheck_macos_target_app() -> Result<PathBuf, String> {
    let Some(app_bundle) = locate_running_app_bundle() else {
        return Err("当前为开发运行模式，非 .app 安装包，无法执行原地自更新。".to_string());
    };
    if app_bundle.starts_with("/Volumes/") {
        return Err(
            "当前正从只读 DMG 磁盘映像运行，请先将 QuickNote.app 拖入「应用程序」文件夹后再使用应用内更新。"
                .to_string(),
        );
    }
    Ok(app_bundle)
}

#[cfg(target_os = "macos")]
fn is_dir_writable_by_probe(dir: &Path) -> bool {
    let probe = dir.join(format!(".quicknote-write-probe-{}", uuid::Uuid::new_v4()));
    if fs::File::create(&probe).is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

#[cfg(target_os = "macos")]
fn extract_plist_string(plist: &Path, key: &str) -> Result<String, String> {
    let output = std::process::Command::new("/usr/bin/plutil")
        .args(["-extract", key, "raw"])
        .arg(plist)
        .output()
        .map_err(|e| format!("无法调用 plutil 读取应用元数据：{e}"))?;
    if !output.status.success() {
        return Err(format!("读取 Info.plist 字段 {key} 失败。"));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[cfg(target_os = "macos")]
fn prepare_macos_bundle(
    zip_path: &Path,
    target_app: &Path,
    expected_version: &str,
) -> Result<PreparedInstallPlan, String> {
    let staging_dir =
        std::env::temp_dir().join(format!("quicknote-stage-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&staging_dir).map_err(|e| format!("创建临时解压目录失败：{e}"))?;

    let status = std::process::Command::new("/usr/bin/ditto")
        .arg("-xk")
        .arg(zip_path)
        .arg(&staging_dir)
        .status()
        .map_err(|e| {
            let _ = fs::remove_file(zip_path);
            let _ = fs::remove_dir_all(&staging_dir);
            format!("调用 ditto 解压更新包失败：{e}")
        })?;
    let _ = fs::remove_file(zip_path);

    if !status.success() {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "解压更新包失败（ditto exit {:?}）。",
            status.code()
        ));
    }

    let staged_app = find_extracted_macos_app(&staging_dir).ok_or_else(|| {
        let _ = fs::remove_dir_all(&staging_dir);
        "更新包内未找到 QuickNote.app。".to_string()
    })?;

    let info_plist = staged_app.join("Contents").join("Info.plist");
    let bundle_id = extract_plist_string(&info_plist, "CFBundleIdentifier").inspect_err(|_| {
        let _ = fs::remove_dir_all(&staging_dir);
    })?;
    if bundle_id != frostnote_core::UPDATE_BUNDLE_IDENTIFIER {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "解压后的应用 Bundle ID 不匹配（{bundle_id}），已拦截。"
        ));
    }

    let version =
        extract_plist_string(&info_plist, "CFBundleShortVersionString").inspect_err(|_| {
            let _ = fs::remove_dir_all(&staging_dir);
        })?;
    if version != expected_version {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "解压包版本（{version}）与清单版本（{expected_version}）不一致，已拦截。"
        ));
    }

    let sign_status = std::process::Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(&staged_app)
        .status()
        .map_err(|e| {
            let _ = fs::remove_dir_all(&staging_dir);
            format!("执行代码签名校验失败：{e}")
        })?;
    if !sign_status.success() {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "新版应用 codesign 完整性校验失败（exit {:?}），已拦截。",
            sign_status.code()
        ));
    }

    let parent_dir = target_app
        .parent()
        .unwrap_or_else(|| Path::new("/Applications"));
    if !is_dir_writable_by_probe(parent_dir) {
        let _ = crate::platform::reveal_path_in_os_file_manager(&staged_app);
        return Err(format!(
            "没有写入 {} 的权限；已在 Finder 中定位校验通过的新版 QuickNote.app，请手动拖入「应用程序」替换。",
            parent_dir.display()
        ));
    }

    Ok(PreparedInstallPlan::MacOsBundle {
        staged_app,
        target_app: target_app.to_path_buf(),
        staging_dir,
    })
}

#[cfg(target_os = "macos")]
fn find_extracted_macos_app(staging_dir: &Path) -> Option<PathBuf> {
    let direct = staging_dir.join("QuickNote.app");
    if direct.is_dir() {
        return Some(direct);
    }
    let entries = fs::read_dir(staging_dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir()
            && p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("app"))
        {
            return Some(p);
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn launch_macos_swap_script(
    staged_app: &Path,
    target_app: &Path,
    staging_dir: &Path,
) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    use std::process::Stdio;

    let pid = std::process::id();
    let script_path = std::env::temp_dir().join(format!(
        "quicknote-apply-update-{}.sh",
        uuid::Uuid::new_v4()
    ));

    // 所有路径均通过位置参数 $1..$5 传入，不做任何字符串拼接插值，杜绝路径含空格或特殊字符导致的注入风险
    let script_body = r#"#!/bin/sh
set -eu
OLD_PID="$1"
STAGED_APP="$2"
TARGET_APP="$3"
STAGING_DIR="$4"
SELF_SCRIPT="$5"
BACKUP_APP="${TARGET_APP}.quicknote-backup-${OLD_PID}"

i=0
while kill -0 "$OLD_PID" 2>/dev/null && [ "$i" -lt 60 ]; do
  sleep 0.25
  i=$((i + 1))
done

rm -rf "$BACKUP_APP"
if [ -e "$TARGET_APP" ]; then
  mv "$TARGET_APP" "$BACKUP_APP"
fi

if ! mv "$STAGED_APP" "$TARGET_APP"; then
  if [ -e "$BACKUP_APP" ] && [ ! -e "$TARGET_APP" ]; then
    mv "$BACKUP_APP" "$TARGET_APP"
  fi
  exit 1
fi

/usr/bin/xattr -cr "$TARGET_APP" >/dev/null 2>&1 || true
rm -rf "$BACKUP_APP" "$STAGING_DIR"
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Versions/Current/Frameworks/LaunchServices.framework/Versions/Current/Support/lsregister"
if [ -x "$LSREGISTER" ]; then
  "$LSREGISTER" -f -R "$TARGET_APP" >/dev/null 2>&1 || true
fi
/usr/bin/open -n "$TARGET_APP" >/dev/null 2>&1 || true
rm -f "$SELF_SCRIPT"
"#;

    fs::write(&script_path, script_body).map_err(|e| format!("写出原子更新脚本失败：{e}"))?;
    fs::set_permissions(&script_path, fs::Permissions::from_mode(0o700))
        .map_err(|e| format!("设置更新脚本权限失败：{e}"))?;

    std::process::Command::new("/bin/sh")
        .arg(&script_path)
        .arg(pid.to_string())
        .arg(staged_app)
        .arg(target_app)
        .arg(staging_dir)
        .arg(&script_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("启动后台原子替换脚本失败：{e}"))?;

    Ok(())
}
