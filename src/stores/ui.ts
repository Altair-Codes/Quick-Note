import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  DiffHunk,
  EncodingSpec,
  FileIdentity,
  LineEnding,
  MigrationReport,
} from '../types/models'

export type SidebarTab = 'files' | 'search' | 'recent' | 'drafts'
export type MarkdownPreviewMode = 'off' | 'split' | 'preview'
export type PaletteMode =
  | 'commands'
  | 'quick_open'
  | 'goto_line'
  | 'language'
  | 'file_symbols'
  | 'project_symbols'
  | 'paste_history'
  | null

export type SaveSheetMode = 'first_save' | 'save_confirm' | 'save_as' | 'save_copy'

export type SaveFlowResult = 'saved' | 'cancelled' | 'failed'

export interface SaveSheetState {
  docId: string
  mode: SaveSheetMode
  initialName: string
  targetDir: string
  useSystemDefaultDir: boolean
  formatId: string
  customExt: string
  encoding: EncodingSpec
  lineEnding: LineEnding
  contentSuggestion: { formatId: string; reason: string } | null
  usedSequenceSuggestion: boolean
  resolve?: (result: SaveFlowResult) => void
  /** 保存重试上下文，确保失败后保留用户全部参数 */
  initialError?: {
    field: 'name' | 'dir' | 'encoding' | 'general'
    code: string
    message: string
    existingIdentity?: FileIdentity | null
    suggestedCopyName?: string | null
  } | null
}

export interface ClosePromptState {
  docId: string
  title: string
  hasBoundPath: boolean
}

export interface SaveErrorPromptState {
  docId: string
  code: string
  message: string
  retryParams?: {
    mode: SaveSheetMode
    targetDir: string
    useSystemDefaultDir: boolean
    filename: string
    formatId: string
    customExt: string
    encoding: EncodingSpec
    lineEnding: LineEnding
  } | null
}

export interface UnsupportedFilePromptState {
  path: string
  kind: string
  reason: string
}

export interface ExitUnsavedPromptState {
  unsavedCount: number
  keepDraftsDisabled: boolean
}

export interface PeekLocationItem {
  path: string
  relativePath: string
  lineNumber: number
  column: number
  detail: string
  lineText?: string
  isDefinition?: boolean
}

export interface PeekPanelState {
  title: string
  kind: 'definition' | 'references'
  items: PeekLocationItem[]
}

export interface HunkInspectState {
  docId: string
  hunk: DiffHunk
}

export const useUiStore = defineStore('ui', () => {
  const sidebarOpen = ref(false)
  const sidebarTab = ref<SidebarTab>('files')
  const markdownPreviewMode = ref<MarkdownPreviewMode>('split')
  /** 按文档记录显式预览模式覆写；未显式覆写的 Markdown 文档默认进入分栏对照（split） */
  const markdownPreviewOverrides = ref<Record<string, MarkdownPreviewMode>>({})
  const distractionFree = ref(false)
  const paletteMode = ref<PaletteMode>(null)
  const incrementalFindOpen = ref(false)
  const folderPopoverOpen = ref(false)
  const encodingPopoverOpen = ref(false)
  const languageMenuOpen = ref(false)
  const moreMenuOpen = ref(false)
  const layoutMenuOpen = ref(false)

  const saveSheet = ref<SaveSheetState | null>(null)
  const saveSheetFocusTick = ref(0)
  const closePrompt = ref<ClosePromptState | null>(null)
  const saveErrorPrompt = ref<SaveErrorPromptState | null>(null)
  const unsupportedFilePrompt = ref<UnsupportedFilePromptState | null>(null)
  const exitFlushFailedPrompt = ref(false)
  const exitUnsavedPrompt = ref<ExitUnsavedPromptState | null>(null)
  const migrationConflict = ref<MigrationReport | null>(null)
  const peekPanel = ref<PeekPanelState | null>(null)
  const hunkInspect = ref<HunkInspectState | null>(null)

  function openPalette(mode: Exclude<PaletteMode, null>): void {
    closePopovers()
    paletteMode.value = mode
  }

  function closePalette(): void {
    paletteMode.value = null
  }

  function closePopovers(): void {
    folderPopoverOpen.value = false
    encodingPopoverOpen.value = false
    languageMenuOpen.value = false
    moreMenuOpen.value = false
    layoutMenuOpen.value = false
  }

  function openSidebarTo(tab: SidebarTab): void {
    sidebarOpen.value = true
    sidebarTab.value = tab
  }

  function toggleSidebar(): void {
    sidebarOpen.value = !sidebarOpen.value
  }

  function getMarkdownPreviewMode(docId?: string | null): MarkdownPreviewMode {
    if (docId && Object.prototype.hasOwnProperty.call(markdownPreviewOverrides.value, docId)) {
      return markdownPreviewOverrides.value[docId]
    }
    if (docId) {
      return 'split'
    }
    return markdownPreviewMode.value
  }

  function setMarkdownPreviewMode(mode: MarkdownPreviewMode, docId?: string | null): void {
    markdownPreviewMode.value = mode
    if (docId) {
      markdownPreviewOverrides.value = {
        ...markdownPreviewOverrides.value,
        [docId]: mode,
      }
    }
  }

  function toggleMarkdownPreview(docId?: string | null): void {
    const current = getMarkdownPreviewMode(docId)
    setMarkdownPreviewMode(current === 'off' ? 'split' : 'off', docId)
  }

  function pruneMarkdownPreviewOverrides(activeDocIds: string[]): void {
    const keys = Object.keys(markdownPreviewOverrides.value)
    if (keys.length === 0) return
    const keep = new Set(activeDocIds)
    let changed = false
    const next: Record<string, MarkdownPreviewMode> = {}
    for (const id of keys) {
      if (keep.has(id)) {
        next[id] = markdownPreviewOverrides.value[id]
      } else {
        changed = true
      }
    }
    if (changed) {
      markdownPreviewOverrides.value = next
    }
  }

  function focusOpenSaveSheet(): void {
    saveSheetFocusTick.value += 1
  }

  function closeSaveSheet(result: SaveFlowResult): void {
    const current = saveSheet.value
    saveSheet.value = null
    current?.resolve?.(result)
  }

  return {
    sidebarOpen,
    sidebarTab,
    markdownPreviewMode,
    markdownPreviewOverrides,
    distractionFree,
    paletteMode,
    incrementalFindOpen,
    folderPopoverOpen,
    encodingPopoverOpen,
    languageMenuOpen,
    moreMenuOpen,
    layoutMenuOpen,
    saveSheet,
    saveSheetFocusTick,
    closePrompt,
    saveErrorPrompt,
    unsupportedFilePrompt,
    exitFlushFailedPrompt,
    exitUnsavedPrompt,
    migrationConflict,
    peekPanel,
    hunkInspect,
    openPalette,
    closePalette,
    closePopovers,
    openSidebarTo,
    toggleSidebar,
    getMarkdownPreviewMode,
    setMarkdownPreviewMode,
    toggleMarkdownPreview,
    pruneMarkdownPreviewOverrides,
    focusOpenSaveSheet,
    closeSaveSheet,
  }
})
