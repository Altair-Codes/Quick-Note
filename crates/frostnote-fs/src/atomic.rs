use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use frostnote_core::{
    candidate_with_counter, decode_bytes, encode_text_strict, validate_explicit_filename,
    EncodingSpec, LineEnding,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::FsError;
use crate::identity::{compute_identity_from_bytes, FileIdentity};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOutcome {
    pub path: String,
    pub identity: FileIdentity,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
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

fn ensure_target_directory(dir: &Path, allow_create_dir_lazily: bool) -> Result<(), FsError> {
    let dir_str = dir.to_string_lossy().into_owned();
    if dir.exists() {
        if !dir.is_dir() {
            return Err(FsError::DirectoryUnavailable { path: dir_str });
        }
        return Ok(());
    }
    if allow_create_dir_lazily {
        fs::create_dir_all(dir).map_err(|e| FsError::from_io(&dir_str, e))?;
        return Ok(());
    }
    Err(FsError::DirectoryUnavailable { path: dir_str })
}

/// 在目标目录内以 OS 级排他方式创建自动命名文件；遇到重名自动顺延 ` (2)`、` (3)`，彻底杜绝竞态覆盖。
pub fn create_exclusive_auto_named(
    dir: &Path,
    allow_create_dir_lazily: bool,
    stem: &str,
    ext: &str,
    bytes: &[u8],
    encoding: EncodingSpec,
    line_ending: LineEnding,
) -> Result<SaveOutcome, FsError> {
    ensure_target_directory(dir, allow_create_dir_lazily)?;

    for attempt in 0u32..10_000 {
        let candidate_name = candidate_with_counter(stem, ext, attempt);
        let candidate_path = dir.join(&candidate_name);
        match open_exclusive_new(&candidate_path) {
            Ok(mut file) => {
                if let Err(err) = file.write_all(bytes).and_then(|_| file.sync_all()) {
                    drop(file);
                    let _ = fs::remove_file(&candidate_path);
                    return Err(FsError::from_io(
                        candidate_path.to_string_lossy().into_owned(),
                        err,
                    ));
                }
                drop(file);
                sync_parent_dir(dir);
                let meta = fs::metadata(&candidate_path).map_err(|e| {
                    FsError::from_io(candidate_path.to_string_lossy().into_owned(), e)
                })?;
                let identity = compute_identity_from_bytes(&candidate_path, &meta, bytes);
                return Ok(SaveOutcome {
                    path: candidate_path.to_string_lossy().into_owned(),
                    identity,
                    encoding,
                    line_ending,
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(FsError::from_io(
                    candidate_path.to_string_lossy().into_owned(),
                    err,
                ));
            }
        }
    }

    Err(FsError::AlreadyExists {
        path: dir.join(stem).to_string_lossy().into_owned(),
    })
}

/// 按用户手输文件名创建或覆写（`overwrite = false` 时排他创建，若同名返回 `AlreadyExists` 交由用户决定）。
pub fn create_exclusive_explicit(
    dir: &Path,
    allow_create_dir_lazily: bool,
    raw_filename: &str,
    bytes: &[u8],
    encoding: EncodingSpec,
    line_ending: LineEnding,
    overwrite: bool,
) -> Result<SaveOutcome, FsError> {
    ensure_target_directory(dir, allow_create_dir_lazily)?;
    let valid_name = validate_explicit_filename(raw_filename)?;
    let target_path = dir.join(&valid_name);

    if overwrite && target_path.exists() {
        return atomic_replace_existing(&target_path, bytes, encoding, line_ending, None, true);
    }

    let mut file = open_exclusive_new(&target_path)
        .map_err(|e| FsError::from_io(target_path.to_string_lossy().into_owned(), e))?;
    if let Err(err) = file.write_all(bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(&target_path);
        return Err(FsError::from_io(
            target_path.to_string_lossy().into_owned(),
            err,
        ));
    }
    drop(file);
    sync_parent_dir(dir);

    let meta = fs::metadata(&target_path)
        .map_err(|e| FsError::from_io(target_path.to_string_lossy().into_owned(), e))?;
    let identity = compute_identity_from_bytes(&target_path, &meta, bytes);
    Ok(SaveOutcome {
        path: target_path.to_string_lossy().into_owned(),
        identity,
        encoding,
        line_ending,
    })
}

/// 原位原子保存：同目录临时文件写入 + 权限保留 + fsync + 原子替换；失败时原文件保持完好。
pub fn atomic_replace_existing(
    target_path: &Path,
    bytes: &[u8],
    encoding: EncodingSpec,
    line_ending: LineEnding,
    expected_identity: Option<&FileIdentity>,
    force_overwrite: bool,
) -> Result<SaveOutcome, FsError> {
    let target_str = target_path.to_string_lossy().into_owned();
    let parent_dir = target_path
        .parent()
        .ok_or_else(|| FsError::DirectoryUnavailable {
            path: target_str.clone(),
        })?;
    if !parent_dir.exists() || !parent_dir.is_dir() {
        return Err(FsError::DirectoryUnavailable {
            path: parent_dir.to_string_lossy().into_owned(),
        });
    }

    let existing_meta = fs::metadata(target_path).ok();

    if let (Some(expected), false, Some(_)) = (expected_identity, force_overwrite, &existing_meta) {
        if let Ok(disk_bytes) = fs::read(target_path) {
            let disk_hash = blake3::hash(&disk_bytes).to_hex().to_string();
            if disk_hash != expected.blake3_hash {
                let decoded = decode_bytes(&disk_bytes, Some(encoding));
                return Err(FsError::ExternalConflict {
                    path: target_str,
                    disk_text: decoded.text,
                    disk_hash,
                });
            }
        }
    }

    let tmp_name = format!(".frostnote-tmp-{}", Uuid::new_v4());
    let tmp_path: PathBuf = parent_dir.join(tmp_name);

    let mut tmp_file =
        open_exclusive_new(&tmp_path).map_err(|e| FsError::from_io(&target_str, e))?;

    if let Some(ref meta) = existing_meta {
        let _ = fs::set_permissions(&tmp_path, meta.permissions());
    }

    if let Err(err) = tmp_file.write_all(bytes).and_then(|_| tmp_file.sync_all()) {
        drop(tmp_file);
        let _ = fs::remove_file(&tmp_path);
        return Err(FsError::from_io(&target_str, err));
    }
    drop(tmp_file);

    if let Err(err) = replace_file_cross_platform(&tmp_path, target_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(FsError::from_io(&target_str, err));
    }

    sync_parent_dir(parent_dir);

    let new_meta = fs::metadata(target_path).map_err(|e| FsError::from_io(&target_str, e))?;
    let identity = compute_identity_from_bytes(target_path, &new_meta, bytes);
    Ok(SaveOutcome {
        path: target_str,
        identity,
        encoding,
        line_ending,
    })
}

#[cfg(unix)]
fn replace_file_cross_platform(tmp_path: &Path, target_path: &Path) -> std::io::Result<()> {
    fs::rename(tmp_path, target_path)
}

#[cfg(windows)]
fn replace_file_cross_platform(tmp_path: &Path, target_path: &Path) -> std::io::Result<()> {
    use std::thread;
    use std::time::Duration;

    if !target_path.exists() {
        return fs::rename(tmp_path, target_path);
    }

    // Windows 下使用安全备份切换并附带短暂重试（规避杀软/索引服务瞬时文件锁）
    let backup_path = target_path.with_file_name(format!(".frostnote-bak-{}", Uuid::new_v4()));
    let mut last_err = None;
    for _ in 0..5 {
        match fs::rename(target_path, &backup_path) {
            Ok(()) => {
                match fs::rename(tmp_path, target_path) {
                    Ok(()) => {
                        let _ = fs::remove_file(&backup_path);
                        return Ok(());
                    }
                    Err(e) => {
                        // 失败回滚原文件，确保原文件绝不丢失
                        let _ = fs::rename(&backup_path, target_path);
                        return Err(e);
                    }
                }
            }
            Err(e) => {
                last_err = Some(e);
                thread::sleep(Duration::from_millis(25));
            }
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("replace failed on Windows")))
}

pub fn save_document_bytes(
    text: &str,
    encoding: EncodingSpec,
    line_ending: LineEnding,
    target_path: &Path,
    expected_identity: Option<&FileIdentity>,
    force_overwrite: bool,
) -> Result<SaveOutcome, FsError> {
    let bytes = encode_text_strict(text, encoding, line_ending)?;
    atomic_replace_existing(
        target_path,
        &bytes,
        encoding,
        line_ending,
        expected_identity,
        force_overwrite,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};
    use std::thread;
    use tempfile::TempDir;

    #[test]
    fn concurrent_same_name_saves_never_overwrite_each_other() {
        let temp = TempDir::new().unwrap();
        let dir = Arc::new(temp.path().to_path_buf());
        let barrier = Arc::new(Barrier::new(6));

        let mut handles = Vec::new();
        for idx in 0..6 {
            let d = Arc::clone(&dir);
            let b = Arc::clone(&barrier);
            handles.push(thread::spawn(move || {
                b.wait();
                let payload = format!("doc-{idx}");
                create_exclusive_auto_named(
                    &d,
                    false,
                    "周会纪要",
                    "txt",
                    payload.as_bytes(),
                    EncodingSpec::Utf8,
                    LineEnding::Lf,
                )
                .unwrap()
            }));
        }

        let mut paths = Vec::new();
        for h in handles {
            paths.push(h.join().unwrap().path);
        }
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), 6, "6 个并发保存必须生成 6 个互不覆盖的文件");
    }

    #[test]
    fn missing_custom_dir_fails_instead_of_silently_writing_elsewhere() {
        let temp = TempDir::new().unwrap();
        let missing = temp.path().join("disconnected-usb");
        let err = create_exclusive_auto_named(
            &missing,
            false,
            "随记",
            "txt",
            b"hello",
            EncodingSpec::Utf8,
            LineEnding::Lf,
        )
        .unwrap_err();
        assert_eq!(err.code(), crate::FsErrorCode::DirectoryUnavailable);
        assert!(!missing.exists());
    }

    #[test]
    fn external_modification_blocks_silent_overwrite() {
        let temp = TempDir::new().unwrap();
        let file = temp.path().join("note.md");
        let first =
            atomic_replace_existing(&file, b"v1", EncodingSpec::Utf8, LineEnding::Lf, None, true)
                .unwrap();

        // 模拟外部程序改写磁盘文件
        fs::write(&file, b"v2-from-other-app").unwrap();

        let err = atomic_replace_existing(
            &file,
            b"v2-from-frostnote",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            Some(&first.identity),
            false,
        )
        .unwrap_err();
        assert_eq!(err.code(), crate::FsErrorCode::ExternalConflict);
        assert_eq!(fs::read_to_string(&file).unwrap(), "v2-from-other-app");
    }

    #[cfg(unix)]
    #[test]
    fn readonly_dir_keeps_original_intact_on_failure() {
        use std::os::unix::fs::PermissionsExt;

        let temp = TempDir::new().unwrap();
        let sub = temp.path().join("locked");
        fs::create_dir(&sub).unwrap();
        let file = sub.join("a.txt");
        fs::write(&file, "original").unwrap();

        // 将目录设为只读，无法创建同目录临时文件
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o555)).unwrap();
        let res = atomic_replace_existing(
            &file,
            b"modified",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        );
        // 先恢复权限以便 TempDir 清理
        let _ = fs::set_permissions(&sub, fs::Permissions::from_mode(0o755));

        assert!(res.is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "original");
    }
}
