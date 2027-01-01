pub mod atomic;
pub mod draft;
pub mod error;
pub mod format_guard;
pub mod identity;
pub mod image_asset;
pub mod large_file;
pub mod migration;
pub mod queue;
pub mod session;

pub use atomic::{
    atomic_replace_existing, create_exclusive_auto_named, create_exclusive_explicit,
    save_document_bytes, save_to_explicit_target, ExplicitConflictResolution, SaveOutcome,
};
pub use draft::{DraftRecord, DraftStore, DraftSummary};
pub use error::{FsError, FsErrorCode};
pub use format_guard::{
    detect_unsupported_file, extract_xml_declared_encoding, is_rtf_document,
    UnsupportedFileDetection,
};
pub use identity::{
    check_external_change, read_file_document, read_file_identity, ExternalChangeState,
    FileIdentity, LoadedDocument,
};
pub use image_asset::{
    detect_supported_image_format, read_document_relative_image, save_pasted_image_asset,
    save_pasted_image_asset_at, LoadedImageAsset, SavedImageAsset, SupportedImageFormat,
    DEFAULT_ASSETS_DIR_NAME, MAX_IMAGE_ASSET_BYTES,
};
pub use large_file::{
    inspect_file_size, read_large_file_chunk, search_large_file_stream, LargeFileChunk,
    LargeFileInspection, LargeFileMatch, LARGE_FILE_BYTES_THRESHOLD, LONG_LINE_BYTES_THRESHOLD,
};
pub use migration::{
    resolve_conflict_migration, run_startup_migration, ConflictMigrationAction,
    LegacySourceSummary, MigrationReport, MigrationStatus, LEGACY_BUNDLE_IDS,
};
pub use queue::DocumentWriteQueue;
pub use session::{SessionSnapshot, SessionStore, SessionTabState};
