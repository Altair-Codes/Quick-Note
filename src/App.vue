<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import TitleBar from './components/TitleBar.vue'
import Sidebar from './components/Sidebar.vue'
import EditorPane from './components/EditorPane.vue'
import MarkdownPreviewPane from './components/MarkdownPreviewPane.vue'
import LargeFileViewer from './components/LargeFileViewer.vue'
import StatusBar from './components/StatusBar.vue'
import DynamicIslandToast from './components/DynamicIslandToast.vue'
import CommandPalette from './components/CommandPalette.vue'
import SaveSheet from './components/SaveSheet.vue'
import DialogsOverlay from './components/DialogsOverlay.vue'
import PeekAndIncrementalOverlay from './components/PeekAndIncrementalOverlay.vue'
import { useSettingsStore } from './stores/settings'
import { useDocumentsStore } from './stores/documents'
import { useWorkspaceStore } from './stores/workspace'
import { useUiStore, type MarkdownPreviewMode } from './stores/ui'
import { useUpdaterStore } from './stores/updater'
import { useCompanionStore } from './stores/companion'
import { ipc, parseIpcError } from './ipc/bridge'
import { buildEffectiveBindings, ChordKeymapMatcher } from './commands/keymap'
import { isMarkdownDocument } from './editor/markdown'
import {
  ScrollSyncCoordinator,
  type MarkdownScrollSnapshot,
} from './editor/markdown-scroll-sync'
import { syncMonacoTheme } from './editor/monaco-env'
import { runThemeWaveTransition } from './utils/spring'
import type { EditorDocument, ThemePresetId } from './types/models'
import {
  executeCommand,
  registerCommands,
  setCommandExecutionHook,
} from './commands/registry'
import {
  focusActiveEditor,
  focusPaneBySlot,
  getFocusedEditor,
  getWordAtFocusedCursor,
  insertTextAtFocusedEditor,
  revealLineInFocusedEditor,
  runEditorAction,
  runMarkAction,
  selectBookmarkedLines,
  type PaneSlot,
} from './editor/monaco-adapter'
import {
  clearMark,
  performSoftRedo,
  performSoftUndo,
  popJumpBack,
  popJumpForward,
  recordedMacro,
  recordJumpLocation,
  recordMacroCommand,
  toggleMacroRecording,
} from './editor/pro-editing'

const settingsStore = useSettingsStore()
const docsStore = useDocumentsStore()
const workspaceStore = useWorkspaceStore()
const uiStore = useUiStore()
const updaterStore = useUpdaterStore()
const companionStore = useCompanionStore()

const isSecondaryWindow =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('window')

const chordMatcher = new ChordKeymapMatcher()
const unlisteners: UnlistenFn[] = []
const paneRefs = ref<Partial<Record<PaneSlot, InstanceType<typeof EditorPane> | null>>>({})
const previewRefs = ref<Partial<Record<PaneSlot, InstanceType<typeof MarkdownPreviewPane> | null>>>(
  {},
)
const scrollSyncCoordinators: Record<PaneSlot, ScrollSyncCoordinator> = {
  0: new ScrollSyncCoordinator(),
  1: new ScrollSyncCoordinator(),
  2: new ScrollSyncCoordinator(),
  3: new ScrollSyncCoordinator(),
}
let imeComposing = false
let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null
let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null

const activeDoc = computed(() => docsStore.activeDoc)
const visibleSlots = computed(() => docsStore.visiblePaneSlots)
const effectiveBindings = computed(() =>
  buildEffectiveBindings(settingsStore.settings.keymapOverrides),
)

const effectiveDark = computed(() =>
  settingsStore.resolveEffectiveDark(activeDoc.value?.languageId ?? 'plaintext'),
)

const activePreset = computed<ThemePresetId>(
  () => settingsStore.settings.appearance.themePreset ?? 'classic',
)

const sidebarVisible = computed(() => uiStore.sidebarOpen && !uiStore.distractionFree)

function getPaneMarkdownPreviewMode(paneDoc: EditorDocument | null): MarkdownPreviewMode {
  if (!paneDoc) return 'off'
  return uiStore.getMarkdownPreviewMode(paneDoc.docId)
}

function shouldShowMarkdownPreview(slot: PaneSlot, paneDoc: EditorDocument | null): boolean {
  if (!paneDoc || paneDoc.isLargeFilePreview) {
    return false
  }
  if (!isMarkdownDocument(paneDoc.languageId, paneDoc.title)) {
    return false
  }
  if (getPaneMarkdownPreviewMode(paneDoc) === 'off') {
    return false
  }
  return docsStore.layoutMode === 'single' || docsStore.focusedPaneSlot === slot
}

watch(
  () => docsStore.docs.map((d) => d.docId),
  (ids) => {
    uiStore.pruneMarkdownPreviewOverrides(ids)
  },
)

function setPaneRef(slot: PaneSlot, el: unknown): void {
  paneRefs.value[slot] = (el as InstanceType<typeof EditorPane> | null) ?? null
}

function setPreviewRef(slot: PaneSlot, el: unknown): void {
  previewRefs.value[slot] = (el as InstanceType<typeof MarkdownPreviewPane> | null) ?? null
}

function isSplitPreviewActive(slot: PaneSlot): boolean {
  const paneDoc = docsStore.getDocForPane(slot)
  return (
    shouldShowMarkdownPreview(slot, paneDoc) && getPaneMarkdownPreviewMode(paneDoc) === 'split'
  )
}

function handleEditorScrollInteract(slot: PaneSlot): void {
  scrollSyncCoordinators[slot].claimInteraction('editor')
}

function handlePreviewScrollInteract(slot: PaneSlot): void {
  scrollSyncCoordinators[slot].claimInteraction('preview')
}

function handleEditorScrollSync(slot: PaneSlot, snapshot: MarkdownScrollSnapshot): void {
  if (!isSplitPreviewActive(slot)) return
  const preview = previewRefs.value[slot]
  if (!preview) return
  const coordinator = scrollSyncCoordinators[slot]
  if (!coordinator.shouldSyncFrom('editor')) return
  coordinator.markProgrammaticScroll('preview')
  preview.syncToSnapshot(snapshot)
}

function handlePreviewScrollSync(slot: PaneSlot, snapshot: MarkdownScrollSnapshot): void {
  if (!isSplitPreviewActive(slot)) return
  const editorPane = paneRefs.value[slot]
  if (!editorPane) return
  const coordinator = scrollSyncCoordinators[slot]
  if (!coordinator.shouldSyncFrom('preview')) return
  coordinator.markProgrammaticScroll('editor')
  editorPane.syncToMarkdownSnapshot(snapshot)
}

function handlePreviewReady(slot: PaneSlot): void {
  if (!isSplitPreviewActive(slot)) return
  const editorPane = paneRefs.value[slot]
  const preview = previewRefs.value[slot]
  if (!editorPane || !preview) return
  const snap = editorPane.getMarkdownScrollSnapshot()
  if (!snap) return
  const coordinator = scrollSyncCoordinators[slot]
  coordinator.reset()
  coordinator.markProgrammaticScroll('preview')
  preview.syncToSnapshot(snap)
}

watch(
  [
    effectiveDark,
    activePreset,
    () => settingsStore.isMac,
    () => settingsStore.reducedTransparency,
    () => settingsStore.settings.customTheme,
  ],
  () => {
    document.documentElement.dataset.platform = settingsStore.isMac ? 'macos' : 'windows'
    settingsStore.applyCustomThemeCss(effectiveDark.value)
    syncMonacoTheme(effectiveDark.value, activePreset.value, settingsStore.settings.customTheme)
  },
  { immediate: true, deep: true },
)

watch(
  () => activeDoc.value?.title,
  (title) => {
    const winTitle = title ? `${title} — QuickNote` : 'QuickNote'
    void getCurrentWindow().setTitle(winTitle).catch(() => {})
  },
)

// 主窗口定期持久化会话（标签顺序、多根目录、四格布局、书签等）
watch(
  () => [
    docsStore.docs
      .map((d) => `${d.docId}:${d.boundPath ?? ''}:${d.pinned}:${d.bookmarks.join(',')}`)
      .join('|'),
    docsStore.activeDocId,
    docsStore.layoutMode,
    docsStore.paneDocIds.join(','),
    uiStore.sidebarOpen,
    workspaceStore.roots.join('|'),
  ],
  () => {
    if (isSecondaryWindow) return
    if (sessionSaveTimer) clearTimeout(sessionSaveTimer)
    sessionSaveTimer = setTimeout(() => {
      const snap = docsStore.buildSessionSnapshot(uiStore.sidebarOpen, workspaceStore.roots)
      void ipc.saveSession(snap).catch(() => {})
    }, 600)
  },
)

