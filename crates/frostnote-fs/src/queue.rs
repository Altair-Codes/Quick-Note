use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// 按文档 ID 串行化写入操作，确保连按 ⌘S 或保存中途继续输入时不会出现乱序落盘或重复建文件。
#[derive(Default)]
pub struct DocumentWriteQueue {
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl DocumentWriteQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn lock_for(&self, doc_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.locks.lock().unwrap_or_else(|e| e.into_inner());
        map.entry(doc_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    pub fn release_entry(&self, doc_id: &str) {
        let mut map = self.locks.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(lock) = map.get(doc_id) {
            if Arc::strong_count(lock) == 1 {
                map.remove(doc_id);
            }
        }
    }
}
