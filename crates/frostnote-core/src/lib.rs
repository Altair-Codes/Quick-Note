pub mod config;
pub mod diff;
pub mod encoding;
pub mod error;
pub mod naming;
pub mod quick_ext;
pub mod save_policy;
pub mod updater;

pub use config::{
    exact_filename_for_format_id, infer_format_id_from_extension, AppSettings, AutoSaveMode,
    CustomThemeColors, FavoriteFolder, FavoriteSource, FirstSaveMode, LanguageViewOverride,
    NamingRule, QuickExtSettings, SnippetItem, StartupBehavior, ThemeOverride, ThemePreference,
    CURRENT_SETTINGS_SCHEMA_VERSION, DEFAULT_SIDEBAR_WIDTH,
};
pub use diff::{compute_line_diff, revert_single_hunk, DiffHunk, DiffHunkKind};
pub use encoding::{
    decode_bytes, detect_line_ending_details, encode_text_strict, DecodedText, EncodingSpec,
    LineEnding,
};
pub use error::CoreError;
pub use naming::{
    candidate_with_counter, generate_auto_filename, generate_auto_filename_with_ext,
    generate_candidate_stem, is_blocked_office_filename, normalize_extension,
    preview_next_save_path, sanitize_filename_stem, split_filename_stem_and_ext,
    suggest_non_conflicting_name, validate_explicit_filename, GeneratedFilename,
    BLOCKED_OFFICE_EXTENSIONS, COMPOUND_EXTENSIONS,
};
pub use quick_ext::{parse_quick_ext_favorites_json, QuickExtImportPreview};
pub use save_policy::{resolve_save_target, SaveOrigin, SaveTargetDecision, UnboundDirSource};
pub use updater::{
    is_allowed_https_url, is_newer_version, parse_semver, select_platform_asset,
    validate_manifest_basics, verify_sha256_hex_eq, UpdateAsset, UpdateManifest,
    ALLOWED_HTTPS_HOSTS, DEFAULT_RELEASES_URL, DEFAULT_UPDATE_MANIFEST_URL,
    SUPPORTED_UPDATE_SCHEMA_VERSION, UPDATE_BUNDLE_IDENTIFIER, UPDATE_REPO_NAME, UPDATE_REPO_OWNER,
};