async function handleSaveCommand(docId?: string): Promise<void> {
  const id = docId ?? docsStore.activeDoc?.docId
  if (!id) return
  const result = await docsStore.requestManualSave(id, 'save')
  if (result === 'saved' && workspaceStore.roots.length > 0) {
    void workspaceStore.refreshGitInfo()
  }
}

async function handleCloseTabRequest(docId?: string): Promise<void> {
  const id = docId ?? docsStore.activeDoc?.docId
  if (!id) return
  const doc = docsStore.docs.find((d) => d.docId === id)
  if (!doc) return

  if (!docsStore.isDirty(doc)) {
    await docsStore.finalizeCloseTab(id, 'clean')
    return
  }

  uiStore.closePrompt = {
    docId: id,
    title: doc.title,
    hasBoundPath: Boolean(doc.boundPath),
  }
}

async function handleExternalPaths(paths: string[]): Promise<void> {
  if (!paths.length) return
  for (const p of paths) {
    const kind = await ipc.checkPathKind(p).catch(() => 'missing')
    if (kind === 'dir') {
      if (workspaceStore.roots.length === 0) {
        await workspaceStore.openFolder(p)
      } else {
        await workspaceStore.addFolder(p)
      }
      if (settingsStore.settings.sidebarUserPreference !== false) {
        uiStore.sidebarOpen = true
      }
      uiStore.sidebarTab = 'files'
    } else if (kind === 'file') {
      await docsStore.openFileFromPath(p)
    }
  }
}

async function handleGracefulExit(): Promise<void> {
  const dirtyDocs = docsStore.docs.filter(
    (d) => !d.isLargeFilePreview && (docsStore.isDirty(d) || (!d.boundPath && d.content.length > 0)),
  )

  // 关闭草稿保留后，退出时若有未保存修改仍须显式提供保存 / 放弃 / 取消，绝不静默丢稿
  if (!settingsStore.settings.keepDrafts && dirtyDocs.length > 0) {
    uiStore.exitUnsavedPrompt = {
      unsavedCount: dirtyDocs.length,
      keepDraftsDisabled: true,
    }
    return
  }

  const flushOk = await docsStore.flushAllDirtyDrafts()
  if (!isSecondaryWindow) {
    const snap = docsStore.buildSessionSnapshot(uiStore.sidebarOpen, workspaceStore.roots)
    await ipc.saveSession(snap).catch(() => {})
  }

  if (!flushOk) {
    uiStore.exitFlushFailedPrompt = true
    return
  }
  await ipc.confirmAppExit()
}

async function jumpToRecordedLocation(loc: {
  docId: string
  boundPath: string | null
  lineNumber: number
  column: number
}): Promise<void> {
  const open = docsStore.docs.find((d) => d.docId === loc.docId)
  if (open) {
    docsStore.activateDocument(open.docId)
    void nextTick(() => revealLineInFocusedEditor(loc.lineNumber, loc.column))
    return
  }
  if (loc.boundPath) {
    await docsStore.openFileFromPath(loc.boundPath, {
      lineNumber: loc.lineNumber,
      column: loc.column,
    })
    void nextTick(() => revealLineInFocusedEditor(loc.lineNumber, loc.column))
  }
}

async function runGotoDefinitionOrPeek(): Promise<void> {
  const word = getWordAtFocusedCursor()
  if (!word) {
    docsStore.showToast('请先将光标放在符号名称上')
    return
  }

  const doc = docsStore.activeDoc
  const roots = workspaceStore.roots

  // 1. 先检查当前文件内符号
  let matches = doc
    ? (
        await ipc.extractDocumentSymbols(doc.content, doc.languageId, doc.boundPath ?? doc.title)
      ).filter((s) => s.name === word)
    : []

  // 2. 若已打开项目工作区，再检索全项目定义
  if (roots.length > 0) {
    try {
      const wsDefs = await ipc.findSymbolDefinitions(
        roots,
        word,
        doc?.boundPath ?? null,
        settingsStore.settings.excludePatterns,
      )
      if (wsDefs.length > 0) {
        matches = wsDefs
      }
    } catch {
      // fallback to local matches
    }
  }

  if (matches.length === 0) {
    docsStore.showToast(`未找到符号 “${word}” 的定义`)
    return
  }

  if (matches.length === 1) {
    const target = matches[0]
    if (doc) {
      recordJumpLocation({
        docId: doc.docId,
        boundPath: doc.boundPath,
        lineNumber: doc.cursorLine,
        column: doc.cursorColumn,
      })
    }
    if (target.path && target.path !== doc?.boundPath && target.path !== doc?.title) {
      await docsStore.openFileFromPath(target.path, {
        lineNumber: target.lineNumber,
        column: target.column,
      })
    }
    void nextTick(() => revealLineInFocusedEditor(target.lineNumber, target.column))
    return
  }

  uiStore.peekPanel = {
    title: `定义侧览：${word}`,
    kind: 'definition',
    items: matches.map((m) => ({
      path: m.path,
      relativePath: m.relativePath,
      lineNumber: m.lineNumber,
      column: m.column,
      detail: m.detail,
      isDefinition: true,
    })),
  }
}

async function runFindReferences(): Promise<void> {
  const word = getWordAtFocusedCursor()
  if (!word) {
    docsStore.showToast('请先将光标放在符号名称上')
    return
  }
  if (workspaceStore.roots.length === 0) {
    docsStore.showToast('打开项目文件夹后可跨文件查找符号引用', true)
    return
  }

  try {
    const refs = await ipc.findSymbolReferences(
      workspaceStore.roots,
      word,
      settingsStore.settings.excludePatterns,
      200,
    )
    if (refs.length === 0) {
      docsStore.showToast(`项目中未找到 “${word}” 的引用`)
      return
    }
    uiStore.peekPanel = {
      title: `项目引用：${word}`,
      kind: 'references',
      items: refs.map((r) => ({
        path: r.path,
        relativePath: r.relativePath,
        lineNumber: r.lineNumber,
        column: r.column,
        detail: r.isDefinition ? '定义处' : '引用',
        lineText: r.lineText,
        isDefinition: r.isDefinition,
      })),
    }
  } catch (err) {
    docsStore.showToast(`查找引用失败：${parseIpcError(err).message}`, true)
  }
}

