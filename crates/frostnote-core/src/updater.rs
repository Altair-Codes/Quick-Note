use std::collections::HashMap;

use serde::{Deserialize, Serialize};

pub const UPDATE_REPO_OWNER: &str = "Altair-Codes";
pub const UPDATE_REPO_NAME: &str = "Quick-Note";
pub const UPDATE_BUNDLE_IDENTIFIER: &str = "com.altair.quicknote";
pub const SUPPORTED_UPDATE_SCHEMA_VERSION: u32 = 1;

pub const DEFAULT_UPDATE_MANIFEST_URL: &str =
    "https://github.com/Altair-Codes/Quick-Note/releases/latest/download/update-manifest.json";
pub const DEFAULT_RELEASES_URL: &str = "https://github.com/Altair-Codes/Quick-Note/releases";

pub const ALLOWED_HTTPS_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "codeload.github.com",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAsset {
    #[serde(default)]
    pub zip_url: Option<String>,
    #[serde(default)]
    pub dmg_url: Option<String>,
    #[serde(default)]
    pub installer_url: Option<String>,
    pub sha256: String,
    pub size_bytes: u64,
}

impl UpdateAsset {
    /// 按运行平台选取主更新包下载地址：macOS 使用 `.zip`（原地原子替换），Windows 使用安装程序 `.exe`。
    pub fn download_url_for_platform(&self, platform: &str) -> Option<&str> {
        match platform {
            "macos" => self.zip_url.as_deref(),
            "windows" => self.installer_url.as_deref().or(self.zip_url.as_deref()),
            _ => self.zip_url.as_deref().or(self.installer_url.as_deref()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateManifest {
    pub schema_version: u32,
    pub app_name: String,
    pub bundle_identifier: String,
    pub version: String,
    #[serde(default)]
    pub build: Option<u32>,
    pub tag: String,
    pub published_at: String,
    #[serde(default)]
    pub minimum_macos: Option<String>,
    #[serde(default)]
    pub release_notes: String,
    pub release_url: String,
    #[serde(default)]
    pub assets: HashMap<String, UpdateAsset>,
}

/// 解析三段语义化版本号（容忍 `v`/`V` 前缀及 `-prerelease` 后缀）。
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let mut trimmed = raw.trim();
    if let Some(rest) = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
    {
        trimmed = rest;
    }
    if let Some((main, _)) = trimmed.split_once('-') {
        trimmed = main;
    }
    if let Some((main, _)) = trimmed.split_once('+') {
        trimmed = main;
    }
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    let major = parts[0].parse::<u64>().ok()?;
    let minor = if parts.len() > 1 {
        parts[1].parse::<u64>().ok()?
    } else {
        0
    };
    let patch = if parts.len() > 2 {
        parts[2].parse::<u64>().ok()?
    } else {
        0
    };
    Some((major, minor, patch))
}

/// 严格单调版本比较：候选版本高于当前版本才返回 true。
pub fn is_newer_version(candidate: &str, current: &str) -> bool {
    match (parse_semver(candidate), parse_semver(current)) {
        (Some(cand), Some(cur)) => cand > cur,
        _ => false,
    }
}

/// 校验更新链接是否满足 HTTPS + GitHub 官方域名白名单，拦截 HTTP、userinfo (`@`)、端口伪装及非白名单域名。
pub fn is_allowed_https_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let Some(rest) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("HTTPS://"))
    else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') || authority.contains('\\') {
        return false;
    }
    let host_part = if let Some((h, port)) = authority.rsplit_once(':') {
        if port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
        h
    } else {
        authority
    };
    let host = host_part.to_ascii_lowercase();
    if host.is_empty() || host.ends_with('.') || host.starts_with('.') {
        return false;
    }
    ALLOWED_HTTPS_HOSTS.iter().any(|allowed| {
        host == *allowed
            || host
                .strip_suffix(allowed)
                .is_some_and(|prefix| prefix.ends_with('.'))
    })
}

