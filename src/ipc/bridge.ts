import { invoke } from '@tauri-apps/api/core'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import type {
  AppEnvironmentInfo,
  AppSettings,
  ConflictMigrationAction,
  DiffHunk,
  DocumentSymbol,
  DraftRecord,
  DraftSummary,
  EncodingSpec,
  ExplicitConflictResolution,
  ExternalChangeState,
  FileIdentity,
  FuzzyFileMatch,
  GitDiffTarget,
  IpcError,
  LanguageCapability,
  LargeFileChunk,
  LargeFileInspection,
  LargeFileMatch,
  LineEnding,
  LoadedDocument,
  LoadedImageAsset,
  MigrationStatusResponse,
  ProjectReplacePreview,
  ProjectSearchResult,
  QuickExtCompanionStatus,
  QuickExtFilePreviewResponse,
  ReferenceMatch,
  ReplaceApplyReport,
  ReplaceBatchSummary,
  ReplaceRestoreReport,
  SaveCandidateSuggestion,
  SaveDocumentResponse,
  SaveOrigin,
  SaveOutcome,
  SavedImageAsset,
  SessionSnapshot,
  TreeEntry,
  UpdateStateSnapshot,
} from '../types/models'

export function parseIpcError(err: unknown): IpcError {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err) {
    return err as IpcError
  }
  if (typeof err === 'string') {
    try {
      const parsed = JSON.parse(err)
      if (parsed && typeof parsed === 'object' && 'message' in parsed) {
        return parsed as IpcError
      }
    } catch {
      // plain string error
    }
    return { code: 'unknown', message: err }
  }
  if (err instanceof Error) {
    return { code: 'unknown', message: err.message }
  }
  return { code: 'unknown', message: '发生未知错误' }
}

