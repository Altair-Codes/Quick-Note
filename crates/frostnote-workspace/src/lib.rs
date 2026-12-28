pub mod fuzzy;
pub mod git;
pub mod replace;
pub mod search;
pub mod symbols;
pub mod tree;

pub use fuzzy::{fuzzy_find_files, fuzzy_find_files_in_roots, FuzzyFileMatch};
pub use git::{
    detect_git_branch, find_git_repo_root, get_git_file_revision, get_git_file_statuses,
    GitDiffTarget,
};
pub use replace::{
    apply_replace_in_roots, list_replace_history, preview_replace_in_roots, restore_replace_batch,
    FileReplacePreview, ProjectReplacePreview, ReplaceApplyReport, ReplaceBatchSummary,
    ReplacePreviewLine, ReplaceRestoreReport,
};
pub use search::{
    matches_pattern_filters, search_in_project, search_in_roots, FileSearchGroup,
    ProjectSearchOptions, ProjectSearchResult, SearchLineMatch,
};
pub use symbols::{
    extract_symbols_from_text, find_definitions_in_roots, find_references_in_roots,
    index_workspace_symbols, language_capability_matrix, DocumentSymbol, LanguageCapability,
    ReferenceMatch, SymbolKind,
};
pub use tree::{
    create_directory_in_tree, list_directory_entries, list_directory_entries_with_excludes,
    rename_entry_in_tree, TreeEntry, WorkspaceError,
};
