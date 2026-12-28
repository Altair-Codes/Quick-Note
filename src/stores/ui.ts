import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { DiffHunk } from '../types/models'

export type SidebarTab = 'files' | 'search' | 'recent' | 'drafts'
export type PaletteMode =
  | 'commands'
  | 'quick_open'
  | 'goto_line'
  | 'language'
  | 'file_symbols'
  | 'project_symbols'
  | 'paste_history'
  | null

export interface ClosePromptState {
  docId: string
  title: string
  hasBoundPath: boolean
}

export interface SaveFilenamePromptState {
  docId: string
  targetDir: string
  initialName: string
  conflictMessage: string | null
  allowOverwritePrompt: boolean
}

export interface SaveErrorPromptState {
  docId: string
  code: string
  message: string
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
  const distractionFree = ref(false)
  const paletteMode = ref<PaletteMode>(null)
  const incrementalFindOpen = ref(false)
  const folderPopoverOpen = ref(false)
  const encodingPopoverOpen = ref(false)
  const moreMenuOpen = ref(false)
  const layoutMenuOpen = ref(false)

  const closePrompt = ref<ClosePromptState | null>(null)
  const filenamePrompt = ref<SaveFilenamePromptState | null>(null)
  const saveErrorPrompt = ref<SaveErrorPromptState | null>(null)
  const exitFlushFailedPrompt = ref(false)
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

  return {
    sidebarOpen,
    sidebarTab,
    distractionFree,
    paletteMode,
    incrementalFindOpen,
    folderPopoverOpen,
    encodingPopoverOpen,
    moreMenuOpen,
    layoutMenuOpen,
    closePrompt,
    filenamePrompt,
    saveErrorPrompt,
    exitFlushFailedPrompt,
    peekPanel,
    hunkInspect,
    openPalette,
    closePalette,
    closePopovers,
    openSidebarTo,
    toggleSidebar,
  }
})