export const ipc = {
  getAppInfo: () => invoke<AppEnvironmentInfo>('get_app_info'),
  getMigrationStatus: () => invoke<MigrationStatusResponse>('get_migration_status'),
  resolveLegacyMigration: (action: ConflictMigrationAction) =>
    invoke<MigrationStatusResponse>('resolve_legacy_migration', { action }),
  loadSettings: () => invoke<AppSettings>('load_settings'),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>('save_settings', { settings }),
  previewNextPath: (settings: AppSettings) => invoke<string>('preview_next_path', { settings }),
  suggestSaveCandidate: (content: string) =>
    invoke<SaveCandidateSuggestion>('suggest_save_candidate', { content }),
  openSettingsWindow: (tab?: 'general' | 'save' | 'appearance' | 'keymap') =>
    invoke<void>('open_settings_window', { tab: tab ?? null }),
  openNewWindow: () => invoke<string>('open_new_window'),

  getUpdateState: () => invoke<UpdateStateSnapshot>('get_update_state'),
  checkForUpdates: (silent = false) => invoke<UpdateStateSnapshot>('check_for_updates', { silent }),
  downloadAndPrepareUpdate: () => invoke<UpdateStateSnapshot>('download_and_prepare_update'),
  requestUpdateRelaunch: () => invoke<void>('request_update_relaunch'),
  applyPreparedUpdateAndRelaunch: () => invoke<void>('apply_prepared_update_and_relaunch'),
  openReleasesPage: (url?: string | null) =>
    invoke<void>('open_releases_page', { url: url ?? null }),

  inspectFile: (path: string) => invoke<LargeFileInspection>('inspect_file', { path }),
  openFile: (path: string, forcedEncoding: EncodingSpec | null = null) =>
    invoke<LoadedDocument>('open_file', { path, forcedEncoding }),
  openWithSystemApp: (path: string) => invoke<void>('open_with_system_app', { path }),
  readLargeFileChunk: (path: string, byteOffset: number, maxBytes: number) =>
    invoke<LargeFileChunk>('read_large_file_chunk_cmd', { path, byteOffset, maxBytes }),
  searchLargeFile: (path: string, query: string, caseSensitive: boolean, maxMatches = 200) =>
    invoke<LargeFileMatch[]>('search_large_file_cmd', {
      path,
      query,
      caseSensitive,
      maxMatches,
    }),

  saveDocument: (req: {
    docId: string
    origin: SaveOrigin
    text: string
    encoding: EncodingSpec
    lineEnding: LineEnding
    revision: number
    explicitFilename?: string | null
    overwriteExplicit?: boolean
    expectedIdentity?: FileIdentity | null
    forceOverwrite?: boolean
  }) =>
    invoke<SaveDocumentResponse>('save_document', {
      req: {
        docId: req.docId,
        origin: req.origin,
        text: req.text,
        encoding: req.encoding,
        lineEnding: req.lineEnding,
        revision: req.revision,
        explicitFilename: req.explicitFilename ?? null,
        overwriteExplicit: req.overwriteExplicit ?? false,
        expectedIdentity: req.expectedIdentity ?? null,
        forceOverwrite: req.forceOverwrite ?? false,
      },
    }),

  saveToTarget: (req: {
    docId: string
    targetDir: string
    filename: string
    useSystemDefaultDir: boolean
    text: string
    encoding: EncodingSpec
    lineEnding: LineEnding
    revision: number
    conflictResolution: ExplicitConflictResolution
    currentBoundPath?: string | null
    expectedBoundIdentity?: FileIdentity | null
    forceOverwriteBound?: boolean
    consumeSequenceCounter?: boolean
  }) =>
    invoke<SaveDocumentResponse>('save_to_target', {
      req: {
        docId: req.docId,
        targetDir: req.targetDir,
        filename: req.filename,
        useSystemDefaultDir: req.useSystemDefaultDir,
        text: req.text,
        encoding: req.encoding,
        lineEnding: req.lineEnding,
        revision: req.revision,
        conflictResolution: req.conflictResolution,
        currentBoundPath: req.currentBoundPath ?? null,
        expectedBoundIdentity: req.expectedBoundIdentity ?? null,
        forceOverwriteBound: req.forceOverwriteBound ?? false,
        consumeSequenceCounter: req.consumeSequenceCounter ?? false,
      },
    }),

  saveDocumentAs: (req: {
    docId: string
    targetPath: string
    text: string
    encoding: EncodingSpec
    lineEnding: LineEnding
    revision: number
    conflictResolution?: ExplicitConflictResolution | null
    boundPath?: string | null
    expectedBoundIdentity?: FileIdentity | null
    forceOverwrite?: boolean
  }) =>
    invoke<SaveDocumentResponse>('save_document_as', {
      req: {
        docId: req.docId,
        targetPath: req.targetPath,
        text: req.text,
        encoding: req.encoding,
        lineEnding: req.lineEnding,
        revision: req.revision,
        conflictResolution: req.conflictResolution ?? null,
        boundPath: req.boundPath ?? null,
        expectedBoundIdentity: req.expectedBoundIdentity ?? null,
        forceOverwrite: req.forceOverwrite ?? false,
      },
    }),

  savePastedImage: (documentPath: string, bytes: Uint8Array, filenamePrefix?: string | null) =>
    invoke<SavedImageAsset>('save_pasted_image', {
      documentPath,
      bytes: Array.from(bytes),
      filenamePrefix: filenamePrefix ?? null,
    }),

  readMarkdownRelativeImage: (documentPath: string, relativeSrc: string) =>
    invoke<LoadedImageAsset>('read_markdown_relative_image', {
      documentPath,
      relativeSrc,
    }),

  checkExternalChange: (
    path: string,
    expectedIdentity: FileIdentity,
    forcedEncoding: EncodingSpec | null = null,
  ) =>
    invoke<ExternalChangeState>('check_document_external_change', {
      path,
      expectedIdentity,
      forcedEncoding,
    }),

  saveDraft: (record: DraftRecord) => invoke<void>('save_draft', { record }),
  loadDraft: (docId: string) => invoke<DraftRecord | null>('load_draft', { docId }),
  removeDraft: (docId: string) => invoke<void>('remove_draft', { docId }),
  listDrafts: () => invoke<DraftSummary[]>('list_drafts'),

  loadSession: () => invoke<SessionSnapshot | null>('load_session'),
  saveSession: (snapshot: SessionSnapshot) => invoke<void>('save_session', { snapshot }),

  consumePendingOpenPaths: () => invoke<string[]>('consume_pending_open_paths'),
  confirmAppExit: () => invoke<void>('confirm_app_exit'),

  listDirectory: (dir: string, showIgnored = false, excludes: string[] = []) =>
    invoke<TreeEntry[]>('list_directory_with_excludes', { dir, showIgnored, excludes }),
  createTreeFile: (parentDir: string, filename: string) =>
    invoke<SaveOutcome>('create_tree_file', { parentDir, filename }),
  createTreeFolder: (parentDir: string, folderName: string) =>
    invoke<string>('create_tree_folder', { parentDir, folderName }),
  renameTreeEntry: (oldPath: string, newName: string) =>
    invoke<string>('rename_tree_entry', { oldPath, newName }),
  deleteTreeEntry: (targetPath: string) => invoke<void>('delete_tree_entry', { targetPath }),

  fuzzyFindWorkspaceFiles: (
    roots: string[],
    query: string,
    limit = 80,
    excludes: string[] = [],
  ) => invoke<FuzzyFileMatch[]>('fuzzy_find_workspace_files', { roots, query, limit, excludes }),

  searchWorkspaceText: (
    roots: string[],
    options: {
      query: string
      caseSensitive: boolean
      useRegex: boolean
      maxTotalMatches?: number
      includePatterns?: string[]
      excludePatterns?: string[]
    },
  ) =>
    invoke<ProjectSearchResult>('search_workspace_text', {
      roots,
      options: {
        query: options.query,
        caseSensitive: options.caseSensitive,
        useRegex: options.useRegex,
        maxTotalMatches: options.maxTotalMatches ?? 500,
        includePatterns: options.includePatterns ?? [],
        excludePatterns: options.excludePatterns ?? [],
      },
    }),

  previewProjectReplace: (
    roots: string[],
    options: {
      query: string
      caseSensitive: boolean
      useRegex: boolean
      includePatterns?: string[]
      excludePatterns?: string[]
    },
    replaceWith: string,
  ) =>
    invoke<ProjectReplacePreview>('preview_project_replace', {
      roots,
      options: {
        query: options.query,
        caseSensitive: options.caseSensitive,
        useRegex: options.useRegex,
        maxTotalMatches: 1000,
        includePatterns: options.includePatterns ?? [],
        excludePatterns: options.excludePatterns ?? [],
      },
      replaceWith,
    }),

  applyProjectReplace: (
    roots: string[],
    options: {
      query: string
      caseSensitive: boolean
      useRegex: boolean
      includePatterns?: string[]
      excludePatterns?: string[]
    },
    replaceWith: string,
    selectedPaths: string[] | null = null,
  ) =>
    invoke<ReplaceApplyReport>('apply_project_replace', {
      roots,
      options: {
        query: options.query,
        caseSensitive: options.caseSensitive,
        useRegex: options.useRegex,
        maxTotalMatches: 1000,
        includePatterns: options.includePatterns ?? [],
        excludePatterns: options.excludePatterns ?? [],
      },
      replaceWith,
      selectedPaths,
    }),

  listProjectReplaceHistory: () => invoke<ReplaceBatchSummary[]>('list_project_replace_history'),
  restoreProjectReplace: (batchId: string) =>
    invoke<ReplaceRestoreReport>('restore_project_replace', { batchId }),

  computeDocumentDiff: (baseText: string, currentText: string) =>
    invoke<DiffHunk[]>('compute_document_diff', { baseText, currentText }),
  revertDocumentHunk: (currentText: string, hunk: DiffHunk) =>
    invoke<string>('revert_document_hunk', { currentText, hunk }),

  getGitBranch: (path: string) => invoke<string | null>('get_git_branch', { path }),
  getGitFileStatuses: (path: string) =>
    invoke<Record<string, string>>('get_git_file_statuses_cmd', { path }),
  getGitFileRevision: (path: string, target: GitDiffTarget) =>
    invoke<string>('get_git_file_revision_cmd', { path, target }),

  extractDocumentSymbols: (text: string, languageId: string, path: string) =>
    invoke<DocumentSymbol[]>('extract_document_symbols', { text, languageId, path }),
  indexProjectSymbols: (roots: string[], query: string, limit = 150, excludes: string[] = []) =>
    invoke<DocumentSymbol[]>('index_project_symbols', { roots, query, limit, excludes }),
  findSymbolDefinitions: (
    roots: string[],
    symbolName: string,
    currentFile: string | null,
    excludes: string[] = [],
  ) =>
    invoke<DocumentSymbol[]>('find_symbol_definitions', {
      roots,
      symbolName,
      currentFile,
      excludes,
    }),
  findSymbolReferences: (
    roots: string[],
    symbolName: string,
    excludes: string[] = [],
    limit = 200,
  ) => invoke<ReferenceMatch[]>('find_symbol_references', { roots, symbolName, excludes, limit }),
  getLanguageCapabilities: () => invoke<LanguageCapability[]>('get_language_capabilities'),

  revealInFileManager: (path: string) => invoke<void>('reveal_in_file_manager', { path }),
  checkDirectoryAccessible: (path: string) =>
    invoke<{ exists: boolean; isDir: boolean; writable: boolean }>('check_directory_accessible', {
      path,
    }),
  checkPathKind: (path: string) => invoke<'file' | 'dir' | 'missing'>('check_path_kind', { path }),
  previewQuickExtImport: (jsonPath: string) =>
    invoke<QuickExtFilePreviewResponse>('preview_quick_ext_import', { jsonPath }),
  detectQuickExtensions: () => invoke<QuickExtCompanionStatus>('detect_quick_extensions'),
  previewInstalledQuickExtFavorites: () =>
    invoke<QuickExtFilePreviewResponse>('preview_installed_quick_ext_favorites'),
  launchQuickExtensions: () => invoke<void>('launch_quick_extensions'),

  pickOpenFiles: async (): Promise<string[]> => {
    const selected = await openDialog({
      multiple: true,
      directory: false,
      title: '打开文件',
    })
    if (!selected) return []
    return Array.isArray(selected) ? selected : [selected]
  },

  pickFolder: async (title = '选择文件夹', defaultPath?: string): Promise<string | null> => {
    const selected = await openDialog({
      multiple: false,
      directory: true,
      title,
      defaultPath,
    })
    if (!selected || Array.isArray(selected)) return null
    return selected
  },

  pickJsonFile: async (title = '选择快捷扩展导出的 JSON 文件'): Promise<string | null> => {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      title,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (!selected || Array.isArray(selected)) return null
    return selected
  },

  pickSavePath: async (defaultPath?: string): Promise<string | null> => {
    const selected = await saveDialog({
      title: '另存为',
      defaultPath,
    })
    return selected ?? null
  },
}