function setupCommandRegistry(): void {
  setCommandExecutionHook((commandId) => {
    recordMacroCommand(commandId)
  })

  registerCommands([
    // ===== 文件、窗口与工作区 =====
    {
      id: 'file.new',
      titleZh: '新建文档',
      titleEn: 'New File',
      category: '文件',
      keywords: ['new', 'blank', 'xj'],
      run: () => {
        docsStore.createBlankDocument({ activate: true })
      },
    },
    {
      id: 'window.new',
      titleZh: '新建窗口',
      titleEn: 'New Window',
      category: '文件',
      keywords: ['window', 'multi window', 'xjck'],
      run: async () => {
        try {
          await ipc.openNewWindow()
        } catch (err) {
          docsStore.showToast(parseIpcError(err).message, true)
        }
      },
    },
    {
      id: 'file.open',
      titleZh: '打开文件',
      titleEn: 'Open File',
      category: '文件',
      keywords: ['open', 'dk'],
      run: async () => {
        const picked = await ipc.pickOpenFiles()
        for (const p of picked) {
          await docsStore.openFileFromPath(p)
        }
      },
    },
    {
      id: 'file.openFolder',
      titleZh: '打开文件夹',
      titleEn: 'Open Folder',
      category: '文件',
      keywords: ['folder', 'project', 'workspace', 'wjj'],
      run: async () => {
        const folder = await ipc.pickFolder('打开项目文件夹')
        if (folder) {
          await workspaceStore.openFolder(folder)
          uiStore.openSidebarTo('files')
        }
      },
    },
    {
      id: 'workspace.addFolder',
      titleZh: '向工作区添加文件夹（多根目录）',
      titleEn: 'Add Folder to Project / Workspace',
      category: '文件',
      keywords: ['add folder', 'multi root', 'project', 'tj'],
      run: async () => {
        const folder = await ipc.pickFolder('向工作区添加文件夹')
        if (folder) {
          await workspaceStore.addFolder(folder)
          uiStore.openSidebarTo('files')
        }
      },
    },
    {
      id: 'file.save',
      titleZh: '保存',
      titleEn: 'Save',
      category: '文件',
      keywords: ['save', 'bc'],
      run: () => handleSaveCommand(),
    },
    {
      id: 'file.saveAs',
      titleZh: '另存为',
      titleEn: 'Save As',
      category: '文件',
      keywords: ['save as', 'lcw', 'format', '格式'],
      run: async () => {
        if (docsStore.activeDoc) {
          await docsStore.requestManualSave(docsStore.activeDoc.docId, 'save_as')
        }
      },
    },
    {
      id: 'file.saveCopy',
      titleZh: '保存副本',
      titleEn: 'Save a Copy',
      category: '文件',
      keywords: ['save copy', 'copy', 'fb'],
      run: async () => {
        if (docsStore.activeDoc) {
          await docsStore.requestManualSave(docsStore.activeDoc.docId, 'save_copy')
        }
      },
    },
    {
      id: 'file.saveAll',
      titleZh: '全部保存',
      titleEn: 'Save All',
      category: '文件',
      keywords: ['save all', 'qbbc'],
      run: () => docsStore.saveAllDocuments(),
    },
    {
      id: 'file.revert',
      titleZh: '恢复为磁盘版本',
      titleEn: 'Revert File to Disk',
      category: '文件',
      keywords: ['revert', 'reload', 'hf'],
      run: async () => {
        if (docsStore.activeDoc?.boundPath) {
          await docsStore.revertDocumentToDisk(docsStore.activeDoc.docId)
        }
      },
    },
    {
      id: 'file.print',
      titleZh: '打印当前文档',
      titleEn: 'Print Document',
      category: '文件',
      keywords: ['print', 'dy'],
      run: () => {
        window.print()
      },
    },
    {
      id: 'file.closeTab',
      titleZh: '关闭当前标签',
      titleEn: 'Close Tab',
      category: '文件',
      keywords: ['close', 'gb'],
      run: () => handleCloseTabRequest(),
    },
    {
      id: 'file.reopenClosed',
      titleZh: '恢复关闭的标签',
      titleEn: 'Reopen Closed Tab',
      category: '文件',
      keywords: ['reopen', 'restore', 'hf'],
      run: () => docsStore.reopenLastClosedTab(),
    },
    {
      id: 'file.revealCurrent',
      titleZh: `在 ${settingsStore.env.fileManagerName} 中显示当前文件`,
      titleEn: 'Reveal in Finder / Explorer',
      category: '文件',
      keywords: ['finder', 'explorer', 'reveal', 'dir'],
      run: async () => {
        if (docsStore.activeDoc?.boundPath) {
          await ipc.revealInFileManager(docsStore.activeDoc.boundPath)
        }
      },
    },

    // ===== 专业编辑：软撤销、标记、宏、历史粘贴、拼写、多光标与行操作 =====
    {
      id: 'edit.softUndo',
      titleZh: '软撤销（含光标与选区历史）',
      titleEn: 'Soft Undo',
      category: '编辑',
      keywords: ['soft undo', 'rcx'],
      run: () => {
        const doc = docsStore.activeDoc
        const ed = getFocusedEditor()
        if (doc && ed) performSoftUndo(doc.docId, ed)
      },
    },
    {
      id: 'edit.softRedo',
      titleZh: '软重做（含光标与选区历史）',
      titleEn: 'Soft Redo',
      category: '编辑',
      keywords: ['soft redo', 'rcz'],
      run: () => {
        const doc = docsStore.activeDoc
        const ed = getFocusedEditor()
        if (doc && ed) performSoftRedo(doc.docId, ed)
      },
    },
    {
      id: 'edit.pasteHistory',
      titleZh: '从历史剪贴板粘贴',
      titleEn: 'Paste from History',
      category: '编辑',
      keywords: ['clipboard', 'paste history', 'lszt'],
      run: () => uiStore.openPalette('paste_history'),
    },
    {
      id: 'mark.set',
      titleZh: '设置光标标记 (Mark)',
      titleEn: 'Set Mark',
      category: '选择',
      keywords: ['mark', 'bj'],
      run: () => {
        if (docsStore.activeDoc && runMarkAction(docsStore.activeDoc.docId, 'set')) {
          docsStore.showToast('已在当前位置设置标记')
        }
      },
    },
    {
      id: 'mark.selectTo',
      titleZh: '选中至标记位置',
      titleEn: 'Select to Mark',
      category: '选择',
      keywords: ['mark', 'select'],
      run: () => {
        if (docsStore.activeDoc && !runMarkAction(docsStore.activeDoc.docId, 'selectTo')) {
          docsStore.showToast('当前文档尚未设置标记')
        }
      },
    },
    {
      id: 'mark.swap',
      titleZh: '交换光标与标记位置',
      titleEn: 'Swap with Mark',
      category: '选择',
      keywords: ['mark', 'swap'],
      run: () => {
        if (docsStore.activeDoc && !runMarkAction(docsStore.activeDoc.docId, 'swap')) {
          docsStore.showToast('当前文档尚未设置标记')
        }
      },
    },
    {
      id: 'mark.deleteTo',
      titleZh: '删除至标记位置',
      titleEn: 'Delete to Mark',
      category: '编辑',
      keywords: ['mark', 'delete'],
      run: () => {
        if (docsStore.activeDoc && !runMarkAction(docsStore.activeDoc.docId, 'deleteTo')) {
          docsStore.showToast('当前文档尚未设置标记')
        }
      },
    },
    {
      id: 'mark.clear',
      titleZh: '清除当前文档标记',
      titleEn: 'Clear Mark',
      category: '选择',
      keywords: ['mark', 'clear'],
      run: () => {
        if (docsStore.activeDoc) {
          clearMark(docsStore.activeDoc.docId)
          docsStore.showToast('已清除标记')
        }
      },
    },
    {
      id: 'macro.toggleRecord',
      titleZh: '开始或停止录制宏',
      titleEn: 'Toggle Record Macro',
      category: '编辑',
      keywords: ['macro', 'record', 'hlz'],
      run: () => {
        const started = toggleMacroRecording()
        docsStore.showToast(
          started
            ? '开始录制宏：接下来的文本输入与命令将被记录'
            : `宏录制结束（共 ${recordedMacro.value.length} 步）`,
        )
      },
    },
    {
      id: 'macro.playback',
      titleZh: '回放最近录制的宏',
      titleEn: 'Playback Macro',
      category: '编辑',
      keywords: ['macro', 'play', 'hhf'],
      run: async () => {
        if (recordedMacro.value.length === 0) {
          docsStore.showToast('暂无可回放的宏（请先录制）')
          return
        }
        const steps = [...recordedMacro.value]
        for (const step of steps) {
          if (step.kind === 'insert') {
            insertTextAtFocusedEditor(step.text)
          } else {
            await executeCommand(step.commandId)
          }
        }
      },
    },
    {
      id: 'edit.toggleSpellCheck',
      titleZh: '开启或关闭离线英文拼写检查',
      titleEn: 'Toggle Spell Check',
      category: '编辑',
      keywords: ['spell', 'pxjc'],
      run: async () => {
        await settingsStore.updateSettings((d) => {
          d.spellCheckEnabled = !d.spellCheckEnabled
        })
        docsStore.showToast(
          settingsStore.settings.spellCheckEnabled ? '已开启离线拼写检查' : '已关闭拼写检查',
        )
      },
    },
    {
      id: 'edit.addWordToDictionary',
      titleZh: '将光标处单词加入个人拼写词典',
      titleEn: 'Add Word to Spell Dictionary',
      category: '编辑',
      keywords: ['spell', 'dictionary', 'cd'],
      run: async () => {
        const word = getWordAtFocusedCursor()
        if (!word) {
          docsStore.showToast('未检测到光标处的英文单词')
          return
        }
        await settingsStore.addWordToSpellDictionary(word)
        docsStore.showToast(`已将 “${word}” 加入个人拼写词典`)
      },
    },
    {
      id: 'edit.selectNextMatch',
      titleZh: '选中下一个相同内容',
      titleEn: 'Quick Add Next (Multi-Cursor)',
      category: '选择',
      keywords: ['multi cursor', 'next', 'dgb'],
      run: () => {
        runEditorAction('edit.selectNextMatch')
      },
    },
    {
      id: 'edit.skipNextMatch',
      titleZh: '跳过当前并选中下一个相同内容',
      titleEn: 'Quick Skip Next',
      category: '选择',
      keywords: ['skip', 'next'],
      run: () => {
        runEditorAction('edit.skipNextMatch')
      },
    },
    {
      id: 'edit.selectAllMatches',
      titleZh: '选中全部相同内容',
      titleEn: 'Select All Occurrences',
      category: '选择',
      keywords: ['all', 'occurrences'],
      run: () => {
        runEditorAction('edit.selectAllMatches')
      },
    },
    {
      id: 'edit.splitSelectionLines',
      titleZh: '按行拆分选区',
      titleEn: 'Split Selection into Lines',
      category: '选择',
      keywords: ['split lines', 'cx'],
      run: () => {
        runEditorAction('edit.splitSelectionLines')
      },
    },
    {
      id: 'edit.duplicateLine',
      titleZh: '复制当前行',
      titleEn: 'Duplicate Line',
      category: '编辑',
      keywords: ['duplicate', 'fzh'],
      run: () => {
        runEditorAction('edit.duplicateLine')
      },
    },
    {
      id: 'edit.moveLineUp',
      titleZh: '上移当前行',
      titleEn: 'Swap Line Up',
      category: '编辑',
      keywords: ['move up', 'sy'],
      run: () => {
        runEditorAction('edit.moveLineUp')
      },
    },
    {
      id: 'edit.moveLineDown',
      titleZh: '下移当前行',
      titleEn: 'Swap Line Down',
      category: '编辑',
      keywords: ['move down', 'xy'],
      run: () => {
        runEditorAction('edit.moveLineDown')
      },
    },
    {
      id: 'edit.deleteLine',
      titleZh: '删除当前行',
      titleEn: 'Delete Line',
      category: '编辑',
      keywords: ['delete', 'sch'],
      run: () => {
        runEditorAction('edit.deleteLine')
      },
    },
    {
      id: 'edit.joinLines',
      titleZh: '合并行',
      titleEn: 'Join Lines',
      category: '编辑',
      keywords: ['join', 'hbh'],
      run: () => {
        runEditorAction('edit.joinLines')
      },
    },
    {
      id: 'edit.toggleComment',
      titleZh: '切换行注释',
      titleEn: 'Toggle Comment',
      category: '编辑',
      keywords: ['comment', 'zs'],
      run: () => {
        runEditorAction('edit.toggleComment')
      },
    },
    {
      id: 'edit.indent',
      titleZh: '增加缩进',
      titleEn: 'Indent Lines',
      category: '编辑',
      keywords: ['indent', 'sj'],
      run: () => {
        runEditorAction('edit.indent')
      },
    },
    {
      id: 'edit.outdent',
      titleZh: '减少缩进',
      titleEn: 'Unindent Lines',
      category: '编辑',
      keywords: ['outdent', 'unindent'],
      run: () => {
        runEditorAction('edit.outdent')
      },
    },
    {
      id: 'edit.sortLines',
      titleZh: '行排序（升序）',
      titleEn: 'Sort Lines',
      category: '编辑',
      keywords: ['sort', 'px'],
      run: () => {
        runEditorAction('edit.sortLines')
      },
    },
    {
      id: 'edit.sortLinesDesc',
      titleZh: '行排序（降序）',
      titleEn: 'Sort Lines Descending',
      category: '编辑',
      keywords: ['sort reverse', 'px'],
      run: () => {
        runEditorAction('edit.sortLinesDesc')
      },
    },
    {
      id: 'edit.dedupeLines',
      titleZh: '行去重（保留首次出现）',
      titleEn: 'Permute Lines Unique',
      category: '编辑',
      keywords: ['unique', 'dedupe', 'qc'],
      run: () => {
        runEditorAction('edit.dedupeLines')
      },
    },
    {
      id: 'edit.upperCase',
      titleZh: '选区转为大写',
      titleEn: 'Convert Case: Upper Case',
      category: '编辑',
      keywords: ['upper', 'dx'],
      run: () => {
        runEditorAction('edit.upperCase')
      },
    },
    {
      id: 'edit.lowerCase',
      titleZh: '选区转为小写',
      titleEn: 'Convert Case: Lower Case',
      category: '编辑',
      keywords: ['lower', 'xx'],
      run: () => {
        runEditorAction('edit.lowerCase')
      },
    },
    {
      id: 'edit.titleCase',
      titleZh: '选区词首大写',
      titleEn: 'Convert Case: Title Case',
      category: '编辑',
      keywords: ['title'],
      run: () => {
        runEditorAction('edit.titleCase')
      },
    },
    {
      id: 'edit.swapCase',
      titleZh: '选区翻转大小写',
      titleEn: 'Convert Case: Swap Case',
      category: '编辑',
      keywords: ['swap'],
      run: () => {
        runEditorAction('edit.swapCase')
      },
    },
    {
      id: 'edit.fold',
      titleZh: '折叠代码块',
      titleEn: 'Fold',
      category: '编辑',
      keywords: ['fold', 'zd'],
      run: () => {
        runEditorAction('edit.fold')
      },
    },
    {
      id: 'edit.unfold',
      titleZh: '展开代码块',
      titleEn: 'Unfold',
      category: '编辑',
      keywords: ['unfold', 'zk'],
      run: () => {
        runEditorAction('edit.unfold')
      },
    },
    {
      id: 'edit.foldAll',
      titleZh: '折叠全部代码块',
      titleEn: 'Fold All',
      category: '编辑',
      run: () => {
        runEditorAction('edit.foldAll')
      },
    },
    {
      id: 'edit.unfoldAll',
      titleZh: '展开全部代码块',
      titleEn: 'Unfold All',
      category: '编辑',
      run: () => {
        runEditorAction('edit.unfoldAll')
      },
    },
    {
      id: 'edit.jumpToBracket',
      titleZh: '跳转到匹配括号',
      titleEn: 'Jump to Matching Bracket',
      category: '导航',
      keywords: ['bracket', 'kh'],
      run: () => {
        runEditorAction('edit.jumpToBracket')
      },
    },

    // ===== 查找、符号、定义、书签与导航 =====
    {
      id: 'find.open',
      titleZh: '当前文件查找',
      titleEn: 'Find in File',
      category: '查找',
      keywords: ['find', 'search', 'cz'],
      run: () => {
        runEditorAction('find.open')
      },
    },
    {
      id: 'find.incremental',
      titleZh: '增量查找',
      titleEn: 'Incremental Find',
      category: '查找',
      keywords: ['incremental', 'zlcz'],
      run: () => {
        uiStore.incrementalFindOpen = true
      },
    },
    {
      id: 'find.replace',
      titleZh: '当前文件替换',
      titleEn: 'Find and Replace',
      category: '查找',
      keywords: ['replace', 'th'],
      run: () => {
        runEditorAction('find.replace')
      },
    },
    {
      id: 'find.inProject',
      titleZh: '在项目中查找与批量替换',
      titleEn: 'Find and Replace in Files',
      category: '查找',
      keywords: ['grep', 'project search', 'replace', 'xmcz'],
      run: () => {
        uiStore.openSidebarTo('search')
      },
    },
    {
      id: 'app.commandPalette',
      titleZh: '打开命令面板',
      titleEn: 'Command Palette',
      category: '导航',
      keywords: ['palette', 'mlmb'],
      run: () => uiStore.openPalette('commands'),
    },
    {
      id: 'nav.quickOpen',
      titleZh: '快速打开文件',
      titleEn: 'Goto Anything / Quick Open',
      category: '导航',
      keywords: ['goto', 'quick open', 'ksdk'],
      run: () => uiStore.openPalette('quick_open'),
    },
    {
      id: 'nav.gotoSymbol',
      titleZh: '跳转到当前文件符号',
      titleEn: 'Goto Symbol in File',
      category: '导航',
      keywords: ['symbol', 'outline', 'fh'],
      run: () => uiStore.openPalette('file_symbols'),
    },
    {
      id: 'nav.gotoProjectSymbol',
      titleZh: '跳转到项目符号',
      titleEn: 'Goto Symbol in Project',
      category: '导航',
      keywords: ['project symbol', 'xmfh'],
      run: () => uiStore.openPalette('project_symbols'),
    },
    {
      id: 'nav.gotoDefinition',
      titleZh: '跳转到定义 / 定义侧览',
      titleEn: 'Goto Definition / Peek',
      category: '导航',
      keywords: ['definition', 'peek', 'dy'],
      run: () => runGotoDefinitionOrPeek(),
    },
    {
      id: 'nav.findReferences',
      titleZh: '查找符号在项目中的全部引用',
      titleEn: 'Goto References',
      category: '导航',
      keywords: ['references', 'yy'],
      run: () => runFindReferences(),
    },
    {
      id: 'nav.gotoLine',
      titleZh: '跳转到指定行',
      titleEn: 'Goto Line',
      category: '导航',
      keywords: ['line', 'tzh'],
      run: () => uiStore.openPalette('goto_line'),
    },
    {
      id: 'nav.toggleBookmark',
      titleZh: '在当前行添加或移除书签',
      titleEn: 'Toggle Bookmark',
      category: '导航',
      keywords: ['bookmark', 'sq'],
      run: () => {
        const doc = docsStore.activeDoc
        if (!doc) return
        const added = docsStore.toggleBookmarkOnLine(doc.docId, doc.cursorLine)
        docsStore.showToast(
          added ? `已在第 ${doc.cursorLine} 行添加书签` : `已移除第 ${doc.cursorLine} 行书签`,
        )
      },
    },
    {
      id: 'nav.nextBookmark',
      titleZh: '跳转到下一个书签',
      titleEn: 'Next Bookmark',
      category: '导航',
      keywords: ['bookmark', 'sq'],
      run: () => {
        const doc = docsStore.activeDoc
        if (!doc) return
        const target = docsStore.nextBookmarkLine(doc.docId, doc.cursorLine)
        if (target !== null) revealLineInFocusedEditor(target, 1)
        else docsStore.showToast('当前文档暂无书签')
      },
    },
    {
      id: 'nav.prevBookmark',
      titleZh: '跳转到上一个书签',
      titleEn: 'Previous Bookmark',
      category: '导航',
      keywords: ['bookmark', 'sq'],
      run: () => {
        const doc = docsStore.activeDoc
        if (!doc) return
        const target = docsStore.prevBookmarkLine(doc.docId, doc.cursorLine)
        if (target !== null) revealLineInFocusedEditor(target, 1)
        else docsStore.showToast('当前文档暂无书签')
      },
    },
    {
      id: 'nav.selectBookmarks',
      titleZh: '选中全部书签所在行',
      titleEn: 'Select All Bookmarks',
      category: '选择',
      keywords: ['bookmark', 'select'],
      run: () => {
        const doc = docsStore.activeDoc
        if (!doc || doc.bookmarks.length === 0) {
          docsStore.showToast('当前文档暂无书签')
          return
        }
        selectBookmarkedLines(doc.bookmarks)
      },
    },
    {
      id: 'nav.clearBookmarks',
      titleZh: '清除当前文档全部书签',
      titleEn: 'Clear Bookmarks',
      category: '导航',
      keywords: ['bookmark', 'clear'],
      run: () => {
        if (docsStore.activeDoc) {
          docsStore.clearBookmarks(docsStore.activeDoc.docId)
          docsStore.showToast('已清除当前文档全部书签')
        }
      },
    },
    {
      id: 'nav.jumpBack',
      titleZh: '后退到上一个位置',
      titleEn: 'Jump Back',
      category: '导航',
      keywords: ['back', 'history', 'ht'],
      run: async () => {
        const cur = docsStore.activeDoc
        const target = popJumpBack(
          cur
            ? {
                docId: cur.docId,
                boundPath: cur.boundPath,
                lineNumber: cur.cursorLine,
                column: cur.cursorColumn,
              }
            : null,
        )
        if (target) await jumpToRecordedLocation(target)
      },
    },
    {
      id: 'nav.jumpForward',
      titleZh: '前进到下一个位置',
      titleEn: 'Jump Forward',
      category: '导航',
      keywords: ['forward', 'history', 'qj'],
      run: async () => {
        const cur = docsStore.activeDoc
        const target = popJumpForward(
          cur
            ? {
                docId: cur.docId,
                boundPath: cur.boundPath,
                lineNumber: cur.cursorLine,
                column: cur.cursorColumn,
              }
            : null,
        )
        if (target) await jumpToRecordedLocation(target)
      },
    },

    // ===== 差异与 Git =====
    {
      id: 'diff.toggleInline',
      titleZh: '查看当前行差异块（支持单块还原）',
      titleEn: 'Toggle Inline Diff Hunk',
      category: '视图',
      keywords: ['diff', 'hunk', 'revert', 'cy'],
      run: () => {
        paneRefs.value[docsStore.focusedPaneSlot]?.inspectHunkAtCursor()
      },
    },
    {
      id: 'diff.compareDisk',
      titleZh: '差异基线：相对磁盘版本',
      titleEn: 'Diff Against Disk Version',
      category: '视图',
      keywords: ['diff', 'disk'],
      run: async () => {
        if (docsStore.activeDoc) {
          await docsStore.setDiffBaseMode(docsStore.activeDoc.docId, 'disk')
        }
      },
    },
    {
      id: 'diff.compareGitIndex',
      titleZh: '差异基线：对比 Git 暂存区 (Index)',
      titleEn: 'Diff Against Git Index (Staged)',
      category: '视图',
      keywords: ['git', 'diff', 'index', 'staged'],
      run: async () => {
        if (docsStore.activeDoc) {
          await docsStore.setDiffBaseMode(docsStore.activeDoc.docId, 'git_index')
        }
      },
    },
    {
      id: 'diff.compareGitHead',
      titleZh: '差异基线：对比 Git HEAD',
      titleEn: 'Diff Against Git HEAD',
      category: '视图',
      keywords: ['git', 'diff', 'head'],
      run: async () => {
        if (docsStore.activeDoc) {
          await docsStore.setDiffBaseMode(docsStore.activeDoc.docId, 'git_head')
        }
      },
    },

    // ===== 布局、视图与偏好 =====
    {
      id: 'view.toggleTheme',
      titleZh: '切换白日 / 夜晚模式',
      titleEn: 'Toggle Day / Night Theme',
      category: '视图',
      keywords: ['theme', 'dark', 'light', 'night', 'day', '主题', '夜间', '白日', 'qhrz', 'yj'],
      run: async () => {
        const originEl = document.querySelector<HTMLElement>('[data-theme-toggle-btn]')
        let nextMode: 'light' | 'dark' = effectiveDark.value ? 'light' : 'dark'
        await runThemeWaveTransition(originEl, async () => {
          nextMode = await settingsStore.toggleDayNightTheme(
            docsStore.activeDoc?.languageId ?? 'plaintext',
          )
        })
        docsStore.showToast(nextMode === 'dark' ? '已切换至夜晚模式' : '已切换至白日模式')
      },
    },
    {
      id: 'view.setThemeSystem',
      titleZh: '主题跟随系统外观',
      titleEn: 'Theme: Follow System',
      category: '视图',
      keywords: ['theme', 'system', 'auto', '主题', '跟随系统', 'xt'],
      run: async () => {
        const originEl = document.querySelector<HTMLElement>('[data-theme-toggle-btn]')
        await runThemeWaveTransition(originEl, async () => {
          await settingsStore.resetThemeToSystem()
        })
        docsStore.showToast('已恢复主题跟随系统')
      },
    },
    {
      id: 'view.toggleMarkdownPreview',
      titleZh: '切换 Markdown 实时预览',
      titleEn: 'Toggle Markdown Preview',
      category: '视图',
      keywords: ['markdown', 'preview', 'md', 'yl', '预览'],
      run: () => {
        const doc = docsStore.activeDoc
        if (!doc || !isMarkdownDocument(doc.languageId, doc.title)) {
          docsStore.showToast('当前文档不是 Markdown，请打开 .md 文件或切换语法为 Markdown 后再预览')
          return
        }
        uiStore.toggleMarkdownPreview(doc.docId)
      },
    },
    {
      id: 'nav.setLanguage',
      titleZh: '切换语法高亮模式',
      titleEn: 'Set Syntax / Language',
      category: '视图',
      keywords: ['syntax', 'language', 'yf'],
      run: () => uiStore.openPalette('language'),
    },
    {
      id: 'view.toggleSidebar',
      titleZh: '显示或隐藏侧栏',
      titleEn: 'Toggle Side Bar',
      category: '视图',
      keywords: ['sidebar', 'cl'],
      run: async () => {
        uiStore.toggleSidebar()
        // 无项目文件夹且有保留草稿时，打开侧栏智能落到「草稿」栏，避免看到空白项目区
        if (
          uiStore.sidebarOpen &&
          workspaceStore.roots.length === 0 &&
          uiStore.sidebarTab === 'files' &&
          docsStore.savedDraftSummaries.length > 0
        ) {
          uiStore.sidebarTab = 'drafts'
        }
        await settingsStore.updateSettings((d) => {
          d.sidebarUserPreference = uiStore.sidebarOpen
        })
      },
    },
    {
      id: 'view.layoutSingle',
      titleZh: '切换为单栏布局',
      titleEn: 'Layout: Single',
      category: '视图',
      keywords: ['layout', 'single', 'dl'],
      run: () => docsStore.setLayoutMode('single'),
    },
    {
      id: 'view.toggleSplit',
      titleZh: '切换左右双栏对照',
      titleEn: 'Layout: 2 Columns Split',
      category: '视图',
      keywords: ['split', 'columns', 'layout', 'fl'],
      run: () => docsStore.toggleSplitView(),
    },
    {
      id: 'view.layoutRows',
      titleZh: '切换为上下双栏布局',
      titleEn: 'Layout: 2 Rows Split',
      category: '视图',
      keywords: ['layout', 'rows', 'sx'],
      run: () => docsStore.setLayoutMode('rows-2'),
    },
    {
      id: 'view.layoutGrid',
      titleZh: '切换为 2×2 网格分栏',
      titleEn: 'Layout: 2x2 Grid',
      category: '视图',
      keywords: ['layout', 'grid', 'wg'],
      run: () => docsStore.setLayoutMode('grid-2x2'),
    },
    {
      id: 'view.toggleWordWrap',
      titleZh: '切换自动换行',
      titleEn: 'Toggle Word Wrap',
      category: '视图',
      keywords: ['wrap', '换行', 'hh', 'zdhh'],
      run: async () => {
        const lang = docsStore.activeDoc?.languageId ?? 'plaintext'
        const current = settingsStore.resolveViewOptionsForLanguage(lang).wordWrap
        await settingsStore.updateLanguageOverride(lang, { wordWrap: !current })
      },
    },
    {
      id: 'view.toggleLineNumbers',
      titleZh: '显示或隐藏行号',
      titleEn: 'Toggle Line Numbers',
      category: '视图',
      keywords: ['line numbers', 'hh'],
      run: async () => {
        const lang = docsStore.activeDoc?.languageId ?? 'plaintext'
        const current = settingsStore.resolveViewOptionsForLanguage(lang).lineNumbers
        await settingsStore.updateLanguageOverride(lang, { lineNumbers: !current })
      },
    },
    {
      id: 'view.toggleMinimap',
      titleZh: '显示或隐藏缩略图',
      titleEn: 'Toggle Minimap',
      category: '视图',
      keywords: ['minimap', 'slt'],
      run: async () => {
        const lang = docsStore.activeDoc?.languageId ?? 'plaintext'
        const current = settingsStore.resolveViewOptionsForLanguage(lang).minimap
        await settingsStore.updateLanguageOverride(lang, { minimap: !current })
      },
    },
    {
      id: 'view.toggleDistractionFree',
      titleZh: '切换专注模式',
      titleEn: 'Toggle Distraction Free Mode',
      category: '视图',
      keywords: ['focus', 'zen', 'zz'],
      run: () => {
        uiStore.distractionFree = !uiStore.distractionFree
        if (uiStore.distractionFree) uiStore.sidebarOpen = false
      },
    },
    {
      id: 'view.zoomIn',
      titleZh: '增大字号',
      titleEn: 'Increase Font Size',
      category: '视图',
      keywords: ['font', 'zoom', 'zd'],
      run: async () => {
        const isPlain = settingsStore.resolveViewOptionsForLanguage(
          docsStore.activeDoc?.languageId ?? 'plaintext',
        ).isPlainText
        await settingsStore.updateSettings((d) => {
          if (isPlain) d.appearance.plainTextFontSize = Math.min(36, d.appearance.plainTextFontSize + 1)
          else d.appearance.codeFontSize = Math.min(32, d.appearance.codeFontSize + 1)
        })
      },
    },
    {
      id: 'view.zoomOut',
      titleZh: '减小字号',
      titleEn: 'Decrease Font Size',
      category: '视图',
      keywords: ['font', 'zoom', 'jx'],
      run: async () => {
        const isPlain = settingsStore.resolveViewOptionsForLanguage(
          docsStore.activeDoc?.languageId ?? 'plaintext',
        ).isPlainText
        await settingsStore.updateSettings((d) => {
          if (isPlain) d.appearance.plainTextFontSize = Math.max(11, d.appearance.plainTextFontSize - 1)
          else d.appearance.codeFontSize = Math.max(10, d.appearance.codeFontSize - 1)
        })
      },
    },
    {
      id: 'view.zoomReset',
      titleZh: '重置字号',
      titleEn: 'Reset Font Size',
      category: '视图',
      run: async () => {
        await settingsStore.updateSettings((d) => {
          d.appearance.plainTextFontSize = 16
          d.appearance.codeFontSize = 14
        })
      },
    },
    {
      id: 'app.settings',
      titleZh: '打开手记设置',
      titleEn: 'Open Settings',
      category: '偏好',
      keywords: ['settings', 'preferences', 'sz'],
      run: () => ipc.openSettingsWindow(),
    },
    {
      id: 'app.checkForUpdates',
      titleZh: '检查应用更新',
      titleEn: 'Check for Updates',
      category: '偏好',
      keywords: ['update', 'upgrade', 'hot', 'release', 'gx', 'jcgx', '更新', '热更新'],
      run: async () => {
        await ipc.openSettingsWindow('general')
        await updaterStore.checkForUpdates(false)
      },
    },
    {
      id: 'companion.openQuickExtensions',
      titleZh: '打开快捷扩展 (QuickExtensions)',
      titleEn: 'Open QuickExtensions Companion',
      category: '偏好',
      keywords: ['quickextensions', 'companion', 'kj', 'kjkz', '快捷扩展'],
      run: async () => {
        const st = await companionStore.refreshQuickExtStatus()
        if (!st.installed) {
          docsStore.showToast('未检测到已安装的「快捷扩展 (QuickExtensions)」', true)
          return
        }
        try {
          await ipc.launchQuickExtensions()
        } catch (err) {
          docsStore.showToast(parseIpcError(err).message, true)
        }
      },
    },
    {
      id: 'companion.syncQuickExtensionsFavorites',
      titleZh: '从快捷扩展同步常用目录',
      titleEn: 'Sync Favorite Folders from QuickExtensions',
      category: '偏好',
      keywords: ['quickextensions', 'favorites', 'sync', 'tb', 'cyml', '常用目录'],
      run: async () => {
        const st = await companionStore.refreshQuickExtStatus()
        if (!st.installed) {
          docsStore.showToast('未检测到已安装的「快捷扩展 (QuickExtensions)」', true)
          return
        }
        try {
          const preview = await ipc.previewInstalledQuickExtFavorites()
          const folders = preview.items.map((x) => x.folder)
          if (folders.length === 0) {
            docsStore.showToast('快捷扩展中暂无常用目录可同步')
            return
          }
          await settingsStore.updateSettings((d) => {
            d.quickExtensions.importedFavorites = folders
            d.quickExtensions.showFavoriteFolders = true
            d.quickExtensions.lastImportedAt = new Date().toLocaleString('zh-CN')
          })
          docsStore.showToast(`已从快捷扩展同步 ${folders.length} 个常用目录`)
        } catch (err) {
          docsStore.showToast(parseIpcError(err).message, true)
        }
      },
    },

    ...Array.from({ length: 9 }, (_, idx) => ({
      id: `nav.tab.${idx + 1}`,
      titleZh: `切换到第 ${idx + 1} 个标签`,
      titleEn: `Switch to Tab ${idx + 1}`,
      category: '导航' as const,
      run: () => {
        const target = docsStore.docs[idx]
        if (target) docsStore.activateDocument(target.docId)
      },
    })),

    ...([0, 1, 2, 3] as PaneSlot[]).map((slot) => ({
      id: `view.focusPane.${slot + 1}`,
      titleZh: `切换焦点到第 ${slot + 1} 分栏`,
      titleEn: `Focus Pane Group ${slot + 1}`,
      category: '导航' as const,
      run: () => focusPaneBySlot(slot),
    })),
  ])
}

