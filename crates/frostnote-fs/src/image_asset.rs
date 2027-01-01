use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};

use crate::error::FsError;

/// 允许通过剪贴板粘贴落盘与预览读取的单张图片最大字节数（20 MB）
pub const MAX_IMAGE_ASSET_BYTES: usize = 20 * 1024 * 1024;

/// 默认图片资源子目录名
pub const DEFAULT_ASSETS_DIR_NAME: &str = "assets";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SupportedImageFormat {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl SupportedImageFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Webp => "webp",
            Self::Gif => "gif",
        }
    }

    pub fn mime_type(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Gif => "image/gif",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedImageAsset {
    /// 磁盘绝对路径
    pub absolute_path: String,
    /// 相对当前文档目录的 POSIX 路径（例如 `assets/paste-20270101-120000.png`）
    pub relative_path: String,
    /// 最终落盘文件名
    pub filename: String,
    /// 实际识别的 MIME 类型
    pub mime_type: String,
    /// 字节大小
    pub byte_len: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedImageAsset {
    /// 校验后的 MIME 类型
    pub mime_type: String,
    /// 图片原始字节（前端转 Blob URL 安全渲染）
    pub bytes: Vec<u8>,
    /// 字节大小
    pub byte_len: usize,
}

/// 通过文件头魔数严格识别受支持图片格式（PNG / JPEG / WebP / GIF）。
/// 绝不信任前端声明的 MIME 或文件扩展名，防止伪造非图片文件落盘或渲染。
pub fn detect_supported_image_format(bytes: &[u8]) -> Option<SupportedImageFormat> {
    if bytes.len() >= 8 && bytes[..8] == [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some(SupportedImageFormat::Png);
    }
    if bytes.len() >= 3 && bytes[..3] == [0xFF, 0xD8, 0xFF] {
        return Some(SupportedImageFormat::Jpeg);
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(SupportedImageFormat::Webp);
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some(SupportedImageFormat::Gif);
    }
    None
}

fn open_exclusive_new(path: &Path) -> std::io::Result<File> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW);
    }
    opts.open(path)
}

