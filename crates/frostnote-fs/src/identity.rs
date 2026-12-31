use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use frostnote_core::{decode_bytes, EncodingSpec, LineEnding};
use serde::{Deserialize, Serialize};

use crate::error::FsError;
use crate::format_guard::{
    detect_unsupported_file, extract_xml_declared_encoding, is_rtf_document,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileIdentity {
    pub path: String,
    pub byte_len: u64,
    pub modified_ms: u64,
    pub blake3_hash: String,
    pub unix_dev: Option<u64>,
    pub unix_ino: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedDocument {
    pub path: String,
    pub text: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub had_replacement: bool,
    pub has_mixed_line_endings: bool,
    pub xml_declared_encoding: Option<String>,
    pub is_rtf_source: bool,
    pub identity: FileIdentity,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum ExternalChangeState {
    Unchanged,
    Deleted,
    Modified {
        disk_text: String,
        encoding: EncodingSpec,
        line_ending: LineEnding,
        identity: FileIdentity,
    },
}

pub fn compute_identity_from_bytes(path: &Path, meta: &fs::Metadata, bytes: &[u8]) -> FileIdentity {
    let canonical: PathBuf = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let hash = blake3::hash(bytes).to_hex().to_string();

    #[cfg(unix)]
    let (unix_dev, unix_ino) = {
        use std::os::unix::fs::MetadataExt;
        (Some(meta.dev()), Some(meta.ino()))
    };
    #[cfg(not(unix))]
    let (unix_dev, unix_ino) = (None, None);

    FileIdentity {
        path: canonical.to_string_lossy().into_owned(),
        byte_len: bytes.len() as u64,
        modified_ms,
        blake3_hash: hash,
        unix_dev,
        unix_ino,
    }
}

pub fn read_file_identity(path: &Path) -> Result<FileIdentity, FsError> {
    let path_str = path.to_string_lossy().into_owned();
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&path_str, e))?;
    let bytes = fs::read(path).map_err(|e| FsError::from_io(&path_str, e))?;
    Ok(compute_identity_from_bytes(path, &meta, &bytes))
}

pub fn read_file_document(
    path: &Path,
    forced_encoding: Option<EncodingSpec>,
) -> Result<LoadedDocument, FsError> {
    let path_str = path.to_string_lossy().into_owned();
    let meta = fs::metadata(path).map_err(|e| FsError::from_io(&path_str, e))?;
    let bytes = fs::read(path).map_err(|e| FsError::from_io(&path_str, e))?;

    if let Some(unsupported) = detect_unsupported_file(path, &bytes[..bytes.len().min(8192)]) {
        return Err(FsError::UnsupportedFileFormat {
            path: path_str,
            kind: unsupported.kind,
            reason: unsupported.reason,
        });
    }

    let identity = compute_identity_from_bytes(path, &meta, &bytes);
    let decoded = decode_bytes(&bytes, forced_encoding);
    let xml_declared_encoding = extract_xml_declared_encoding(&decoded.text);
    let is_rtf_source = is_rtf_document(path, &decoded.text);

    Ok(LoadedDocument {
        path: path_str,
        text: decoded.text,
        encoding: decoded.encoding,
        line_ending: decoded.line_ending,
        had_replacement: decoded.had_replacement,
        has_mixed_line_endings: decoded.has_mixed_line_endings,
        xml_declared_encoding,
        is_rtf_source,
        identity,
    })
}

pub fn check_external_change(
    path: &Path,
    expected: &FileIdentity,
    forced_encoding: Option<EncodingSpec>,
) -> Result<ExternalChangeState, FsError> {
    let path_str = path.to_string_lossy().into_owned();
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(ExternalChangeState::Deleted);
        }
        Err(e) => return Err(FsError::from_io(&path_str, e)),
    };

    let bytes = fs::read(path).map_err(|e| FsError::from_io(&path_str, e))?;
    let current = compute_identity_from_bytes(path, &meta, &bytes);

    if current.blake3_hash == expected.blake3_hash {
        return Ok(ExternalChangeState::Unchanged);
    }

    let decoded = decode_bytes(&bytes, forced_encoding);
    Ok(ExternalChangeState::Modified {
        disk_text: decoded.text,
        encoding: decoded.encoding,
        line_ending: decoded.line_ending,
        identity: current,
    })
}