function onGlobalKeydown(ev: KeyboardEvent): void {
  if (imeComposing || ev.isComposing || ev.keyCode === 229) return

  if (ev.key === 'Escape') {
    if (uiStore.paletteMode) {
      ev.preventDefault()
      uiStore.closePalette()
      focusActiveEditor()
      return
    }
    if (uiStore.peekPanel) {
      ev.preventDefault()
      uiStore.peekPanel = null
      focusActiveEditor()
      return
    }
    if (uiStore.incrementalFindOpen) {
      ev.preventDefault()
      uiStore.incrementalFindOpen = false
      focusActiveEditor()
      return
    }
    if (uiStore.hunkInspect) {
      ev.preventDefault()
      uiStore.hunkInspect = null
      focusActiveEditor()
      return
    }
    if (
      uiStore.folderPopoverOpen ||
      uiStore.encodingPopoverOpen ||
      uiStore.languageMenuOpen ||
      uiStore.moreMenuOpen ||
      uiStore.layoutMenuOpen
    ) {
      ev.preventDefault()
      uiStore.closePopovers()
      focusActiveEditor()
      return
    }

    const modalOpen = Boolean(
      uiStore.saveSheet ||
        uiStore.closePrompt ||
        uiStore.saveErrorPrompt ||
        uiStore.unsupportedFilePrompt ||
        uiStore.exitUnsavedPrompt ||
        uiStore.exitFlushFailedPrompt ||
        uiStore.migrationConflict,
    )
    if (!modalOpen && uiStore.distractionFree) {
      const hasActiveMonacoOverlay = Boolean(
        document.querySelector(
          '.monaco-editor .find-widget.visible, .monaco-editor .suggest-widget.visible, .monaco-editor .parameter-hints-widget.visible',
        ),
      )
      const hasMultiCursor = (getFocusedEditor()?.getSelections()?.length ?? 0) > 1
      if (!hasActiveMonacoOverlay && !hasMultiCursor) {
        ev.preventDefault()
        ev.stopPropagation()
        uiStore.distractionFree = false
        focusActiveEditor()
        return
      }
    }
  }

  if (
    uiStore.saveSheet ||
    uiStore.closePrompt ||
    uiStore.saveErrorPrompt ||
    uiStore.unsupportedFilePrompt ||
    uiStore.exitUnsavedPrompt ||
    uiStore.exitFlushFailedPrompt ||
    uiStore.migrationConflict
  ) {
    return
  }

  const matched = chordMatcher.match(ev, settingsStore.isMac, effectiveBindings.value)
  if (matched === '__CHORD_PENDING__') {
    ev.preventDefault()
    return
  }
  if (matched) {
    ev.preventDefault()
    ev.stopPropagation()
    void executeCommand(matched)
  }
}