#[cfg(unix)]
fn sync_parent_dir(dir: &Path) {
    if let Ok(d) = File::open(dir) {
        let _ = d.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_parent_dir(_dir: &Path) {}

fn validate_asset_bytes(bytes: &[u8], context_path: &str) -> Result<SupportedImageFormat, FsError> {
    if bytes.is_empty() {
        return Err(FsError::UnsupportedFileFormat {
            path: context_path.to_string(),
            kind: "empty_image".to_string(),
            reason: "图片内容为空，已取消保存".to_string(),
        });
    }
    if bytes.len() > MAX_IMAGE_ASSET_BYTES {
        let limit_mb = MAX_IMAGE_ASSET_BYTES / (1024 * 1024);
        return Err(FsError::UnsupportedFileFormat {
            path: context_path.to_string(),
            kind: "image_too_large".to_string(),
            reason: format!("图片体积超过安全上限（最大 {limit_mb} MB），已取消保存"),
        });
    }
    detect_supported_image_format(bytes).ok_or_else(|| FsError::UnsupportedFileFormat {
        path: context_path.to_string(),
        kind: "unsupported_image".to_string(),
        reason: "仅支持 PNG、JPEG、WebP 或 GIF 图片（文件头校验未通过）".to_string(),
    })
}

fn resolve_document_parent_dir(document_path: &Path) -> Result<PathBuf, FsError> {
    let doc_str = document_path.to_string_lossy().into_owned();
    if doc_str.trim().is_empty() {
        return Err(FsError::DirectoryUnavailable { path: doc_str });
    }
    let parent = document_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| FsError::DirectoryUnavailable {
            path: doc_str.clone(),
        })?;
    if !parent.exists() || !parent.is_dir() {
        return Err(FsError::DirectoryUnavailable {
            path: parent.to_string_lossy().into_owned(),
        });
    }
    fs::canonicalize(parent).map_err(|e| FsError::from_io(parent.to_string_lossy(), e))
}

/// 验证 `assets/` 子目录安全且不含符号链接逃逸，必要时以并发安全方式创建。
fn ensure_safe_assets_dir(canonical_doc_dir: &Path) -> Result<PathBuf, FsError> {
    let assets_dir = canonical_doc_dir.join(DEFAULT_ASSETS_DIR_NAME);
    let assets_str = assets_dir.to_string_lossy().into_owned();

    match fs::create_dir(&assets_dir) {
        Ok(()) => {
            sync_parent_dir(canonical_doc_dir);
        }
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(err) => return Err(FsError::from_io(&assets_str, err)),
    }

    let meta = fs::symlink_metadata(&assets_dir).map_err(|e| FsError::from_io(&assets_str, e))?;
    if meta.file_type().is_symlink() {
        return Err(FsError::UnsupportedFileFormat {
            path: assets_str,
            kind: "symlink_blocked".to_string(),
            reason: "拒绝通过符号链接目录写入图片，以防路径逃逸".to_string(),
        });
    }
    if !meta.is_dir() {
        return Err(FsError::DirectoryUnavailable { path: assets_str });
    }

    let canonical_assets =
        fs::canonicalize(&assets_dir).map_err(|e| FsError::from_io(&assets_str, e))?;
    if !canonical_assets.starts_with(canonical_doc_dir) {
        return Err(FsError::UnsupportedFileFormat {
            path: assets_str,
            kind: "path_escape_blocked".to_string(),
            reason: "检测到资源目录超出当前文档所在目录，已拦截写入".to_string(),
        });
    }

    Ok(canonical_assets)
}

fn sanitize_filename_prefix(raw: Option<&str>) -> String {
    let Some(raw) = raw else {
        return "paste".to_string();
    };
    let filtered: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(24)
        .collect();
    if filtered.is_empty() {
        "paste".to_string()
    } else {
        filtered
    }
}

fn build_paste_filename(stem: &str, ext: &str, attempt: u32) -> String {
    if attempt == 0 {
        format!("{stem}.{ext}")
    } else {
        format!("{stem}-{}.{ext}", attempt + 1)
    }
}

/// 将剪贴板图片安全落盘至当前文档同级 `assets/` 目录：
/// - 校验魔数（PNG/JPEG/WebP/GIF）与最大体积（20 MB）；
/// - 校验文档目录与 `assets/` 目录无符号链接/路径逃逸；
/// - 使用 OS 级排他创建（`O_CREAT | O_EXCL | O_NOFOLLOW`），重名自动顺延 `-2`、`-3`；
/// - 写入失败自动清理半成品文件，绝不覆写任何已有图片。
pub fn save_pasted_image_asset(
    document_path: &Path,
    bytes: &[u8],
    filename_prefix: Option<&str>,
) -> Result<SavedImageAsset, FsError> {
    save_pasted_image_asset_at(document_path, bytes, filename_prefix, Local::now())
}

pub fn save_pasted_image_asset_at(
    document_path: &Path,
    bytes: &[u8],
    filename_prefix: Option<&str>,
    now: DateTime<Local>,
) -> Result<SavedImageAsset, FsError> {
    let doc_str = document_path.to_string_lossy().into_owned();
    let format = validate_asset_bytes(bytes, &doc_str)?;
    let canonical_doc_dir = resolve_document_parent_dir(document_path)?;
    let assets_dir = ensure_safe_assets_dir(&canonical_doc_dir)?;

    let prefix = sanitize_filename_prefix(filename_prefix);
    let stamp = now.format("%Y%m%d-%H%M%S");
    let stem = format!("{prefix}-{stamp}");
    let ext = format.extension();

    for attempt in 0u32..10_000 {
        let filename = build_paste_filename(&stem, ext, attempt);
        let candidate_path = assets_dir.join(&filename);
        let candidate_str = candidate_path.to_string_lossy().into_owned();

        match open_exclusive_new(&candidate_path) {
            Ok(mut file) => {
                if let Err(err) = file.write_all(bytes).and_then(|_| file.sync_all()) {
                    drop(file);
                    let _ = fs::remove_file(&candidate_path);
                    return Err(FsError::from_io(&candidate_str, err));
                }
                drop(file);
                sync_parent_dir(&assets_dir);
                return Ok(SavedImageAsset {
                    absolute_path: candidate_str,
                    relative_path: format!("{DEFAULT_ASSETS_DIR_NAME}/{filename}"),
                    filename,
                    mime_type: format.mime_type().to_string(),
                    byte_len: bytes.len(),
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(FsError::from_io(&candidate_str, err)),
        }
    }

    Err(FsError::AlreadyExists {
        path: assets_dir.join(&stem).to_string_lossy().into_owned(),
    })
}

/// 严格解析并读取当前文档目录（或其子目录）下的受控本地相对路径图片：
/// - 仅接受相对路径（拒绝绝对路径、协议 URL、`..` 父级逃逸、空字节与反斜杠穿越）；
/// - 路径解析后经 `canonicalize` 验证严格位于当前文档所在目录子树内（防御符号链接逃逸）；
/// - 读取前校验文件体积上限，读取后再次校验图片魔数（仅 PNG / JPEG / WebP / GIF）。
pub fn read_document_relative_image(
    document_path: &Path,
    relative_src: &str,
) -> Result<LoadedImageAsset, FsError> {
    let trimmed = relative_src.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "invalid_relative_path".to_string(),
            reason: "无效的图片相对路径".to_string(),
        });
    }

    // 剥离可选的 query / fragment（例如 assets/a.png?v=1）
    let without_suffix = trimmed.split(['?', '#']).next().unwrap_or("").trim();
    if without_suffix.is_empty() {
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "invalid_relative_path".to_string(),
            reason: "无效的图片相对路径".to_string(),
        });
    }

    // 拒绝任何协议头或绝对路径或 Windows 驱动器前缀
    let normalized = without_suffix.replace('\\', "/");
    if normalized.starts_with('/') || normalized.contains(':') || normalized.starts_with("//") {
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "path_escape_blocked".to_string(),
            reason: "仅允许读取当前文档目录或其子目录下的相对路径图片".to_string(),
        });
    }

    // 逐段验证仅包含普通路径段（拒绝 `..` 与 RootDir/Prefix）
    let mut rel_path = PathBuf::new();
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(seg) => rel_path.push(seg),
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(FsError::UnsupportedFileFormat {
                    path: trimmed.to_string(),
                    kind: "path_escape_blocked".to_string(),
                    reason: "拒绝越出当前文档目录的相对路径访问".to_string(),
                });
            }
        }
    }

    if rel_path.as_os_str().is_empty() {
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "invalid_relative_path".to_string(),
            reason: "无效的图片相对路径".to_string(),
        });
    }

    let canonical_doc_dir = resolve_document_parent_dir(document_path)?;
    let joined = canonical_doc_dir.join(&rel_path);
    let canonical_target = fs::canonicalize(&joined).map_err(|e| FsError::from_io(trimmed, e))?;

    if !canonical_target.starts_with(&canonical_doc_dir) {
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "path_escape_blocked".to_string(),
            reason: "检测到符号链接或路径超出当前文档目录，已拦截读取".to_string(),
        });
    }

    let meta = fs::metadata(&canonical_target).map_err(|e| FsError::from_io(trimmed, e))?;
    if !meta.is_file() {
        return Err(FsError::NotFound {
            path: trimmed.to_string(),
        });
    }
    if meta.len() as usize > MAX_IMAGE_ASSET_BYTES {
        let limit_mb = MAX_IMAGE_ASSET_BYTES / (1024 * 1024);
        return Err(FsError::UnsupportedFileFormat {
            path: trimmed.to_string(),
            kind: "image_too_large".to_string(),
            reason: format!("图片体积超过预览上限（最大 {limit_mb} MB）"),
        });
    }

    let mut file = File::open(&canonical_target).map_err(|e| FsError::from_io(trimmed, e))?;
    let mut bytes = Vec::with_capacity(meta.len().min(MAX_IMAGE_ASSET_BYTES as u64) as usize);
    (&mut file)
        .take((MAX_IMAGE_ASSET_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|e| FsError::from_io(trimmed, e))?;

    let format = validate_asset_bytes(&bytes, trimmed)?;
    Ok(LoadedImageAsset {
        mime_type: format.mime_type().to_string(),
        byte_len: bytes.len(),
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use std::sync::{Arc, Barrier};
    use std::thread;
    use tempfile::TempDir;

    fn sample_png() -> Vec<u8> {
        vec![
            0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, b'I', b'H',
            b'D', b'R',
        ]
    }

    fn sample_jpeg() -> Vec<u8> {
        vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F']
    }

    fn sample_webp() -> Vec<u8> {
        vec![
            b'R', b'I', b'F', b'F', 0x10, 0x00, 0x00, 0x00, b'W', b'E', b'B', b'P', b'V', b'P',
            b'8', b' ',
        ]
    }

    fn sample_gif() -> Vec<u8> {
        b"GIF89a\x01\x00\x01\x00".to_vec()
    }

    #[test]
    fn detects_supported_image_magic_bytes_and_rejects_spoofed_payloads() {
        assert_eq!(
            detect_supported_image_format(&sample_png()),
            Some(SupportedImageFormat::Png)
        );
        assert_eq!(
            detect_supported_image_format(&sample_jpeg()),
            Some(SupportedImageFormat::Jpeg)
        );
        assert_eq!(
            detect_supported_image_format(&sample_webp()),
            Some(SupportedImageFormat::Webp)
        );
        assert_eq!(
            detect_supported_image_format(&sample_gif()),
            Some(SupportedImageFormat::Gif)
        );
        assert_eq!(detect_supported_image_format(b"<svg><script/></svg>"), None);
        assert_eq!(detect_supported_image_format(b"plain text"), None);
        assert_eq!(detect_supported_image_format(b""), None);
    }

    #[test]
    fn saves_pasted_images_with_exclusive_collision_suffixes() {
        let temp = TempDir::new().unwrap();
        let doc_path = temp.path().join("guide.md");
        fs::write(&doc_path, "# Guide\n").unwrap();
        let fixed_time = Local.with_ymd_and_hms(2027, 1, 1, 14, 30, 5).unwrap();

        let first = save_pasted_image_asset_at(&doc_path, &sample_png(), None, fixed_time).unwrap();
        assert_eq!(first.filename, "paste-20270101-143005.png");
        assert_eq!(first.relative_path, "assets/paste-20270101-143005.png");
        assert_eq!(first.mime_type, "image/png");

        let second =
            save_pasted_image_asset_at(&doc_path, &sample_png(), None, fixed_time).unwrap();
        assert_eq!(second.filename, "paste-20270101-143005-2.png");
        assert_eq!(second.relative_path, "assets/paste-20270101-143005-2.png");

        let third =
            save_pasted_image_asset_at(&doc_path, &sample_jpeg(), None, fixed_time).unwrap();
        assert_eq!(third.filename, "paste-20270101-143005.jpg");
        assert_eq!(third.mime_type, "image/jpeg");

        assert!(Path::new(&first.absolute_path).is_file());
        assert!(Path::new(&second.absolute_path).is_file());
        assert!(Path::new(&third.absolute_path).is_file());
    }

    #[test]
    fn concurrent_paste_saves_never_overwrite_each_other() {
        let temp = TempDir::new().unwrap();
        let doc_path = Arc::new(temp.path().join("concurrent.md"));
        fs::write(&*doc_path, "").unwrap();
        let fixed_time = Local.with_ymd_and_hms(2027, 1, 1, 15, 0, 0).unwrap();
        let barrier = Arc::new(Barrier::new(6));

        let mut handles = Vec::new();
        for idx in 0..6u8 {
            let p = Arc::clone(&doc_path);
            let b = Arc::clone(&barrier);
            handles.push(thread::spawn(move || {
                let mut payload = sample_png();
                payload.push(idx);
                b.wait();
                save_pasted_image_asset_at(&p, &payload, None, fixed_time).unwrap()
            }));
        }

        let mut names = Vec::new();
        for h in handles {
            names.push(h.join().unwrap().filename);
        }
        names.sort();
        names.dedup();
        assert_eq!(names.len(), 6, "6 次同秒并发粘贴必须生成 6 个不重名图片");
    }

    #[test]
    fn rejects_invalid_magic_and_oversized_images() {
        let temp = TempDir::new().unwrap();
        let doc_path = temp.path().join("doc.md");
        fs::write(&doc_path, "").unwrap();

        let err = save_pasted_image_asset(&doc_path, b"not an image", None).unwrap_err();
        assert_eq!(err.code(), crate::FsErrorCode::UnsupportedFileFormat);
        assert!(!temp.path().join("assets").exists());

        let mut huge = sample_png();
        huge.resize(MAX_IMAGE_ASSET_BYTES + 1, 0);
        let size_err = save_pasted_image_asset(&doc_path, &huge, None).unwrap_err();
        assert_eq!(size_err.code(), crate::FsErrorCode::UnsupportedFileFormat);
    }

    #[test]
    fn reads_relative_image_and_blocks_traversal_or_symlink_escape() {
        let temp = TempDir::new().unwrap();
        let sub = temp.path().join("workspace");
        fs::create_dir(&sub).unwrap();
        let doc_path = sub.join("note.md");
        fs::write(&doc_path, "").unwrap();

        let saved = save_pasted_image_asset(&doc_path, &sample_webp(), None).unwrap();
        let loaded = read_document_relative_image(&doc_path, &saved.relative_path).unwrap();
        assert_eq!(loaded.mime_type, "image/webp");
        assert_eq!(loaded.bytes, sample_webp());

        // 外部图片不应被 `..` 路径遍历读取
        let outside = temp.path().join("secret.png");
        fs::write(&outside, sample_png()).unwrap();
        let traversal = read_document_relative_image(&doc_path, "../secret.png").unwrap_err();
        assert_eq!(traversal.code(), crate::FsErrorCode::UnsupportedFileFormat);

        let abs_err =
            read_document_relative_image(&doc_path, &outside.to_string_lossy()).unwrap_err();
        assert_eq!(abs_err.code(), crate::FsErrorCode::UnsupportedFileFormat);

        // 符号链接指向文档目录外也必须被拦截
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let escape_link = sub.join("assets").join("escape.png");
            symlink(&outside, &escape_link).unwrap();
            let sym_err = read_document_relative_image(&doc_path, "assets/escape.png").unwrap_err();
            assert_eq!(sym_err.code(), crate::FsErrorCode::UnsupportedFileFormat);
        }
    }

    #[cfg(unix)]
    #[test]
    fn blocks_symlink_assets_directory_on_write() {
        use std::os::unix::fs::symlink;

        let temp = TempDir::new().unwrap();
        let outside = temp.path().join("outside");
        let work = temp.path().join("work");
        fs::create_dir(&outside).unwrap();
        fs::create_dir(&work).unwrap();
        symlink(&outside, work.join("assets")).unwrap();

        let doc_path = work.join("doc.md");
        fs::write(&doc_path, "").unwrap();

        let err = save_pasted_image_asset(&doc_path, &sample_png(), None).unwrap_err();
        assert_eq!(err.code(), crate::FsErrorCode::UnsupportedFileFormat);
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    }
}
