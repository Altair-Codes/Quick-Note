export type EncodingSpec =
  | 'utf8'
  | 'utf8_bom'
  | 'utf16_le'
  | 'utf16_be'
  | 'gb18030'
  | 'gbk'
  | 'windows1252'

export type LineEnding = 'lf' | 'crlf'

export type FirstSaveMode =
  | 'save_panel'
  | 'auto_name_direct'
  | 'prompt_file_name'
  | 'system_save_dialog'

export type MigrationStatus =
  | 'fresh_install'
  | 'migrated'
  | 'already_handled'
  | 'conflict_pending'
  | 'skipped_temp_fallback'
  | 'failed_retryable'

export interface LegacySourceSummary {
  bundleId: string
  path: string
  hasSettings: boolean
  hasSession: boolean
  draftCount: number
  replaceHistoryCount: number
}

export interface MigrationReport {
  status: MigrationStatus
  sourceBundleId: string | null
  sourceDir: string | null
  copiedFiles: number
  message: string | null
  conflictSource: LegacySourceSummary | null
}

export interface MigrationStatusResponse {
  report: MigrationReport
  settingsLoadWarning: string | null
}

export type ConflictMigrationAction = 'keep_new' | 'import_drafts_only' | 'import_overwrite'

export type ExplicitConflictResolution =
  | { mode: 'fail_if_exists' }
  | { mode: 'keep_both' }
  | { mode: 'replace_verified'; expected_identity: FileIdentity }

export interface SaveCandidateSuggestion {
  stem: string
  defaultDir: string
  isSystemDefaultDir: boolean
}

export type NamingRule = 'timestamp' | 'first_non_empty_line' | 'custom_template' | 'sequential'

export type AutoSaveMode =
  | { mode: 'off' }
  | { mode: 'after_delay'; delay_ms: number }
  | { mode: 'on_window_blur' }

export type StartupBehavior = 'restore_session' | 'new_blank_document'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ThemeOverride = 'inherit' | 'light' | 'dark'
export type ThemePresetId = 'classic' | 'paper-basalt' | 'moss-pine' | 'glacier-tide'
export type FavoriteSource = 'quick_extensions' | 'local'

export type LayoutMode = 'single' | 'cols-2' | 'rows-2' | 'grid-2x2'
export type DiffBaseMode = 'disk' | 'git_index' | 'git_head'
export type GitDiffTarget = 'index' | 'head'

export interface LanguageViewOverride {
  wordWrap?: boolean | null
  lineNumbers?: boolean | null
  minimap?: boolean | null
  tabSize?: number | null
}

export interface AppearanceSettings {
  globalTheme: ThemePreference
  themePreset: ThemePresetId
  plainTextTheme: ThemeOverride
  codeTheme: ThemeOverride
  plainTextFontSize: number
  codeFontSize: number
  lineHeight: number
  plainTextWordWrap: boolean
  plainTextLineNumbers: boolean
  plainTextMinimap: boolean
  codeWordWrap: boolean
  codeLineNumbers: boolean
  codeMinimap: boolean
  tabSize: number
  languageOverrides: Record<string, LanguageViewOverride>
}

export interface CustomThemeColors {
  accent: string | null
  lightCanvas: string | null
  darkCanvas: string | null
  lightText: string | null
  darkText: string | null
}

export interface SnippetItem {
  id: string
  prefix: string
  label: string
  language: string
  body: string
}

export interface FavoriteFolder {
  id: string
  displayName: string
  path: string
  source: FavoriteSource
}

export interface QuickExtSettings {
  showFavoriteFolders: boolean
  importedFavorites: FavoriteFolder[]
  localFavorites: FavoriteFolder[]
  lastImportedAt: string | null
}