function onCompositionStart(): void {
  imeComposing = true
}

function onCompositionEnd(): void {
  imeComposing = false
}

function onWindowFocus(): void {
  void docsStore.checkExternalChangesForAll()
  if (workspaceStore.roots.length > 0) {
    void workspaceStore.refreshGitInfo()
  }
}

function onWindowBlur(): void {
  if (settingsStore.settings.autoSaveBoundFiles.mode === 'on_window_blur') {
    for (const d of docsStore.docs) {
      if (
        d.boundPath &&
        docsStore.isDirty(d) &&
        !d.externalConflict &&
        !d.isLargeFilePreview &&
        !docsStore.isSaveSheetOpenFor(d.docId)
      ) {
        void docsStore.saveBoundDocumentInPlace(d.docId)
      }
    }
  }
}

async function handlePrepareUpdateRelaunch(): Promise<void> {
  const dirtyDocs = docsStore.docs.filter(
    (d) => !d.isLargeFilePreview && (docsStore.isDirty(d) || (!d.boundPath && d.content.length > 0)),
  )

  if (!settingsStore.settings.keepDrafts && dirtyDocs.length > 0) {
    try {
      const win = getCurrentWindow()
      await win.show()
      await win.setFocus()
    } catch {
      // ignore focus error
    }
    docsStore.showToast(
      `更新包已校验就绪：当前已关闭草稿保留且有 ${dirtyDocs.length} 篇未保存修改，请先保存后再点击更新。`,
      true,
    )
    return
  }

  const flushOk = await docsStore.flushAllDirtyDrafts()
  if (!isSecondaryWindow) {
    const snap = docsStore.buildSessionSnapshot(uiStore.sidebarOpen, workspaceStore.roots)
    await ipc.saveSession(snap).catch(() => {})
  }

  if (!flushOk) {
    docsStore.showToast('写入草稿保护失败，已取消自动重启以防丢稿，请先手动保存。', true)
    return
  }

  try {
    await ipc.applyPreparedUpdateAndRelaunch()
  } catch (err) {
    docsStore.showToast(`启动更新替换失败：${parseIpcError(err).message}`, true)
  }
}

