use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use frostnote_core::{validate_explicit_filename, EncodingSpec, LineEnding};
use serde::{Deserialize, Serialize};

use crate::atomic::atomic_replace_existing;
use crate::error::FsError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftRecord {
    pub doc_id: String,
    pub title: String,
    pub bound_path: Option<String>,
    pub override_save_dir: Option<String>,
    pub tree_target_dir: Option<String>,
    pub content: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub language_id: String,
    pub revision: u64,
    pub base_disk_hash: Option<String>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSummary {
    pub doc_id: String,
    pub title: String,
    pub bound_path: Option<String>,
    pub language_id: String,
    pub preview: String,
    pub updated_at_ms: i64,
    pub char_count: usize,
}

pub struct DraftStore {
    root_dir: PathBuf,
}

impl DraftStore {
    pub fn new(root_dir: impl AsRef<Path>) -> Self {
        Self {
            root_dir: root_dir.as_ref().to_path_buf(),
        }
    }

    fn draft_file_path(&self, doc_id: &str) -> Result<PathBuf, FsError> {
        let safe_id = validate_explicit_filename(doc_id)?;
        Ok(self.root_dir.join(format!("{safe_id}.json")))
    }

    pub fn save_draft(&self, mut record: DraftRecord) -> Result<(), FsError> {
        fs::create_dir_all(&self.root_dir)
            .map_err(|e| FsError::from_io(self.root_dir.to_string_lossy().into_owned(), e))?;
        if record.updated_at_ms == 0 {
            record.updated_at_ms = Utc::now().timestamp_millis();
        }
        let target = self.draft_file_path(&record.doc_id)?;
        let json = serde_json::to_vec(&record).map_err(|e| FsError::Io {
            path: target.to_string_lossy().into_owned(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, e),
        })?;
        atomic_replace_existing(
            &target,
            &json,
            EncodingSpec::Utf8,
            LineEnding::Lf,
            None,
            true,
        )?;
        Ok(())
    }

    pub fn load_draft(&self, doc_id: &str) -> Result<Option<DraftRecord>, FsError> {
        let target = self.draft_file_path(doc_id)?;
        if !target.exists() {
            return Ok(None);
        }
        let bytes = fs::read(&target)
            .map_err(|e| FsError::from_io(target.to_string_lossy().into_owned(), e))?;
        let rec: DraftRecord = serde_json::from_slice(&bytes).map_err(|e| FsError::Io {
            path: target.to_string_lossy().into_owned(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, e),
        })?;
        Ok(Some(rec))
    }

    pub fn remove_draft(&self, doc_id: &str) -> Result<(), FsError> {
        let target = self.draft_file_path(doc_id)?;
        match fs::remove_file(&target) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(FsError::from_io(target.to_string_lossy().into_owned(), e)),
        }
    }

    pub fn list_all_drafts(&self) -> Result<Vec<DraftRecord>, FsError> {
        if !self.root_dir.exists() {
            return Ok(Vec::new());
        }
        let mut records = Vec::new();
        let entries = fs::read_dir(&self.root_dir)
            .map_err(|e| FsError::from_io(self.root_dir.to_string_lossy().into_owned(), e))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            if let Ok(bytes) = fs::read(&path) {
                if let Ok(rec) = serde_json::from_slice::<DraftRecord>(&bytes) {
                    records.push(rec);
                }
            }
        }
        records.sort_by_key(|a| std::cmp::Reverse(a.updated_at_ms));
        Ok(records)
    }

    pub fn list_summaries(&self) -> Result<Vec<DraftSummary>, FsError> {
        let all = self.list_all_drafts()?;
        Ok(all
            .into_iter()
            .map(|r| {
                let preview = r
                    .content
                    .lines()
                    .find(|l| !l.trim().is_empty())
                    .unwrap_or("")
                    .chars()
                    .take(80)
                    .collect();
                DraftSummary {
                    doc_id: r.doc_id,
                    title: r.title,
                    bound_path: r.bound_path,
                    language_id: r.language_id,
                    preview,
                    updated_at_ms: r.updated_at_ms,
                    char_count: r.content.chars().count(),
                }
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn save_recover_and_discard_draft_lifecycle() {
        let tmp = TempDir::new().unwrap();
        let store = DraftStore::new(tmp.path());

        let record = DraftRecord {
            doc_id: "doc-abc".into(),
            title: "未命名.txt".into(),
            bound_path: None,
            override_save_dir: Some("/tmp/notes".into()),
            tree_target_dir: None,
            content: "第一行内容\n第二行内容".into(),
            encoding: EncodingSpec::Utf8,
            line_ending: LineEnding::Lf,
            language_id: "plaintext".into(),
            revision: 3,
            base_disk_hash: None,
            updated_at_ms: 1700000000000,
        };
        store.save_draft(record.clone()).unwrap();

        let loaded = store.load_draft("doc-abc").unwrap().unwrap();
        assert_eq!(loaded, record);

        // 明确放弃草稿后不可复活
        store.remove_draft("doc-abc").unwrap();
        assert!(store.load_draft("doc-abc").unwrap().is_none());
        assert!(store.list_all_drafts().unwrap().is_empty());
    }
}