/// 校验 64 位 SHA-256 十六进制字符串（恒定时间比较，防时序侧信道）。
pub fn verify_sha256_hex_eq(actual: &str, expected: &str) -> bool {
    let a = actual.trim().to_ascii_lowercase();
    let b = expected.trim().to_ascii_lowercase();
    if a.len() != 64 || b.len() != 64 {
        return false;
    }
    if !a.bytes().all(|c| c.is_ascii_hexdigit()) || !b.bytes().all(|c| c.is_ascii_hexdigit()) {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn validate_manifest_basics(manifest: &UpdateManifest) -> Result<(), String> {
    if manifest.schema_version == 0 || manifest.schema_version > SUPPORTED_UPDATE_SCHEMA_VERSION {
        return Err("更新清单版本不受当前应用支持，请访问 GitHub Releases 手动下载。".to_string());
    }
    if manifest.bundle_identifier != UPDATE_BUNDLE_IDENTIFIER {
        return Err(format!(
            "更新清单 Bundle ID 不匹配（{}），已拦截。",
            manifest.bundle_identifier
        ));
    }
    if parse_semver(&manifest.version).is_none() {
        return Err(format!("更新清单版本号格式无效（{}）。", manifest.version));
    }
    if !is_allowed_https_url(&manifest.release_url) {
        return Err("更新清单发布页链接未通过 HTTPS 白名单校验。".to_string());
    }
    Ok(())
}

/// 按运行平台与 CPU 架构选取对应的更新资产。
pub fn select_platform_asset<'a>(
    manifest: &'a UpdateManifest,
    platform: &str,
    arch: &str,
) -> Option<&'a UpdateAsset> {
    match platform {
        "macos" => manifest
            .assets
            .get("universal")
            .or_else(|| manifest.assets.get("macos-universal"))
            .or_else(|| manifest.assets.get(arch)),
        "windows" => manifest
            .assets
            .get(&format!("windows-{arch}"))
            .or_else(|| manifest.assets.get("windows-x64"))
            .or_else(|| manifest.assets.get("win-x64")),
        _ => manifest.assets.get(&format!("{platform}-{arch}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_parsing_and_monotonic_comparison() {
        assert_eq!(parse_semver("0.1.7"), Some((0, 1, 7)));
        assert_eq!(parse_semver("v0.1.8"), Some((0, 1, 8)));
        assert_eq!(parse_semver("V1.2"), Some((1, 2, 0)));
        assert_eq!(parse_semver("1.2.3-rc.1"), Some((1, 2, 3)));
        assert_eq!(parse_semver("invalid"), None);

        assert!(is_newer_version("0.1.8", "0.1.7"));
        assert!(is_newer_version("v0.2.0", "0.1.9"));
        assert!(is_newer_version("1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.1.7", "0.1.7"));
        assert!(!is_newer_version("0.1.6", "0.1.7"));
    }

    #[test]
    fn https_whitelist_blocks_untrusted_or_crafted_urls() {
        assert!(is_allowed_https_url(DEFAULT_UPDATE_MANIFEST_URL));
        assert!(is_allowed_https_url(
            "https://objects.githubusercontent.com/github-production-release-asset-123/file.zip"
        ));
        assert!(is_allowed_https_url(
            "https://release-assets.githubusercontent.com/a/b.exe"
        ));

        assert!(!is_allowed_https_url(
            "http://github.com/Altair-Codes/Quick-Note/releases"
        ));
        assert!(!is_allowed_https_url("https://evil.com/QuickNote.zip"));
        assert!(!is_allowed_https_url(
            "https://evilgithub.com/QuickNote.zip"
        ));
        assert!(!is_allowed_https_url(
            "https://github.com@evil.com/QuickNote.zip"
        ));
        assert!(!is_allowed_https_url("javascript:alert(1)"));
    }

    #[test]
    fn sha256_hex_verification_handles_case_and_rejects_bad_input() {
        let valid = "a3f5c8e0123456789abcdef0123456789abcdef0123456789abcdef012345678";
        let upper = valid.to_uppercase();
        let wrong = "b3f5c8e0123456789abcdef0123456789abcdef0123456789abcdef012345678";
        assert!(verify_sha256_hex_eq(valid, &upper));
        assert!(!verify_sha256_hex_eq(valid, wrong));
        assert!(!verify_sha256_hex_eq("short", "short"));
        assert!(!verify_sha256_hex_eq(&"z".repeat(64), &"z".repeat(64)));
    }

    #[test]
    fn manifest_deserializes_and_selects_platform_assets() {
        let raw = r#"{
          "schemaVersion": 1,
          "appName": "QuickNote",
          "bundleIdentifier": "com.altair.quicknote",
          "version": "0.1.8",
          "tag": "v0.1.8",
          "publishedAt": "2026-12-31T08:30:00Z",
          "minimumMacOS": "13.0",
          "releaseNotes": "新增应用内自更新",
          "releaseUrl": "https://github.com/Altair-Codes/Quick-Note/releases/tag/v0.1.8",
          "assets": {
            "universal": {
              "zipUrl": "https://github.com/Altair-Codes/Quick-Note/releases/download/v0.1.8/QuickNote-0.1.8-universal.zip",
              "dmgUrl": "https://github.com/Altair-Codes/Quick-Note/releases/download/v0.1.8/QuickNote-0.1.8-universal.dmg",
              "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
              "sizeBytes": 18200412
            },
            "windows-x64": {
              "installerUrl": "https://github.com/Altair-Codes/Quick-Note/releases/download/v0.1.8/QuickNote_0.1.8_x64-setup.exe",
              "sha256": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
              "sizeBytes": 12450111
            }
          }
        }"#;
        let m: UpdateManifest = serde_json::from_str(raw).unwrap();
        assert!(validate_manifest_basics(&m).is_ok());

        let mac = select_platform_asset(&m, "macos", "arm64").unwrap();
        assert!(mac
            .download_url_for_platform("macos")
            .unwrap()
            .ends_with("-universal.zip"));

        let win = select_platform_asset(&m, "windows", "x86_64").unwrap();
        assert!(win
            .download_url_for_platform("windows")
            .unwrap()
            .ends_with("-setup.exe"));
    }

    #[test]
    fn manifest_rejects_mismatched_bundle_or_future_schema() {
        let mut m = UpdateManifest {
            schema_version: 1,
            app_name: "QuickNote".to_string(),
            bundle_identifier: "com.evil.other".to_string(),
            version: "0.1.8".to_string(),
            build: None,
            tag: "v0.1.8".to_string(),
            published_at: "2026-12-31T08:30:00Z".to_string(),
            minimum_macos: None,
            release_notes: String::new(),
            release_url: "https://github.com/Altair-Codes/Quick-Note/releases/tag/v0.1.8"
                .to_string(),
            assets: HashMap::new(),
        };
        assert!(validate_manifest_basics(&m).is_err());

        m.bundle_identifier = UPDATE_BUNDLE_IDENTIFIER.to_string();
        m.schema_version = 99;
        assert!(validate_manifest_basics(&m).is_err());
    }
}