onMounted(async () => {
  await settingsStore.init()
  await updaterStore.init()
  if (!isSecondaryWindow) {
    void companionStore.refreshQuickExtStatus()
  }
  setupCommandRegistry()

  if (!isSecondaryWindow) {
    const mig = await ipc.getMigrationStatus().catch(() => null)
    if (mig?.report.status === 'conflict_pending') {
      uiStore.migrationConflict = mig.report
    } else if (mig?.report.status === 'failed_retryable' && mig.report.message) {
      docsStore.showToast(mig.report.message, true)
    } else if (mig?.settingsLoadWarning) {
      docsStore.showToast(mig.settingsLoadWarning, true)
    }
  }

  const restored = await docsStore.restoreSessionOrBlank(isSecondaryWindow)
  if (restored.workspaceRoots.length > 0) {
    await workspaceStore.openMultipleFolders(restored.workspaceRoots)
    uiStore.sidebarOpen =
      settingsStore.settings.sidebarUserPreference ?? restored.sidebarOpen ?? true
  } else {
    uiStore.sidebarOpen = settingsStore.settings.sidebarUserPreference ?? false
  }

  if (!isSecondaryWindow) {
    const pendingPaths = await ipc.consumePendingOpenPaths().catch(() => [])
    if (pendingPaths.length > 0) {
      await handleExternalPaths(pendingPaths)
    }
  }

  const curWin = getCurrentWindow()
  unlisteners.push(
    await curWin.listen<string[]>('frostnote:open-paths', (ev) => {
      void handleExternalPaths(ev.payload)
    }),
    await curWin.listen<{ commandId: string }>('frostnote:command', (ev) => {
      // 中文输入法组词期间禁止触发原生菜单全局命令
      if (imeComposing) return
      const modalBlocking = Boolean(
        uiStore.saveSheet ||
          uiStore.closePrompt ||
          uiStore.saveErrorPrompt ||
          uiStore.unsupportedFilePrompt ||
          uiStore.exitUnsavedPrompt ||
          uiStore.exitFlushFailedPrompt ||
          uiStore.migrationConflict,
      )
      if (modalBlocking) {
        if (uiStore.saveSheet && ev.payload.commandId === 'file.save') {
          uiStore.focusOpenSaveSheet()
        }
        return
      }
      void executeCommand(ev.payload.commandId)
    }),
  )

  if (!isSecondaryWindow) {
    unlisteners.push(
      await listen<void>('frostnote:request-close', () => {
        void handleGracefulExit()
      }),
      await listen<void>('frostnote:prepare-update-relaunch', () => {
        void handlePrepareUpdateRelaunch()
      }),
    )

    if (settingsStore.settings.autoCheckUpdates) {
      startupUpdateTimer = setTimeout(() => {
        void updaterStore.checkForUpdates(true)
      }, 2500)
    }
  }

  try {
    const unlistenDrop = await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop' && event.payload.paths.length > 0) {
        void handleExternalPaths(event.payload.paths)
      }
    })
    unlisteners.push(unlistenDrop)
  } catch {
    // non-Tauri environment
  }

  window.addEventListener('keydown', onGlobalKeydown, true)
  window.addEventListener('compositionstart', onCompositionStart, true)
  window.addEventListener('compositionend', onCompositionEnd, true)
  window.addEventListener('focus', onWindowFocus)
  window.addEventListener('blur', onWindowBlur)
})

