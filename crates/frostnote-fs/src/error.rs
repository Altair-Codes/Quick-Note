use frostnote_core::CoreError;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::identity::FileIdentity;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FsErrorCode {
    DirectoryUnavailable,
    PermissionDenied,
    AlreadyExists,
    TargetChangedDuringConfirmation,
    ExternalConflict,
    EncodingUnrepresentable,
    UnsupportedOfficeTarget,
    UnsupportedFileFormat,
    DiskFull,
    InvalidPath,
    IoError,
    NotFound,
}

#[derive(Debug, Error)]
pub enum FsError {
    #[error("目标目录不存在或暂时不可用：{path}")]
    DirectoryUnavailable { path: String },

    #[error("没有写入权限：{path}")]
    PermissionDenied { path: String },

    #[error("目标位置已存在同名文件：{path}")]
    AlreadyExists { path: String },

    #[error("目标位置已存在同名文件：{path}")]
    AlreadyExistsWithIdentity {
        path: String,
        existing_identity: Option<Box<FileIdentity>>,
        suggested_copy_name: String,
    },

    #[error("确认替换期间目标文件已发生变化或不可读取，请重新确认：{path}")]
    TargetChangedDuringConfirmation {
        path: String,
        current_identity: Option<Box<FileIdentity>>,
    },

    #[error("磁盘文件已被其他程序修改：{path}")]
    ExternalConflict {
        path: String,
        disk_text: String,
        disk_hash: String,
    },

    #[error("暂不支持通过更改扩展名冒充转换办公文档格式：{path}")]
    UnsupportedOfficeTarget { path: String },

    #[error("{reason}")]
    UnsupportedFileFormat {
        path: String,
        kind: String,
        reason: String,
    },

    #[error("磁盘空间不足，无法写入：{path}")]
    DiskFull { path: String },

    #[error("文件不存在：{path}")]
    NotFound { path: String },

    #[error("{0}")]
    Core(#[from] CoreError),

    #[error("文件系统操作失败（{path}）：{source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
}

impl FsError {
    pub fn code(&self) -> FsErrorCode {
        match self {
            Self::DirectoryUnavailable { .. } => FsErrorCode::DirectoryUnavailable,
            Self::PermissionDenied { .. } => FsErrorCode::PermissionDenied,
            Self::AlreadyExists { .. } | Self::AlreadyExistsWithIdentity { .. } => {
                FsErrorCode::AlreadyExists
            }
            Self::TargetChangedDuringConfirmation { .. } => {
                FsErrorCode::TargetChangedDuringConfirmation
            }
            Self::ExternalConflict { .. } => FsErrorCode::ExternalConflict,
            Self::UnsupportedOfficeTarget { .. } => FsErrorCode::UnsupportedOfficeTarget,
            Self::UnsupportedFileFormat { .. } => FsErrorCode::UnsupportedFileFormat,
            Self::DiskFull { .. } => FsErrorCode::DiskFull,
            Self::NotFound { .. } => FsErrorCode::NotFound,
            Self::Core(CoreError::UnrepresentableEncoding { .. }) => {
                FsErrorCode::EncodingUnrepresentable
            }
            Self::Core(_) => FsErrorCode::InvalidPath,
            Self::Io { .. } => FsErrorCode::IoError,
        }
    }

    pub fn from_io(path: impl Into<String>, err: std::io::Error) -> Self {
        let path_s = path.into();
        match err.kind() {
            std::io::ErrorKind::PermissionDenied => Self::PermissionDenied { path: path_s },
            std::io::ErrorKind::NotFound => Self::NotFound { path: path_s },
            std::io::ErrorKind::AlreadyExists => Self::AlreadyExists { path: path_s },
            _ => {
                // 检查 ENOSPC (28 on Unix, 112 on Windows)
                if matches!(err.raw_os_error(), Some(28) | Some(112)) {
                    Self::DiskFull { path: path_s }
                } else {
                    Self::Io {
                        path: path_s,
                        source: err,
                    }
                }
            }
        }
    }
}
