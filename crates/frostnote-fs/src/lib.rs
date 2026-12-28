pub mod atomic;
pub mod draft;
pub mod error;
pub mod identity;
pub mod large_file;
pub mod queue;
pub mod session;

pub use atomic::{
    atomic_replace_existing, create_exclusive_auto_named, create_exclusive_explicit,
    save_document_bytes, SaveOutcome,
};
pub use draft::{DraftRecord, DraftStore, DraftSummary};
pub use error::{FsError, FsErrorCode};
pub use identity::{
    check_external_change, read_file_document, ExternalChangeState, FileIdentity, LoadedDocument,
};
pub use large_file::{
    inspect_file_size, read_large_file_chunk, search_large_file_stream, LargeFileChunk,
    LargeFileInspection, LargeFileMatch, LARGE_FILE_BYTES_THRESHOLD, LONG_LINE_BYTES_THRESHOLD,
};
pub use queue::DocumentWriteQueue;
pub use session::{SessionSnapshot, SessionStore, SessionTabState};