onBeforeUnmount(() => {
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer)
  if (startupUpdateTimer) clearTimeout(startupUpdateTimer)
  setCommandExecutionHook(null)
  chordMatcher.reset()
  window.removeEventListener('keydown', onGlobalKeydown, true)
  window.removeEventListener('compositionstart', onCompositionStart, true)
  window.removeEventListener('compositionend', onCompositionEnd, true)
  window.removeEventListener('focus', onWindowFocus)
  window.removeEventListener('blur', onWindowBlur)
  for (const un of unlisteners) {
    un()
  }
  updaterStore.dispose()
  settingsStore.dispose()
})
</script>

<template>
  <div class="app-root" @click="uiStore.closePopovers()">
    <TitleBar
      v-if="!uiStore.distractionFree"
      @request-close-tab="handleCloseTabRequest"
    />

    <!-- 专注模式顶部安全拖拽条：与 48px 标题栏等高，彻底隔开红绿灯与右上角退出按钮，永不遮挡正文 -->
    <div
      v-else
      class="zen-topbar"
      data-tauri-drag-region
    >
      <div class="zen-topbar-spacer" data-tauri-drag-region />
      <button
        class="exit-zen-pill glass-capsule"
        title="退出专注模式 (Esc)"
        aria-label="退出专注模式"
        @click.stop="uiStore.distractionFree = false; focusActiveEditor()"
      >
        <span>退出专注模式</span>
        <kbd class="zen-esc-kbd">Esc</kbd>
      </button>
    </div>

    <div class="workspace-body">
      <Transition name="sidebar-float">
        <Sidebar v-if="sidebarVisible" />
      </Transition>

      <main
        class="editors-area"
        :class="['layout-' + docsStore.layoutMode, { 'with-floating-sidebar': sidebarVisible }]"
      >
        <div
          class="canvas-depth-veil"
          :class="{ visible: sidebarVisible }"
          aria-hidden="true"
        />
        <div
          v-for="slot in visibleSlots"
          :key="slot"
          class="pane-cell"
          :class="{ focused: docsStore.layoutMode !== 'single' && docsStore.focusedPaneSlot === slot }"
          @mousedown="docsStore.focusedPaneSlot = slot"
        >
          <div v-if="docsStore.layoutMode !== 'single'" class="pane-header">
            <select
              class="pane-doc-select"
              :value="docsStore.getDocForPane(slot)?.docId"
              @change="docsStore.setPaneDocument(slot, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="d in docsStore.docs" :key="d.docId" :value="d.docId">
                {{ d.title }}
              </option>
            </select>
            <button
              v-if="slot === visibleSlots[visibleSlots.length - 1]"
              class="icon-btn pane-close-btn"
              title="恢复单栏视图"
              @click.stop="docsStore.setLayoutMode('single')"
            >
              ×
            </button>
          </div>

          <template v-if="docsStore.getDocForPane(slot)">
            <LargeFileViewer
              v-if="docsStore.getDocForPane(slot)!.isLargeFilePreview"
              :doc="docsStore.getDocForPane(slot)!"
              @open-full-mode="(p) => docsStore.openFileFromPath(p, { forceFullMode: true })"
            />
            <div
              v-else
              class="pane-content-row"
              :class="{
                'md-split':
                  shouldShowMarkdownPreview(slot, docsStore.getDocForPane(slot)) &&
                  getPaneMarkdownPreviewMode(docsStore.getDocForPane(slot)) === 'split',
              }"
            >
              <EditorPane
                v-show="
                  !(
                    shouldShowMarkdownPreview(slot, docsStore.getDocForPane(slot)) &&
                    getPaneMarkdownPreviewMode(docsStore.getDocForPane(slot)) === 'preview'
                  )
                "
                :ref="(el) => setPaneRef(slot, el)"
                :pane="slot"
                :doc="docsStore.getDocForPane(slot)!"
                @scroll-interact="handleEditorScrollInteract(slot)"
                @scroll-sync="(snap) => handleEditorScrollSync(slot, snap)"
              />
              <MarkdownPreviewPane
                v-if="shouldShowMarkdownPreview(slot, docsStore.getDocForPane(slot))"
                :ref="(el) => setPreviewRef(slot, el)"
                :doc-id="docsStore.getDocForPane(slot)!.docId"
                :bound-path="docsStore.getDocForPane(slot)!.boundPath"
                :content="docsStore.getDocForPane(slot)!.content"
                :title="docsStore.getDocForPane(slot)!.title"
                :mode="
                  getPaneMarkdownPreviewMode(docsStore.getDocForPane(slot)) === 'preview'
                    ? 'preview'
                    : 'split'
                "
                @scroll-interact="handlePreviewScrollInteract(slot)"
                @scroll-sync="(snap) => handlePreviewScrollSync(slot, snap)"
                @ready="handlePreviewReady(slot)"
                @update:mode="
                  (m) => uiStore.setMarkdownPreviewMode(m, docsStore.getDocForPane(slot)?.docId)
                "
                @close="uiStore.setMarkdownPreviewMode('off', docsStore.getDocForPane(slot)?.docId)"
              />
            </div>
          </template>
        </div>
      </main>
    </div>

    <StatusBar v-if="!uiStore.distractionFree" />

    <DynamicIslandToast
      :toast="docsStore.toastMessage"
      :saving="activeDoc?.saveStatus === 'saving'"
    />

    <PeekAndIncrementalOverlay />
    <CommandPalette />
    <SaveSheet />
    <DialogsOverlay />
  </div>
