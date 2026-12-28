use std::fs;
use std::path::{Path, PathBuf};

use frostnote_core::{EncodingSpec, LineEnding};
use serde::{Deserialize, Serialize};

use crate::atomic::atomic_replace_existing;
use crate::error::FsError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTabState {
    pub doc_id: String,
    pub title: String,
    pub bound_path: Option<String>,
    pub override_save_dir: Option<String>,
    pub tree_target_dir: Option<String>,
    pub language_id: String,
    pub pinned: bool,
    pub cursor_line: u32,
    pub cursor_column: u32,
    pub scroll_top: u32,
    #[serde(default)]
    pub bookmarks: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub schema_version: u32,
    pub tabs: Vec<SessionTabState>,
    pub active_doc_id: Option<String>,
    pub secondary_doc_id: Option<String>,
    pub split_open: bool,
    pub sidebar_open: bool,
    pub workspace_root: Option<String>,
    #[serde(default)]
    pub workspace_roots: Vec<String>,
    #[serde(default)]
    pub layout_mode: String,
    #[serde(default)]
    pub pane_doc_ids: Vec<Option<String>>,
}

pub struct SessionStore {
    file_path: PathBuf,
}

impl SessionStore {
    pub fn new(file_path: impl AsRef<Path>) -> Self {
        Self {
            file_path: file_path.as_ref().to_path_buf(),
        }
    }

    pub fn load(&self) -> Result<Option<SessionSnapshot>, FsError> {
        if !self.file_path.exists() {
            return Ok(None);
        }
        let bytes = fs::read(&self.file_path)
            .map_err(|e| FsError::from_io(self.file_path.to_string_lossy().into_owned(), e))?;
        let snap: SessionSnapshot = serde_json::from_slice(&bytes).map_err(|e| FsError::Io {
            path: self.file_path.to_string_lossy().into_owned(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, e),
        })?;
        Ok(Some(snap))
    }

    pub fn save(&self, mut snapshot: SessionSnapshot) -> Result<(), FsError> {
        snapshot.schema_version = 1;
        if let Some(parent) = self.file_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| FsError::from_io(parent.to_string_lossy().into_owned(), e))?;
        }
        let json = serde_json::to_vec_pretty(&snapshot).map_err(|e| FsError::Io {
            path: self.file_path.to_string_lossy().into_owned(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, e),
        })?;
        atomic_replace_existing(
            &self.file_path,
            &json,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        )?;
        Ok(())
    }
}