export interface AppSettings {
  schemaVersion: number
  defaultSaveDir: string | null
  firstSaveMode: FirstSaveMode
  alwaysShowSavePanel: boolean
  legacyFirstSaveMode: FirstSaveMode | null
  savePanelUpgradeNoticePending: boolean
  namingRule: NamingRule
  namingPrefix: string
  namingDateFormat: string
  defaultFormatId: string | null
  defaultExtension: string
  defaultEncoding: EncodingSpec
  defaultLineEnding: LineEnding
  keepDrafts: boolean
  autoSaveBoundFiles: AutoSaveMode
  startupBehavior: StartupBehavior
  appearance: AppearanceSettings
  quickExtensions: QuickExtSettings
  keymapOverrides: Record<string, string>
  sidebarUserPreference: boolean | null
  sidebarWidth: number
  recentFiles: string[]
  recentFolders: string[]
  customTheme: CustomThemeColors
  excludePatterns: string[]
  spellCheckEnabled: boolean
  spellUserDictionary: string[]
  userSnippets: SnippetItem[]
  autoCheckUpdates: boolean
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready_to_install'
  | 'installing'
  | 'failed'

export interface UpdateStateSnapshot {
  phase: UpdatePhase
  currentVersion: string
  currentPlatform: string
  currentArch: string
  manifestUrl: string
  releasesUrl: string
  lastCheckedAtMs: number | null
  availableVersion: string | null
  availableTag: string | null
  publishedAt: string | null
  releaseNotes: string | null
  releaseUrl: string | null
  assetSizeBytes: number | null
  downloadProgress: number
  downloadedBytes: number
  totalBytes: number
  errorMessage: string | null
}

export interface AppEnvironmentInfo {
  appName: string
  displayNameZh: string
  version: string
  platform: 'macos' | 'windows' | 'linux' | string
  fileManagerName: string
  documentsDir: string
  systemDefaultSaveDir: string
  appDataDir: string
}

export interface FileIdentity {
  path: string
  byteLen: number
  modifiedMs: number
  blake3Hash: string
  unixDev: number | null
  unixIno: number | null
}

export interface LoadedDocument {
  path: string
  text: string
  encoding: EncodingSpec
  lineEnding: LineEnding
  hadReplacement: boolean
  hasMixedLineEndings: boolean
  xmlDeclaredEncoding: string | null
  isRtfSource: boolean
  identity: FileIdentity
}

export interface SaveOrigin {
  boundPath: string | null
  overrideSaveDir: string | null
  treeTargetDir: string | null
}

export interface SaveOutcome {
  path: string
  identity: FileIdentity
  encoding: EncodingSpec
  lineEnding: LineEnding
}

export interface SavedImageAsset {
  absolutePath: string
  relativePath: string
  filename: string
  mimeType: string
  byteLen: number
}

export interface LoadedImageAsset {
  mimeType: string
  bytes: number[]
  byteLen: number
}

export interface SaveDocumentResponse {
  outcome: SaveOutcome
  savedRevision: number
}

export interface IpcError {
  code: string
  message: string
  conflictDiskText?: string | null
  conflictDiskHash?: string | null
  existingIdentity?: FileIdentity | null
  suggestedCopyName?: string | null
  targetPath?: string | null
}

export interface DraftRecord {
  docId: string
  title: string
  boundPath: string | null
  overrideSaveDir: string | null
  treeTargetDir: string | null
  content: string
  encoding: EncodingSpec
  lineEnding: LineEnding
  languageId: string
  revision: number
  baseDiskHash: string | null
  updatedAtMs: number
}

export interface DraftSummary {
  docId: string
  title: string
  boundPath: string | null
  languageId: string
  preview: string
  updatedAtMs: number
  charCount: number
}

export interface SessionTabState {
  docId: string
  title: string
  boundPath: string | null
  overrideSaveDir: string | null
  treeTargetDir: string | null
  languageId: string
  pinned: boolean
  cursorLine: number
  cursorColumn: number
  scrollTop: number
  bookmarks?: number[]
}

export interface SessionSnapshot {
  schemaVersion: number
  tabs: SessionTabState[]
  activeDocId: string | null
  secondaryDocId: string | null
  splitOpen: boolean
  sidebarOpen: boolean
  workspaceRoot: string | null
  workspaceRoots?: string[]
  layoutMode?: LayoutMode | string
  paneDocIds?: Array<string | null>
}

export interface TreeEntry {
  name: string
  path: string
  isDir: boolean
  extension: string | null
}

export interface FuzzyFileMatch {
  path: string
  relativePath: string
  name: string
  score: number
}

export interface SearchLineMatch {
  lineNumber: number
  column: number
  matchLen: number
  lineText: string
}

export interface FileSearchGroup {
  path: string
  relativePath: string
  matches: SearchLineMatch[]
}

export interface ProjectSearchResult {
  groups: FileSearchGroup[]
  totalMatches: number
  truncated: boolean
  cancelled: boolean
}

export interface ReplacePreviewLine {
  lineNumber: number
  beforeLine: string
  afterLine: string
}

export interface FileReplacePreview {
  path: string
  relativePath: string
  replacementCount: number
  lines: ReplacePreviewLine[]
}

export interface ProjectReplacePreview {
  files: FileReplacePreview[]
  totalReplacements: number
  truncated: boolean
}

export interface ReplaceApplyReport {
  batchId: string
  filesModified: string[]
  totalReplacements: number
  failedFiles: string[]
}

export interface ReplaceBatchSummary {
  batchId: string
  query: string
  replaceWith: string
  createdAtMs: number
  fileCount: number
  totalReplacements: number
  restored: boolean
}

export interface ReplaceRestoreReport {
  batchId: string
  restoredFiles: string[]
  failedFiles: string[]
}

export type DiffHunkKind = 'added' | 'modified' | 'deleted'

export interface DiffHunk {
  id: number
  kind: DiffHunkKind
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  oldLines: string[]
  newLines: string[]
}

export type SymbolKind =
  | 'function'
  | 'class'
  | 'struct'
  | 'interface'
  | 'enum'
  | 'trait'
  | 'type_alias'
  | 'constant'
  | 'heading'
  | 'selector'
  | 'table'
  | 'module'

export interface DocumentSymbol {
  name: string
  kind: SymbolKind
  detail: string
  lineNumber: number
  column: number
  path: string
  relativePath: string
}

export interface ReferenceMatch {
  path: string
  relativePath: string
  lineNumber: number
  column: number
  lineText: string
  isDefinition: boolean
}

export interface LanguageCapability {
  languageId: string
  label: string
  highlight: string
  completion: string
  definition: string
  references: string
}

export interface LargeFileInspection {
  path: string
  totalBytes: number
  maxSampledLineBytes: number
  recommendChunkedPreview: boolean
  reason: string | null
  unsupportedKind: string | null
  unsupportedReason: string | null
}

export interface LargeFileChunk {
  path: string
  startOffset: number
  endOffset: number
  totalBytes: number
  text: string
}

export interface LargeFileMatch {
  byteOffset: number
  preview: string
}

export interface QuickExtPreviewEntry {
  folder: FavoriteFolder
  exists: boolean
}

export interface QuickExtFilePreviewResponse {
  items: QuickExtPreviewEntry[]
  skippedCount: number
}

export interface QuickExtCompanionStatus {
  installed: boolean
  appPath: string | null
  version: string | null
  bundleId: string
  configPath: string | null
  favoriteCount: number
  releasesUrl: string
}

export type ExternalChangeState =
  | { status: 'unchanged' }
  | { status: 'deleted' }
  | {
      status: 'modified'
      diskText: string
      encoding: EncodingSpec
      lineEnding: LineEnding
      identity: FileIdentity
    }

export type DocumentSaveStatus = 'idle' | 'draft_saved' | 'saving' | 'saved' | 'error'

export interface ExternalConflictInfo {
  diskText: string
  diskHash: string
  encoding: EncodingSpec
  lineEnding: LineEnding
}

export interface EditorDocument {
  docId: string
  title: string
  userSetTitle: boolean
  preferredFormatId: string | null
  boundPath: string | null
  overrideSaveDir: string | null
  treeTargetDir: string | null
  content: string
  diskBaseText: string | null
  diffBaseMode: DiffBaseMode
  diffBaseText: string | null
  encoding: EncodingSpec
  lineEnding: LineEnding
  languageId: string
  revision: number
  savedRevision: number
  draftSavedRevision: number | null
  saveStatus: DocumentSaveStatus
  saveError: string | null
  saveErrorCode: string | null
  identity: FileIdentity | null
  pinned: boolean
  bookmarks: number[]
  cursorLine: number
  cursorColumn: number
  scrollTop: number
  selectionCount: number
  selectedCharCount: number
  wordCount: number
  charCount: number
  isLargeFilePreview: boolean
  largeFileReason: string | null
  largeFileTotalBytes: number
  externalConflict: ExternalConflictInfo | null
  hadEncodingReplacement: boolean
  hasMixedLineEndings: boolean
  xmlDeclaredEncoding: string | null
  isRtfSource: boolean
}