</template>

<style scoped>
.app-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--bg-canvas);
  background-image: var(--workspace-backdrop);
}

.workspace-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
  background-color: transparent;
}

.editors-area {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: grid;
  overflow: hidden;
  gap: 1px;
  background: var(--border-hairline);
  transition:
    margin 260ms var(--ease-apple-out),
    border-radius 260ms var(--ease-apple-out),
    box-shadow 260ms var(--ease-apple-out),
    border-color 260ms var(--ease-apple-out);
}

.editors-area.with-floating-sidebar {
  margin: 8px;
  border-radius: var(--radius-shell, 14px);
  border: 1px solid var(--border-control);
  box-shadow: var(--canvas-floating-shadow, 0 4px 20px rgba(0, 0, 0, 0.06));
}

/* 悬浮侧栏展开时为主画布叠加轻微景深层（不改动 Monaco 容器 transform 以保护光标命中精度） */
.canvas-depth-veil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 6;
  opacity: 0;
  background: linear-gradient(
    90deg,
    var(--canvas-depth-edge, rgba(15, 23, 42, 0.045)) 0%,
    rgba(15, 23, 42, 0.012) 22%,
    transparent 52%
  );
  transition: opacity 280ms var(--ease-apple-out);
}

.canvas-depth-veil.visible {
  opacity: 1;
}

.pane-content-row {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.pane-content-row.md-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1px;
  background: var(--border-hairline);
}

.editors-area.layout-single {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr;
}

.editors-area.layout-cols-2 {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr;
}

.editors-area.layout-rows-2 {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr 1fr;
}

.editors-area.layout-grid-2x2 {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
}

.pane-cell {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
  overflow: hidden;
}

.pane-cell.focused .pane-header {
  border-bottom-color: var(--accent);
}

.pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 30px;
  padding: 0 8px;
  background: var(--bg-statusbar);
  border-bottom: 1px solid var(--border-hairline);
  flex-shrink: 0;
}

.pane-doc-select {
  height: 22px;
  padding: 0 6px;
  font-size: 11.5px;
  max-width: 240px;
}

.pane-close-btn {
  width: 22px;
  height: 22px;
}

.zen-topbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: var(--titlebar-height);
  padding: 0 14px;
  background: var(--bg-canvas);
  flex-shrink: 0;
  z-index: 30;
}

.zen-topbar-spacer {
  flex: 1;
  height: 100%;
}

.exit-zen-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px 0 12px;
  border-radius: 999px;
  font-size: 11.5px;
  color: var(--text-secondary);
  opacity: 0.62;
  transition: opacity 160ms var(--ease-apple-out), color 160ms ease, transform 120ms var(--ease-apple-out);
  flex-shrink: 0;
}

.exit-zen-pill:hover {
  opacity: 1;
  color: var(--text-primary);
}

.exit-zen-pill:active {
  transform: scale(0.96);
}

.zen-esc-kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--bg-badge);
  color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
  .editors-area,
  .canvas-depth-veil,
  .exit-zen-pill {
    transition: none;
  }
}
</style>
