pub mod config;
pub mod diff;
pub mod encoding;
pub mod error;
pub mod naming;
pub mod quick_ext;
pub mod save_policy;

pub use config::{
    AppSettings, AutoSaveMode, CustomThemeColors, FavoriteFolder, FavoriteSource, FirstSaveMode,
    LanguageViewOverride, NamingRule, QuickExtSettings, SnippetItem, StartupBehavior,
    ThemeOverride, ThemePreference,
};
pub use diff::{compute_line_diff, revert_single_hunk, DiffHunk, DiffHunkKind};
pub use encoding::{decode_bytes, encode_text_strict, DecodedText, EncodingSpec, LineEnding};
pub use error::CoreError;
pub use naming::{
    candidate_with_counter, generate_auto_filename, normalize_extension, preview_next_save_path,
    sanitize_filename_stem, validate_explicit_filename, GeneratedFilename,
};
pub use quick_ext::{parse_quick_ext_favorites_json, QuickExtImportPreview};
pub use save_policy::{resolve_save_target, SaveOrigin, SaveTargetDecision, UnboundDirSource};
