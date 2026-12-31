use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use frostnote_core::{
    candidate_with_counter, decode_bytes, encode_text_strict, is_blocked_office_filename,
    split_filename_stem_and_ext, suggest_non_conflicting_name, validate_explicit_filename,
    EncodingSpec, LineEnding,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::FsError;
use crate::identity::{compute_identity_from_bytes, read_file_identity, FileIdentity};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOutcome {
    pub path: String,
    pub identity: FileIdentity,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum ExplicitConflictResolution {
    /// 排他创建；若目标已存在则返回 `AlreadyExistsWithIdentity` 交由用户决策
    FailIfExists,
    /// 同名时按 `名称 (2).ext` 顺延排他创建，绝不覆盖已有文件
    KeepBoth,
    /// 经用户确认替换，写入前必须再次核对目标身份与内容哈希完全未变
    ReplaceVerified { expected_identity: FileIdentity },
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

fn write_exclusive_file(
    dir: &Path,
    target_path: &Path,
    bytes: &[u8],
    encoding: EncodingSpec,
    line_ending: LineEnding,
) -> Result<SaveOutcome, std::io::Error> {
    let mut file = open_exclusive_new(target_path)?;
    if let Err(err) = file.write_all(bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(target_path);
        return Err(err);
    }
    drop(file);
    sync_parent_dir(dir);
    let meta = fs::metadata(target_path)?;
    let identity = compute_identity_from_bytes(target_path, &meta, bytes);
    Ok(SaveOutcome {
        path: target_path.to_string_lossy().into_owned(),
        identity,
        encoding,
        line_ending,
    })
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
        match write_exclusive_file(dir, &candidate_path, bytes, encoding, line_ending) {
            Ok(outcome) => return Ok(outcome),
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

/// 受控显式目标写入（支持新稿首次保存、另存为、保存副本）：
/// - 拒绝将纯文本冒充保存为 Word/Excel/PDF 等受限办公格式；
/// - 默认先排他创建，重名返回当前目标的身份指纹和顺延建议名；
/// - 选择「保留两份」时按 `名称 (2).ext` 排他创建；
/// - 选择「替换」时写入前再次核对目标存在性、内容哈希与 inode 身份，等待确认期间如有变化立即中止并重新询问。
pub fn save_to_explicit_target(
    dir: &Path,
    allow_create_dir_lazily: bool,
    raw_filename: &str,
    bytes: &[u8],
    encoding: EncodingSpec,
    line_ending: LineEnding,
    resolution: ExplicitConflictResolution,
) -> Result<SaveOutcome, FsError> {
    ensure_target_directory(dir, allow_create_dir_lazily)?;
    let valid_name = validate_explicit_filename(raw_filename)?;
    let target_path = dir.join(&valid_name);
    let target_str = target_path.to_string_lossy().into_owned();

    if is_blocked_office_filename(&valid_name) {
        return Err(FsError::UnsupportedOfficeTarget { path: target_str });
    }

    match resolution {
        ExplicitConflictResolution::FailIfExists => {
            match write_exclusive_file(dir, &target_path, bytes, encoding, line_ending) {
                Ok(outcome) => Ok(outcome),
                Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                    let existing_identity = read_file_identity(&target_path).ok().map(Box::new);
                    let suggested_copy_name = suggest_non_conflicting_name(dir, &valid_name);
                    Err(FsError::AlreadyExistsWithIdentity {
                        path: target_str,
                        existing_identity,
                        suggested_copy_name,
                    })
                }
                Err(err) => Err(FsError::from_io(target_str, err)),
            }
        }
        ExplicitConflictResolution::KeepBoth => {
            let (stem, ext) = split_filename_stem_and_ext(&valid_name);
            create_exclusive_auto_named(
                dir,
                allow_create_dir_lazily,
                &stem,
                &ext,
                bytes,
                encoding,
                line_ending,
            )
        }
        ExplicitConflictResolution::ReplaceVerified { expected_identity } => {
            // 替换前再次核对目标文件未被修改、替换、移除或变为不可读
            let current_identity = match read_file_identity(&target_path) {
                Ok(id) => id,
                Err(_) => {
                    return Err(FsError::TargetChangedDuringConfirmation {
                        path: target_str,
                        current_identity: None,
                    });
                }
            };

            let same_content = current_identity.blake3_hash == expected_identity.blake3_hash
                && current_identity.byte_len == expected_identity.byte_len;
            let same_inode = match (
                current_identity.unix_dev,
                expected_identity.unix_dev,
                current_identity.unix_ino,
                expected_identity.unix_ino,
            ) {
                (Some(d1), Some(d2), Some(i1), Some(i2)) => d1 == d2 && i1 == i2,
                _ => true,
            };

            if !same_content || !same_inode {
                return Err(FsError::TargetChangedDuringConfirmation {
                    path: target_str,
                    current_identity: Some(Box::new(current_identity)),
                });
            }

            atomic_replace_existing(
                &target_path,
                bytes,
                encoding,
                line_ending,
                Some(&expected_identity),
                false,
            )
        }
    }
}

/// 按用户手输文件名创建或覆写（兼容既有调用点；新版保存面板请统一调用 `save_to_explicit_target`）。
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

    if is_blocked_office_filename(&valid_name) {
        return Err(FsError::UnsupportedOfficeTarget {
            path: target_path.to_string_lossy().into_owned(),
        });
    }

    if overwrite && target_path.exists() {
        return atomic_replace_existing(&target_path, bytes, encoding, line_ending, None, true);
    }

    write_exclusive_file(dir, &target_path, bytes, encoding, line_ending)
        .map_err(|e| FsError::from_io(target_path.to_string_lossy().into_owned(), e))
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
    fn explicit_target_conflict_keep_both_and_verified_replace_guard() {
        let temp = TempDir::new().unwrap();
        let first = save_to_explicit_target(
            temp.path(),
            false,
            "月度汇总.sql",
            b"SELECT 1;",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::FailIfExists,
        )
        .unwrap();
        assert!(first.path.ends_with("月度汇总.sql"));

        // 1. 重名先返回现有身份指纹和顺延名
        let err = save_to_explicit_target(
            temp.path(),
            false,
            "月度汇总.sql",
            b"SELECT 2;",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::FailIfExists,
        )
        .unwrap_err();
        let existing_id = match err {
            FsError::AlreadyExistsWithIdentity {
                existing_identity,
                suggested_copy_name,
                ..
            } => {
                assert_eq!(suggested_copy_name, "月度汇总 (2).sql");
                *existing_identity.unwrap()
            }
            other => panic!("unexpected err: {other:?}"),
        };

        // 2. 选择保留两份生成顺延文件，原文件不动
        let copy = save_to_explicit_target(
            temp.path(),
            false,
            "月度汇总.sql",
            b"SELECT 2;",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::KeepBoth,
        )
        .unwrap();
        assert!(copy.path.ends_with("月度汇总 (2).sql"));
        assert_eq!(fs::read_to_string(&first.path).unwrap(), "SELECT 1;");

        // 3. 替换确认期间外部再次修改了原文件 → 必须阻断并保持外部版本完整
        fs::write(&first.path, b"SELECT 999; -- external edit").unwrap();
        let stale_err = save_to_explicit_target(
            temp.path(),
            false,
            "月度汇总.sql",
            b"SELECT 3;",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::ReplaceVerified {
                expected_identity: existing_id,
            },
        )
        .unwrap_err();
        assert_eq!(
            stale_err.code(),
            crate::FsErrorCode::TargetChangedDuringConfirmation
        );
        assert_eq!(
            fs::read_to_string(&first.path).unwrap(),
            "SELECT 999; -- external edit"
        );
    }

    #[test]
    fn rejects_saving_plain_text_as_office_docx_or_pdf() {
        let temp = TempDir::new().unwrap();
        let err = save_to_explicit_target(
            temp.path(),
            false,
            "伪装文档.docx",
            b"plain text",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::FailIfExists,
        )
        .unwrap_err();
        assert_eq!(err.code(), crate::FsErrorCode::UnsupportedOfficeTarget);
        assert!(!temp.path().join("伪装文档.docx").exists());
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
