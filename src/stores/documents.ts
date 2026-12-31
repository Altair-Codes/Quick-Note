import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ipc, parseIpcError } from '../ipc/bridge'
import { useSettingsStore } from './settings'
import { useUiStore, type SaveFlowResult, type SaveSheetMode } from './ui'
import { detectLanguageFromFilename } from '../editor/languages'
import {
  applyFormatToFilename,
  detectFormatFromFilename,
  getDefaultFormatIdForLanguage,
  normalizeClientExtension,
  suggestFormatFromContent,
} from '../editor/formats'
import {
  computeTextStats,
  disposeMonacoModel,
  ensureMonacoModel,
  setModelContentExternally,
  setModelLanguage,
  type PaneSlot,
} from '../editor/monaco-adapter'
import type {
  DiffBaseMode,
  DraftSummary,
  EditorDocument,
  EncodingSpec,
  ExplicitConflictResolution,
  FileIdentity,
  LayoutMode,
  LineEnding,
  SessionSnapshot,
  SessionTabState,
} from '../types/models'

interface ClosedTabEntry {
  title: string
  userSetTitle: boolean
  preferredFormatId: string | null
  boundPath: string | null
  content: string
  encoding: EncodingSpec
  lineEnding: LineEnding
  languageId: string
  overrideSaveDir: string | null
}

function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `doc-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}

export function basenameOf(path: string): string {
  const normalized = path.replace(/[\\/]+$/, '')
  const parts = normalized.split(/[/\\]/)
  return parts[parts.length - 1] || path
}

export function dirnameOf(path: string): string {
  const normalized = path.replace(/[\\/]+$/, '')
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
  return idx > 0 ? normalized.slice(0, idx) : normalized
}

export function joinDirAndName(dir: string, name: string): string {
  if (!dir) return name
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  const cleanDir = dir.replace(/[\\/]+$/, '')
  return `${cleanDir}${sep}${name}`
}

function isLegacyDefaultUntitledTitle(title: string): boolean {
  const trimmed = title.trim()
  return trimmed === '未命名' || /^未命名\.[a-zA-Z0-9._-]+$/.test(trimmed)
}

export const useDocumentsStore = defineStore('documents', () => {
  const settingsStore = useSettingsStore()
  const uiStore = useUiStore()

  const docs = ref<EditorDocument[]>([])
  const activeDocId = ref<string | null>(null)
  const layoutMode = ref<LayoutMode>('single')
  const paneDocIds = ref<[string | null, string | null, string | null, string | null]>([
    null,
    null,
    null,
    null,
  ])
  const focusedPaneSlot = ref<PaneSlot>(0)
  const selectedTabIds = ref<string[]>([])
  const lastClickedTabId = ref<string | null>(null)

  const closedTabs = ref<ClosedTabEntry[]>([])
  const savedDraftSummaries = ref<DraftSummary[]>([])
  const toastMessage = ref<{ text: string; isError: boolean } | null>(null)

  const draftDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const draftThrottleDeadlines = new Map<string, number>()
  const autoSaveTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const saveChains = new Map<string, Promise<unknown>>()

  const activeDoc = computed(
    () => docs.value.find((d) => d.docId === activeDocId.value) ?? docs.value[0] ?? null,
  )

  const splitOpen = computed({
    get: () => layoutMode.value !== 'single',
    set: (val: boolean) => {
      setLayoutMode(val ? 'cols-2' : 'single')
    },
  })

  const secondaryDocId = computed({
    get: () => paneDocIds.value[1],
    set: (id: string | null) => {
      paneDocIds.value[1] = id
    },
  })

  const secondaryDoc = computed(
    () => docs.value.find((d) => d.docId === paneDocIds.value[1]) ?? null,
  )

  const visiblePaneSlots = computed<PaneSlot[]>(() => {
    switch (layoutMode.value) {
      case 'single':
        return [0]
      case 'cols-2':
      case 'rows-2':
        return [0, 1]
      case 'grid-2x2':
        return [0, 1, 2, 3]
    }
  })

  const hasMultipleTabs = computed(() => docs.value.length > 1)

  function showToast(text: string, isError = false): void {
    toastMessage.value = { text, isError }
    setTimeout(() => {
      if (toastMessage.value?.text === text) {
        toastMessage.value = null
      }
    }, isError ? 5200 : 2800)
  }

  function isDirty(doc: EditorDocument): boolean {
    return doc.revision !== doc.savedRevision
  }

  function isUntouchedBlank(doc: EditorDocument): boolean {
    return !doc.boundPath && doc.content.length === 0 && doc.revision === doc.savedRevision
  }

  function isSaveSheetOpenFor(docId: string): boolean {
    return uiStore.saveSheet?.docId === docId
  }

  function getDocForPane(slot: PaneSlot): EditorDocument | null {
    const targetId = slot === 0 ? activeDocId.value : paneDocIds.value[slot]
    return (
      docs.value.find((d) => d.docId === targetId) ??
      activeDoc.value ??
      docs.value[0] ??
      null
    )
  }

  function setPaneDocument(slot: PaneSlot, docId: string): void {
    if (slot === 0) {
      activeDocId.value = docId
    }
    paneDocIds.value[slot] = docId
  }

  function activateDocument(docId: string): void {
    activeDocId.value = docId
    paneDocIds.value[focusedPaneSlot.value] = docId
    if (focusedPaneSlot.value === 0) {
      paneDocIds.value[0] = docId
    }
  }

  function setLayoutMode(next: LayoutMode): void {
    layoutMode.value = next
    const fallback = activeDocId.value ?? docs.value[0]?.docId ?? null
    paneDocIds.value[0] = fallback
    const count = next === 'single' ? 1 : next === 'grid-2x2' ? 4 : 2
    for (let i = 1; i < count; i++) {
      const existing = paneDocIds.value[i]
      if (!existing || !docs.value.some((d) => d.docId === existing)) {
        const candidate = docs.value[i]?.docId ?? fallback
        paneDocIds.value[i] = candidate
      }
    }
    if (focusedPaneSlot.value >= count) {
      focusedPaneSlot.value = 0
    }
  }

  function toggleSplitView(): void {
    setLayoutMode(layoutMode.value === 'single' ? 'cols-2' : 'single')
  }

  // ===== 标签多选 =====
  function handleTabClick(docId: string, opts: { metaOrCtrl: boolean; shift: boolean }): void {
    if (opts.metaOrCtrl) {
      if (selectedTabIds.value.includes(docId)) {
        selectedTabIds.value = selectedTabIds.value.filter((id) => id !== docId)
      } else {
        if (selectedTabIds.value.length === 0 && activeDocId.value) {
          selectedTabIds.value = [activeDocId.value, docId]
        } else {
          selectedTabIds.value = [...selectedTabIds.value, docId]
        }
      }
      lastClickedTabId.value = docId
      return
    }

    if (opts.shift && lastClickedTabId.value) {
      const a = docs.value.findIndex((d) => d.docId === lastClickedTabId.value)
      const b = docs.value.findIndex((d) => d.docId === docId)
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        selectedTabIds.value = docs.value.slice(lo, hi + 1).map((d) => d.docId)
        return
      }
    }

    selectedTabIds.value = []
    lastClickedTabId.value = docId
    activateDocument(docId)
  }

  function clearTabSelection(): void {
    selectedTabIds.value = []
  }

  function splitSelectedTabs(): void {
    const ids = selectedTabIds.value.filter((id) => docs.value.some((d) => d.docId === id))
    if (ids.length < 2) return
    if (ids.length >= 3) {
      layoutMode.value = 'grid-2x2'
      activeDocId.value = ids[0]
      paneDocIds.value = [ids[0], ids[1], ids[2], ids[3] ?? ids[0]]
    } else {
      layoutMode.value = 'cols-2'
      activeDocId.value = ids[0]
      paneDocIds.value = [ids[0], ids[1], null, null]
    }
    selectedTabIds.value = []
  }

  // ===== 书签管理 =====
  function toggleBookmarkOnLine(docId: string, lineNumber: number): boolean {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return false
    const idx = doc.bookmarks.indexOf(lineNumber)
    if (idx >= 0) {
      doc.bookmarks.splice(idx, 1)
      return false
    }
    doc.bookmarks.push(lineNumber)
    doc.bookmarks.sort((a, b) => a - b)
    return true
  }

  function nextBookmarkLine(docId: string, currentLine: number): number | null {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || doc.bookmarks.length === 0) return null
    return doc.bookmarks.find((ln) => ln > currentLine) ?? doc.bookmarks[0]
  }

  function prevBookmarkLine(docId: string, currentLine: number): number | null {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || doc.bookmarks.length === 0) return null
    const earlier = [...doc.bookmarks].reverse().find((ln) => ln < currentLine)
    return earlier ?? doc.bookmarks[doc.bookmarks.length - 1]
  }

  function clearBookmarks(docId: string): void {
    const doc = docs.value.find((d) => d.docId === docId)
    if (doc) doc.bookmarks = []
  }

  // ===== 行级差异基线切换（磁盘 / Git 暂存区 / Git HEAD） =====
  async function setDiffBaseMode(docId: string, mode: DiffBaseMode): Promise<boolean> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return false

    if (mode === 'disk') {
      doc.diffBaseMode = 'disk'
      doc.diffBaseText = doc.diskBaseText
      return true
    }

    if (!doc.boundPath) {
      showToast('未保存的新文档暂无 Git 历史版本可对比', true)
      return false
    }

    try {
      const rev = await ipc.getGitFileRevision(
        doc.boundPath,
        mode === 'git_index' ? 'index' : 'head',
      )
      doc.diffBaseMode = mode
      doc.diffBaseText = rev
      showToast(mode === 'git_index' ? '已切换差异基线：Git 暂存区' : '已切换差异基线：Git HEAD')
      return true
    } catch (err) {
      showToast(parseIpcError(err).message, true)
      return false
    }
  }

  function createBlankDocument(opts?: {
    overrideSaveDir?: string | null
    treeTargetDir?: string | null
    activate?: boolean
  }): EditorDocument {
    // 区分临时标题与磁盘文件名：新稿不预设后缀，首次保存时由保存面板确认格式
    const defaultExt = normalizeClientExtension(settingsStore.settings.defaultExtension)
    const initialLanguageId = defaultExt
      ? detectLanguageFromFilename(`untitled.${defaultExt}`)
      : 'plaintext'
    const doc: EditorDocument = {
      docId: genId(),
      title: '未命名',
      userSetTitle: false,
      preferredFormatId: null,
      boundPath: null,
      overrideSaveDir: opts?.overrideSaveDir ?? null,
      treeTargetDir: opts?.treeTargetDir ?? null,
      content: '',
      diskBaseText: null,
      diffBaseMode: 'disk',
      diffBaseText: null,
      encoding: settingsStore.settings.defaultEncoding,
      lineEnding: settingsStore.settings.defaultLineEnding,
      languageId: initialLanguageId,
      revision: 0,
      savedRevision: 0,
      draftSavedRevision: null,
      saveStatus: 'idle',
      saveError: null,
      saveErrorCode: null,
      identity: null,
      pinned: false,
      bookmarks: [],
      cursorLine: 1,
      cursorColumn: 1,
      scrollTop: 0,
      selectionCount: 1,
      selectedCharCount: 0,
      wordCount: 0,
      charCount: 0,
      isLargeFilePreview: false,
      largeFileReason: null,
      largeFileTotalBytes: 0,
      externalConflict: null,
      hadEncodingReplacement: false,
      hasMixedLineEndings: false,
      xmlDeclaredEncoding: null,
      isRtfSource: false,
    }
    ensureMonacoModel(doc.docId, '', doc.languageId)
    docs.value.push(doc)
    if (opts?.activate !== false) {
      activateDocument(doc.docId)
    }
    return doc
  }

  async function openFileFromPath(
    path: string,
    opts?: {
      forcedEncoding?: EncodingSpec | null
      forceFullMode?: boolean
      lineNumber?: number
      column?: number
    },
  ): Promise<EditorDocument | null> {
    const existing = docs.value.find((d) => d.boundPath === path)
    if (existing && !opts?.forcedEncoding && !opts?.forceFullMode) {
      activateDocument(existing.docId)
      return existing
    }

    try {
      if (!opts?.forceFullMode) {
        const inspection = await ipc.inspectFile(path)
        if (inspection.unsupportedKind) {
          uiStore.unsupportedFilePrompt = {
            path,
            kind: inspection.unsupportedKind,
            reason:
              inspection.unsupportedReason ?? '此格式暂不支持直接文本编辑，可使用系统默认应用打开。',
          }
          return null
        }

        if (inspection.recommendChunkedPreview) {
          if (existing) {
            existing.isLargeFilePreview = true
            existing.largeFileReason = inspection.reason
            existing.largeFileTotalBytes = inspection.totalBytes
            activateDocument(existing.docId)
            return existing
          }
          const title = basenameOf(path)
          const doc: EditorDocument = {
            docId: genId(),
            title,
            userSetTitle: true,
            preferredFormatId: null,
            boundPath: path,
            overrideSaveDir: null,
            treeTargetDir: null,
            content: '',
            diskBaseText: null,
            diffBaseMode: 'disk',
            diffBaseText: null,
            encoding: 'utf8',
            lineEnding: 'lf',
            languageId: detectLanguageFromFilename(title),
            revision: 0,
            savedRevision: 0,
            draftSavedRevision: null,
            saveStatus: 'saved',
            saveError: null,
            saveErrorCode: null,
            identity: null,
            pinned: false,
            bookmarks: [],
            cursorLine: 1,
            cursorColumn: 1,
            scrollTop: 0,
            selectionCount: 1,
            selectedCharCount: 0,
            wordCount: 0,
            charCount: 0,
            isLargeFilePreview: true,
            largeFileReason: inspection.reason,
            largeFileTotalBytes: inspection.totalBytes,
            externalConflict: null,
            hadEncodingReplacement: false,
            hasMixedLineEndings: false,
            xmlDeclaredEncoding: null,
            isRtfSource: false,
          }
          replaceSingleUntouchedBlankIfNeeded(doc)
          activateDocument(doc.docId)
          await settingsStore.recordRecentFile(path)
          return doc
        }
      }

      const loaded = await ipc.openFile(path, opts?.forcedEncoding ?? null)
      const stats = computeTextStats(loaded.text)

      if (existing) {
        existing.content = loaded.text
        existing.diskBaseText = loaded.text
        if (existing.diffBaseMode === 'disk') existing.diffBaseText = loaded.text
        existing.encoding = loaded.encoding
        existing.lineEnding = loaded.lineEnding
        existing.identity = loaded.identity
        existing.revision += 1
        existing.savedRevision = existing.revision
        existing.draftSavedRevision = null
        existing.saveStatus = 'saved'
        existing.saveError = null
        existing.saveErrorCode = null
        existing.externalConflict = null
        existing.isLargeFilePreview = false
        existing.largeFileReason = null
        existing.hadEncodingReplacement = loaded.hadReplacement
        existing.hasMixedLineEndings = loaded.hasMixedLineEndings
        existing.xmlDeclaredEncoding = loaded.xmlDeclaredEncoding
        existing.isRtfSource = loaded.isRtfSource
        existing.wordCount = stats.wordCount
        existing.charCount = stats.charCount
        ensureMonacoModel(existing.docId, loaded.text, existing.languageId)
        setModelContentExternally(existing.docId, loaded.text)
        activateDocument(existing.docId)
        return existing
      }

      const title = basenameOf(loaded.path)
      const languageId = detectLanguageFromFilename(title)
      const doc: EditorDocument = {
        docId: genId(),
        title,
        userSetTitle: true,
        preferredFormatId: null,
        boundPath: loaded.path,
        overrideSaveDir: null,
        treeTargetDir: null,
        content: loaded.text,
        diskBaseText: loaded.text,
        diffBaseMode: 'disk',
        diffBaseText: loaded.text,
        encoding: loaded.encoding,
        lineEnding: loaded.lineEnding,
        languageId,
        revision: 0,
        savedRevision: 0,
        draftSavedRevision: null,
        saveStatus: 'saved',
        saveError: null,
        saveErrorCode: null,
        identity: loaded.identity,
        pinned: false,
        bookmarks: [],
        cursorLine: opts?.lineNumber ?? 1,
        cursorColumn: opts?.column ?? 1,
        scrollTop: 0,
        selectionCount: 1,
        selectedCharCount: 0,
        wordCount: stats.wordCount,
        charCount: stats.charCount,
        isLargeFilePreview: false,
        largeFileReason: null,
        largeFileTotalBytes: loaded.identity.byteLen,
        externalConflict: null,
        hadEncodingReplacement: loaded.hadReplacement,
        hasMixedLineEndings: loaded.hasMixedLineEndings,
        xmlDeclaredEncoding: loaded.xmlDeclaredEncoding,
        isRtfSource: loaded.isRtfSource,
      }
      ensureMonacoModel(doc.docId, doc.content, doc.languageId)
      replaceSingleUntouchedBlankIfNeeded(doc)
      activateDocument(doc.docId)
      await settingsStore.recordRecentFile(loaded.path)
      if (loaded.isRtfSource) {
        showToast('已以 RTF 纯文本源码模式打开（非富文本渲染）')
      } else if (loaded.hadReplacement) {
        showToast('文件解码出现替换字符，建议点击右下角编码按原编码重新打开以避免有损覆盖', true)
      }
      return doc
    } catch (err) {
      const parsed = parseIpcError(err)
      if (parsed.code === 'unsupported_file_format') {
        uiStore.unsupportedFilePrompt = {
          path,
          kind: 'binary',
          reason: parsed.message,
        }
        return null
      }
      showToast(`打开文件失败：${parsed.message}`, true)
      return null
    }
  }

  function replaceSingleUntouchedBlankIfNeeded(newDoc: EditorDocument): void {
    if (docs.value.length === 1 && isUntouchedBlank(docs.value[0])) {
      const oldId = docs.value[0].docId
      disposeMonacoModel(oldId)
      docs.value.splice(0, 1, newDoc)
      for (let i = 0; i < 4; i++) {
        if (paneDocIds.value[i] === oldId) paneDocIds.value[i] = newDoc.docId
      }
    } else {
      docs.value.push(newDoc)
    }
  }

  function onContentChanged(docId: string, nextContent: string): void {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || doc.isLargeFilePreview) return
    if (doc.content === nextContent) return

    doc.content = nextContent
    doc.revision += 1
    doc.saveError = null
    doc.saveErrorCode = null
    const stats = computeTextStats(nextContent)
    doc.wordCount = stats.wordCount
    doc.charCount = stats.charCount

    // 新改动立即重置旧的 saved / draft_saved / error 状态，杜绝虚假“草稿已保留”
    if (
      doc.saveStatus === 'saved' ||
      doc.saveStatus === 'draft_saved' ||
      doc.saveStatus === 'error'
    ) {
      doc.saveStatus = 'idle'
    }

    if (settingsStore.settings.keepDrafts) {
      scheduleDraftFlush(doc.docId)
    }

    const autoMode = settingsStore.settings.autoSaveBoundFiles
    if (
      autoMode.mode === 'after_delay' &&
      doc.boundPath &&
      !doc.externalConflict &&
      !isSaveSheetOpenFor(doc.docId)
    ) {
      const prev = autoSaveTimers.get(doc.docId)
      if (prev) clearTimeout(prev)
      autoSaveTimers.set(
        doc.docId,
        setTimeout(() => {
          autoSaveTimers.delete(doc.docId)
          if (!isSaveSheetOpenFor(doc.docId) && doc.boundPath && !doc.externalConflict) {
            void saveBoundDocumentInPlace(doc.docId)
          }
        }, autoMode.delay_ms),
      )
    }
  }

  function scheduleDraftFlush(docId: string): void {
    const prev = draftDebounceTimers.get(docId)
    if (prev) clearTimeout(prev)

    const now = Date.now()
    const deadline = draftThrottleDeadlines.get(docId) ?? now + 5000
    draftThrottleDeadlines.set(docId, deadline)
    const delay = Math.max(0, Math.min(1000, deadline - now))

    draftDebounceTimers.set(
      docId,
      setTimeout(() => {
        draftDebounceTimers.delete(docId)
        draftThrottleDeadlines.delete(docId)
        void flushDraftNow(docId)
      }, delay),
    )
  }

  async function flushDraftNow(docId: string): Promise<boolean> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || doc.isLargeFilePreview) return true
    if (!settingsStore.settings.keepDrafts) return true
    if (!isDirty(doc) && !doc.boundPath && doc.content.length === 0) return true
    if (!isDirty(doc)) return true

    const snapshotRev = doc.revision
    const snapshotContent = doc.content

    try {
      await ipc.saveDraft({
        docId: doc.docId,
        title: doc.title,
        boundPath: doc.boundPath,
        overrideSaveDir: doc.overrideSaveDir,
        treeTargetDir: doc.treeTargetDir,
        content: snapshotContent,
        encoding: doc.encoding,
        lineEnding: doc.lineEnding,
        languageId: doc.languageId,
        revision: snapshotRev,
        baseDiskHash: doc.identity?.blake3Hash ?? null,
        updatedAtMs: Date.now(),
      })

      // 异步回执竞态保护：若写入草稿期间该文档已经正式保存成功，立即清理草稿，不让已保存文件重现于草稿列表
      if (!isDirty(doc)) {
        await ipc.removeDraft(doc.docId).catch(() => {})
        await refreshDraftSummaries()
        return true
      }

      // 仅当本次成功写入的版本号匹配当前最新版本时，才标记“草稿已保留”
      if (doc.revision === snapshotRev && doc.saveStatus !== 'saving') {
        doc.draftSavedRevision = snapshotRev
        doc.saveStatus = 'draft_saved'
      }
      await refreshDraftSummaries()
      return true
    } catch (err) {
      console.error('写入本地恢复草稿失败:', err)
      return false
    }
  }

  async function flushAllDirtyDrafts(): Promise<boolean> {
    for (const timer of draftDebounceTimers.values()) {
      clearTimeout(timer)
    }
    draftDebounceTimers.clear()
    draftThrottleDeadlines.clear()

    let allOk = true
    for (const doc of docs.value) {
      if (isDirty(doc) || (!doc.boundPath && doc.content.length > 0)) {
        const ok = await flushDraftNow(doc.docId)
        if (!ok) allOk = false
      }
    }
    return allOk
  }

  async function refreshDraftSummaries(): Promise<void> {
    try {
      savedDraftSummaries.value = await ipc.listDrafts()
    } catch {
      // ignore
    }
  }

  function enqueueSave<T>(docId: string, fn: () => Promise<T>): Promise<T> {
    const prev = saveChains.get(docId) ?? Promise.resolve()
    const next = prev.then(fn, fn)
    saveChains.set(docId, next)
    next.finally(() => {
      if (saveChains.get(docId) === next) {
        saveChains.delete(docId)
      }
    })
    return next
  }

  /**
   * 为保存面板准备初始状态（不修改原文档任何属性，重复打开/切换格式/取消均不消耗序号）。
   */
  async function prepareSaveSheetParams(doc: EditorDocument, mode: SaveSheetMode) {
    const candidate = await ipc.suggestSaveCandidate(doc.content).catch(() => ({
      stem: `随记 ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}`,
      defaultDir: settingsStore.effectiveDefaultSaveDir,
      isSystemDefaultDir: !settingsStore.settings.defaultSaveDir?.trim(),
    }))

    // 1. 决定默认目录及是否保留系统默认来源（用于首次按需创建“文稿/随手笔记”）
    let targetDir: string
    let useSystemDefaultDir = false
    if (doc.boundPath) {
      targetDir = dirnameOf(doc.boundPath)
      useSystemDefaultDir = false
    } else if (doc.overrideSaveDir) {
      targetDir = doc.overrideSaveDir
      useSystemDefaultDir = false
    } else if (doc.treeTargetDir) {
      targetDir = doc.treeTargetDir
      useSystemDefaultDir = false
    } else {
      targetDir = candidate.defaultDir || settingsStore.effectiveDefaultSaveDir
      useSystemDefaultDir = candidate.isSystemDefaultDir
    }

    // 2. 决定预选格式、自定义后缀与候选文件名（严格遵守第 4.2 节优先级）
    let formatId: string
    let customExt = ''
    let initialName: string
    let contentSuggestion: { formatId: string; reason: string } | null = null
    let usedSequenceSuggestion = false

    const globalFormatId =
      settingsStore.settings.defaultFormatId ||
      detectFormatFromFilename(`a.${settingsStore.settings.defaultExtension || 'txt'}`).formatId
    const globalCustomExt =
      globalFormatId === 'custom'
        ? normalizeClientExtension(settingsStore.settings.defaultExtension)
        : ''

    if (doc.boundPath) {
      const detected = detectFormatFromFilename(doc.title)
      formatId = detected.formatId
      customExt = detected.customExt
      initialName = doc.title
    } else if (doc.userSetTitle && !isLegacyDefaultUntitledTitle(doc.title)) {
      const detected = detectFormatFromFilename(doc.title)
      if (detected.ext || detected.formatId !== 'exact') {
        formatId = detected.formatId
        customExt = detected.customExt
        initialName = doc.title
      } else {
        formatId =
          doc.preferredFormatId ??
          (doc.languageId !== 'plaintext'
            ? getDefaultFormatIdForLanguage(doc.languageId, globalFormatId)
            : globalFormatId)
        customExt = formatId === 'custom' ? globalCustomExt : ''
        initialName = applyFormatToFilename(doc.title, formatId, customExt)
      }
    } else {
      // 未绑定且无主动命名：本篇选择格式 > 手动语言 > 轻量内容建议 > 全局默认格式
      const heuristic = suggestFormatFromContent(doc.content)
      if (doc.preferredFormatId) {
        formatId = doc.preferredFormatId
      } else if (doc.languageId !== 'plaintext') {
        formatId = getDefaultFormatIdForLanguage(doc.languageId, globalFormatId)
      } else if (heuristic) {
        formatId = heuristic.formatId
        contentSuggestion = heuristic
      } else {
        formatId = globalFormatId
      }
      customExt = formatId === 'custom' ? globalCustomExt : ''
      initialName = applyFormatToFilename(candidate.stem, formatId, customExt)
      usedSequenceSuggestion = settingsStore.settings.namingRule === 'sequential'
    }

    return {
      docId: doc.docId,
      mode,
      initialName,
      targetDir,
      useSystemDefaultDir,
      formatId,
      customExt,
      encoding: doc.encoding,
      lineEnding: doc.lineEnding,
      contentSuggestion,
      usedSequenceSuggestion,
    }
  }

  /**
   * 已有路径文档直接原地原子写回（普通 ⌘S 及后台自动保存共用）。
   */
  async function saveBoundDocumentInPlace(
    docId: string,
    opts?: { forceOverwrite?: boolean },
  ): Promise<{
    ok: boolean
    errorCode?: string
    errorMessage?: string
  }> {
    return enqueueSave(docId, async () => {
      const doc = docs.value.find((d) => d.docId === docId)
      if (!doc || !doc.boundPath) return { ok: false, errorMessage: '文档尚未绑定磁盘路径' }
      if (doc.isLargeFilePreview) {
        showToast('大文件当前处于只读分块预览模式，禁止截断保存；如需编辑请切换完整模式。', true)
        return { ok: false, errorCode: 'large_file_readonly' }
      }

      const targetRevision = doc.revision
      const savedContentSnapshot = doc.content
      doc.saveStatus = 'saving'
      doc.saveError = null
      doc.saveErrorCode = null

      try {
        const res = await ipc.saveDocument({
          docId: doc.docId,
          origin: {
            boundPath: doc.boundPath,
            overrideSaveDir: null,
            treeTargetDir: null,
          },
          text: savedContentSnapshot,
          encoding: doc.encoding,
          lineEnding: doc.lineEnding,
          revision: targetRevision,
          expectedIdentity: doc.identity,
          forceOverwrite: opts?.forceOverwrite ?? false,
        })

        doc.boundPath = res.outcome.path
        doc.title = basenameOf(res.outcome.path)
        doc.identity = res.outcome.identity
        doc.encoding = res.outcome.encoding
        doc.lineEnding = res.outcome.lineEnding
        doc.diskBaseText = savedContentSnapshot
        if (doc.diffBaseMode === 'disk') doc.diffBaseText = savedContentSnapshot
        doc.externalConflict = null

        if (res.savedRevision === doc.revision) {
          doc.savedRevision = res.savedRevision
          doc.draftSavedRevision = null
          doc.saveStatus = 'saved'
          await ipc.removeDraft(doc.docId).catch(() => {})
          await refreshDraftSummaries()
        } else {
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'idle'
          if (settingsStore.settings.keepDrafts) {
            scheduleDraftFlush(doc.docId)
          }
        }

        await settingsStore.recordRecentFile(res.outcome.path)
        return { ok: true }
      } catch (err) {
        const parsed = parseIpcError(err)
        doc.saveStatus = 'error'
        doc.saveError = parsed.message
        doc.saveErrorCode = parsed.code

        if (parsed.code === 'external_conflict' && parsed.conflictDiskText != null) {
          doc.externalConflict = {
            diskText: parsed.conflictDiskText,
            diskHash: parsed.conflictDiskHash ?? '',
            encoding: doc.encoding,
            lineEnding: doc.lineEnding,
          }
        }

        if (settingsStore.settings.keepDrafts) {
          void flushDraftNow(doc.docId)
        }
        return { ok: false, errorCode: parsed.code, errorMessage: parsed.message }
      }
    })
  }

  /**
   * 统一由 SaveSheet 提交至后端的受控落盘方法：
   * - `save_copy` 只输出副本，不改当前标签绑定、不清除外部冲突、不改变 dirty；
   * - `first_save` / `save_confirm` / `save_as` 成功后按实际路径更新标题、语法、编码、换行、最近记录，保留撤销历史与选区；
   * - 失败或重名不改动原文档任何属性，并把详细错误与冲突身份回传给面板展示。
   */
  async function executeSaveToTarget(params: {
    docId: string
    mode: SaveSheetMode
    targetDir: string
    filename: string
    useSystemDefaultDir: boolean
    encoding: EncodingSpec
    lineEnding: LineEnding
    conflictResolution: ExplicitConflictResolution
    forceOverwriteBound?: boolean
    consumeSequenceCounter?: boolean
  }): Promise<{
    ok: boolean
    savedPath?: string
    errorCode?: string
    errorMessage?: string
    existingIdentity?: FileIdentity | null
    suggestedCopyName?: string | null
    targetPath?: string | null
  }> {
    return enqueueSave(params.docId, async () => {
      const doc = docs.value.find((d) => d.docId === params.docId)
      if (!doc) return { ok: false, errorMessage: '文档不存在' }
      if (doc.isLargeFilePreview) {
        return {
          ok: false,
          errorCode: 'large_file_readonly',
          errorMessage: '大文件当前处于只读分块预览模式，禁止截断保存。',
        }
      }

      const targetRevision = doc.revision
      const snapshot = doc.content
      const isCopyOnly = params.mode === 'save_copy'
      const prevStatus = doc.saveStatus

      if (!isCopyOnly) {
        doc.saveStatus = 'saving'
        doc.saveError = null
        doc.saveErrorCode = null
      }

      try {
        const res = await ipc.saveToTarget({
          docId: doc.docId,
          targetDir: params.targetDir,
          filename: params.filename,
          useSystemDefaultDir: params.useSystemDefaultDir,
          text: snapshot,
          encoding: params.encoding,
          lineEnding: params.lineEnding,
          revision: targetRevision,
          conflictResolution: params.conflictResolution,
          currentBoundPath: isCopyOnly ? null : doc.boundPath,
          expectedBoundIdentity: isCopyOnly ? null : doc.identity,
          forceOverwriteBound: params.forceOverwriteBound ?? false,
          consumeSequenceCounter: params.consumeSequenceCounter ?? false,
        })

        if (isCopyOnly) {
          showToast(`已保存副本：${basenameOf(res.outcome.path)}`)
          await settingsStore.recordRecentFile(res.outcome.path)
          return { ok: true, savedPath: res.outcome.path }
        }

        doc.boundPath = res.outcome.path
        doc.title = basenameOf(res.outcome.path)
        doc.userSetTitle = true
        doc.preferredFormatId = null
        doc.identity = res.outcome.identity
        doc.encoding = res.outcome.encoding
        doc.lineEnding = res.outcome.lineEnding
        doc.diskBaseText = snapshot
        if (doc.diffBaseMode === 'disk') doc.diffBaseText = snapshot
        doc.externalConflict = null
        doc.overrideSaveDir = null
        doc.treeTargetDir = null
        doc.saveError = null
        doc.saveErrorCode = null

        const nextLang = detectLanguageFromFilename(doc.title)
        if (doc.languageId !== nextLang) {
          doc.languageId = nextLang
          setModelLanguage(doc.docId, nextLang)
        }

        if (res.savedRevision === doc.revision) {
          doc.savedRevision = res.savedRevision
          doc.draftSavedRevision = null
          doc.saveStatus = 'saved'
          await ipc.removeDraft(doc.docId).catch(() => {})
          await refreshDraftSummaries()
        } else {
          // 保存期间用户继续输入：确认旧快照版本但保持未保存状态，不误清未保存标记
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'idle'
          if (settingsStore.settings.keepDrafts) {
            scheduleDraftFlush(doc.docId)
          }
        }

        await settingsStore.recordRecentFile(res.outcome.path)
        return { ok: true, savedPath: res.outcome.path }
      } catch (err) {
        const parsed = parseIpcError(err)
        if (!isCopyOnly) {
          // 重名/校验拦截尚未落盘失败，恢复之前状态；真正写入错误才记录 error
          if (
            parsed.code === 'already_exists' ||
            parsed.code === 'target_changed_during_confirmation' ||
            parsed.code === 'unsupported_office_target' ||
            parsed.code === 'invalid_path'
          ) {
            doc.saveStatus = prevStatus === 'saving' ? 'idle' : prevStatus
          } else {
            doc.saveStatus = 'error'
            doc.saveError = parsed.message
            doc.saveErrorCode = parsed.code
            if (parsed.code === 'external_conflict' && parsed.conflictDiskText != null) {
              doc.externalConflict = {
                diskText: parsed.conflictDiskText,
                diskHash: parsed.conflictDiskHash ?? '',
                encoding: doc.encoding,
                lineEnding: doc.lineEnding,
              }
            }
            if (settingsStore.settings.keepDrafts) {
              void flushDraftNow(doc.docId)
            }
          }
        }

        return {
          ok: false,
          errorCode: parsed.code,
          errorMessage: parsed.message,
          existingIdentity: parsed.existingIdentity ?? null,
          suggestedCopyName: parsed.suggestedCopyName ?? null,
          targetPath: parsed.targetPath ?? null,
        }
      }
    })
  }

  /**
   * 所有人工保存的唯一统一入口（⌘S、⌘⇧S、标签右键、状态栏、目录菜单、关闭保存、全部保存）。
   * 返回明确的 `'saved' | 'cancelled' | 'failed'`，先完成交互再入保存队列。
   */
  async function requestManualSave(
    docId: string,
    intent: 'save' | 'save_as' | 'save_copy' = 'save',
  ): Promise<SaveFlowResult> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return 'failed'

    if (doc.isLargeFilePreview) {
      showToast('大文件当前处于只读分块预览模式，禁止截断保存；如需编辑请切换完整模式。', true)
      return 'failed'
    }

    // 同文档重复按 ⌘S 时聚焦当前已打开面板，不叠弹窗
    if (uiStore.saveSheet) {
      if (uiStore.saveSheet.docId === docId) {
        uiStore.focusOpenSaveSheet()
        return 'cancelled'
      }
      uiStore.focusOpenSaveSheet()
      return 'cancelled'
    }

    // 判断是否需要展开统一保存面板
    const needsSheet =
      intent === 'save_as' ||
      intent === 'save_copy' ||
      !doc.boundPath ||
      settingsStore.settings.alwaysShowSavePanel

    if (!needsSheet) {
      const res = await saveBoundDocumentInPlace(docId)
      if (res.ok) return 'saved'
      if (res.errorCode && res.errorCode !== 'external_conflict' && res.errorMessage) {
        uiStore.saveErrorPrompt = {
          docId,
          code: res.errorCode,
          message: res.errorMessage,
          retryParams: null,
        }
      }
      return 'failed'
    }

    const mode: SaveSheetMode =
      intent === 'save_copy'
        ? 'save_copy'
        : intent === 'save_as'
          ? 'save_as'
          : !doc.boundPath
            ? 'first_save'
            : 'save_confirm'

    const prepared = await prepareSaveSheetParams(doc, mode)
    return new Promise<SaveFlowResult>((resolve) => {
      uiStore.closePopovers()
      uiStore.saveSheet = {
        ...prepared,
        initialError: null,
        resolve,
      }
    })
  }

  /**
   * 全部保存：按文档顺序逐篇保存（未绑定文档逐个弹窗确认）；取消或失败时立即中止后续并汇报准确数量。
   */
  async function saveAllDocuments(): Promise<{ savedCount: number; remainingCount: number; stoppedBy: 'completed' | 'cancelled' | 'failed' }> {
    const targets = docs.value.filter(
      (d) => !d.isLargeFilePreview && (isDirty(d) || (!d.boundPath && d.content.length > 0)),
    )
    if (targets.length === 0) {
      showToast('所有文档均已是最新保存状态')
      return { savedCount: 0, remainingCount: 0, stoppedBy: 'completed' }
    }

    let savedCount = 0
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]
      // 仅切换聚焦，确保用户清楚当前正在保存哪一篇
      activateDocument(target.docId)
      const outcome = await requestManualSave(target.docId, 'save')
      if (outcome === 'saved') {
        savedCount += 1
        continue
      }
      const remainingCount = targets.length - savedCount
      if (outcome === 'cancelled') {
        showToast(`已保存 ${savedCount} 篇，已取消并保留剩余 ${remainingCount} 篇未保存`)
        return { savedCount, remainingCount, stoppedBy: 'cancelled' }
      }
      showToast(`已保存 ${savedCount} 篇，因保存失败已停止，剩余 ${remainingCount} 篇未保存`, true)
      return { savedCount, remainingCount, stoppedBy: 'failed' }
    }

    showToast(`已全部保存共 ${savedCount} 篇文档`)
    return { savedCount, remainingCount: 0, stoppedBy: 'completed' }
  }

  /** 兼容旧调用名称，转发至统一手动另存为流程 */
  async function saveDocumentAs(docId: string): Promise<boolean> {
    return (await requestManualSave(docId, 'save_as')) === 'saved'
  }

  /** 兼容旧调用名称（仅原地覆写/冲突强写），转发至原地保存 */
  async function saveDocumentById(
    docId: string,
    opts?: { forceOverwrite?: boolean },
  ): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return { ok: false, errorMessage: '文档不存在' }
    if (doc.boundPath) {
      return saveBoundDocumentInPlace(docId, opts)
    }
    const flow = await requestManualSave(docId, 'save')
    return { ok: flow === 'saved' }
  }

  async function reloadBoundPathsFromDisk(paths: string[]): Promise<void> {
    const pathSet = new Set(paths)
    for (const doc of docs.value) {
      if (doc.boundPath && pathSet.has(doc.boundPath) && !isDirty(doc) && !doc.isLargeFilePreview) {
        await revertDocumentToDisk(doc.docId, true)
      }
    }
  }

  async function checkExternalChangesForAll(): Promise<void> {
    for (const doc of docs.value) {
      if (!doc.boundPath || !doc.identity || doc.isLargeFilePreview) continue
      try {
        const state = await ipc.checkExternalChange(doc.boundPath, doc.identity, doc.encoding)
        if (state.status === 'modified') {
          if (!isDirty(doc)) {
            doc.content = state.diskText
            doc.diskBaseText = state.diskText
            if (doc.diffBaseMode === 'disk') doc.diffBaseText = state.diskText
            doc.encoding = state.encoding
            doc.lineEnding = state.lineEnding
            doc.identity = state.identity
            doc.externalConflict = null
            const stats = computeTextStats(state.diskText)
            doc.wordCount = stats.wordCount
            doc.charCount = stats.charCount
            setModelContentExternally(doc.docId, state.diskText)
          } else {
            doc.externalConflict = {
              diskText: state.diskText,
              diskHash: state.identity.blake3Hash,
              encoding: state.encoding,
              lineEnding: state.lineEnding,
            }
          }
        }
      } catch {
        // ignore transient errors
      }
    }
  }

  async function revertDocumentToDisk(docId: string, silent = false): Promise<void> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || !doc.boundPath) return
    try {
      const loaded = await ipc.openFile(doc.boundPath, doc.encoding)
      doc.content = loaded.text
      doc.diskBaseText = loaded.text
      if (doc.diffBaseMode === 'disk') doc.diffBaseText = loaded.text
      doc.identity = loaded.identity
      doc.encoding = loaded.encoding
      doc.lineEnding = loaded.lineEnding
      doc.hadEncodingReplacement = loaded.hadReplacement
      doc.hasMixedLineEndings = loaded.hasMixedLineEndings
      doc.xmlDeclaredEncoding = loaded.xmlDeclaredEncoding
      doc.revision += 1
      doc.savedRevision = doc.revision
      doc.draftSavedRevision = null
      doc.saveStatus = 'saved'
      doc.saveError = null
      doc.saveErrorCode = null
      doc.externalConflict = null
      const stats = computeTextStats(loaded.text)
      doc.wordCount = stats.wordCount
      doc.charCount = stats.charCount
      setModelContentExternally(doc.docId, loaded.text)
      await ipc.removeDraft(doc.docId).catch(() => {})
      await refreshDraftSummaries()
      if (!silent) showToast('已重新载入磁盘最新版本')
    } catch (err) {
      if (!silent) showToast(`重新载入失败：${parseIpcError(err).message}`, true)
    }
  }

  async function convertEncodingOrLineEnding(
    docId: string,
    patch: { encoding?: EncodingSpec; lineEnding?: LineEnding },
  ): Promise<void> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return
    if (patch.encoding) doc.encoding = patch.encoding
    if (patch.lineEnding) doc.lineEnding = patch.lineEnding
    doc.revision += 1
    doc.saveStatus = 'idle'
    doc.saveError = null
    doc.saveErrorCode = null
    if (settingsStore.settings.keepDrafts) {
      scheduleDraftFlush(doc.docId)
    }
  }

  function setDocumentLanguage(docId: string, languageId: string): void {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return
    doc.languageId = languageId
    setModelLanguage(doc.docId, languageId)
    // 未绑定新稿切换语法时同步更新候选格式；已绑定文件只换语法高亮，不改磁盘后缀
    if (!doc.boundPath) {
      doc.preferredFormatId = getDefaultFormatIdForLanguage(languageId, 'plaintext')
    }
  }

  function setDocumentOverrideDir(docId: string, dir: string | null): void {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc || doc.boundPath) return
    doc.overrideSaveDir = dir
    if (settingsStore.settings.keepDrafts && (isDirty(doc) || doc.content.length > 0)) {
      scheduleDraftFlush(doc.docId)
    }
  }

  async function renameBoundDocument(docId: string, newName: string): Promise<boolean> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return false
    const trimmed = newName.trim()
    if (!trimmed) return false

    if (!doc.boundPath) {
      doc.title = trimmed
      doc.userSetTitle = !isLegacyDefaultUntitledTitle(trimmed)
      const detected = detectFormatFromFilename(trimmed)
      if (detected.formatId !== 'exact') {
        doc.preferredFormatId = detected.formatId
      }
      const lang = detectLanguageFromFilename(trimmed)
      doc.languageId = lang
      setModelLanguage(doc.docId, lang)
      return true
    }

    try {
      const nextPath = await ipc.renameTreeEntry(doc.boundPath, trimmed)
      doc.boundPath = nextPath
      doc.title = basenameOf(nextPath)
      doc.userSetTitle = true
      if (doc.identity) {
        doc.identity = { ...doc.identity, path: nextPath }
      }
      const lang = detectLanguageFromFilename(doc.title)
      doc.languageId = lang
      setModelLanguage(doc.docId, lang)
      return true
    } catch (err) {
      showToast(`重命名失败：${parseIpcError(err).message}`, true)
      return false
    }
  }

  async function finalizeCloseTab(
    docId: string,
    mode: 'discard' | 'keep_draft' | 'clean',
  ): Promise<boolean> {
    const idx = docs.value.findIndex((d) => d.docId === docId)
    if (idx < 0) return true
    const doc = docs.value[idx]

    const t = draftDebounceTimers.get(docId)
    if (t) {
      clearTimeout(t)
      draftDebounceTimers.delete(docId)
    }
    draftThrottleDeadlines.delete(docId)

    if (mode === 'discard') {
      await ipc.removeDraft(doc.docId).catch(() => {})
      await refreshDraftSummaries()
    } else if (mode === 'keep_draft') {
      const ok = await flushDraftNow(doc.docId)
      if (!ok) {
        showToast('保留草稿写入失败，已留在当前文档避免丢稿', true)
        return false
      }
    }

    if (!isUntouchedBlank(doc)) {
      closedTabs.value.unshift({
        title: doc.title,
        userSetTitle: doc.userSetTitle,
        preferredFormatId: doc.preferredFormatId,
        boundPath: doc.boundPath,
        content: doc.content,
        encoding: doc.encoding,
        lineEnding: doc.lineEnding,
        languageId: doc.languageId,
        overrideSaveDir: doc.overrideSaveDir,
      })
      closedTabs.value = closedTabs.value.slice(0, 20)
    }

    disposeMonacoModel(doc.docId)
    docs.value.splice(idx, 1)
    selectedTabIds.value = selectedTabIds.value.filter((id) => id !== docId)

    if (docs.value.length === 0) {
      layoutMode.value = 'single'
      const blank = createBlankDocument({ activate: true })
      paneDocIds.value = [blank.docId, null, null, null]
      return true
    }

    const fallbackId = docs.value[Math.min(idx, docs.value.length - 1)].docId
    if (activeDocId.value === docId) {
      activeDocId.value = fallbackId
    }
    for (let i = 0; i < 4; i++) {
      if (paneDocIds.value[i] === docId) {
        paneDocIds.value[i] = fallbackId
      }
    }
    return true
  }

  async function reopenLastClosedTab(): Promise<void> {
    const item = closedTabs.value.shift()
    if (!item) return
    if (item.boundPath) {
      await openFileFromPath(item.boundPath)
      return
    }
    const doc = createBlankDocument({ overrideSaveDir: item.overrideSaveDir, activate: true })
    doc.title = item.title
    doc.userSetTitle = item.userSetTitle
    doc.preferredFormatId = item.preferredFormatId
    doc.content = item.content
    doc.encoding = item.encoding
    doc.lineEnding = item.lineEnding
    doc.languageId = item.languageId
    doc.revision = item.content.length > 0 ? 1 : 0
    doc.savedRevision = 0
    const stats = computeTextStats(item.content)
    doc.wordCount = stats.wordCount
    doc.charCount = stats.charCount
    setModelLanguage(doc.docId, doc.languageId)
    setModelContentExternally(doc.docId, doc.content)
  }

  async function restoreDraftById(draftDocId: string): Promise<void> {
    const existing = docs.value.find((d) => d.docId === draftDocId)
    if (existing) {
      activateDocument(existing.docId)
      return
    }
    const rec = await ipc.loadDraft(draftDocId)
    if (!rec) return

    // 若该草稿对应的磁盘文件已在另一标签中打开，直接聚焦该标签，避免制造同路径双标签
    if (rec.boundPath) {
      const sameBound = docs.value.find((d) => d.boundPath === rec.boundPath)
      if (sameBound) {
        activateDocument(sameBound.docId)
        return
      }
    }

    let conflict: EditorDocument['externalConflict'] = null
    let identity: EditorDocument['identity'] = null
    let diskText: string | null = null

    // 已绑定文件的草稿严格按 boundPath 与磁盘版本恢复，不按标题猜测归属
    if (rec.boundPath) {
      try {
        const disk = await ipc.openFile(rec.boundPath, rec.encoding)
        identity = disk.identity
        diskText = disk.text
        if (rec.baseDiskHash && disk.identity.blake3Hash !== rec.baseDiskHash) {
          conflict = {
            diskText: disk.text,
            diskHash: disk.identity.blake3Hash,
            encoding: disk.encoding,
            lineEnding: disk.lineEnding,
          }
        }
      } catch {
        // disk missing, still recover draft safely
      }
    }

    const stats = computeTextStats(rec.content)
    const displayTitle = !rec.boundPath && isLegacyDefaultUntitledTitle(rec.title) ? '未命名' : rec.title
    const rev = Math.max(1, rec.revision)
    const doc: EditorDocument = {
      docId: rec.docId,
      title: displayTitle,
      userSetTitle: Boolean(rec.boundPath) || !isLegacyDefaultUntitledTitle(rec.title),
      preferredFormatId:
        !rec.boundPath && rec.languageId && rec.languageId !== 'plaintext'
          ? getDefaultFormatIdForLanguage(rec.languageId, 'plaintext')
          : null,
      boundPath: rec.boundPath,
      overrideSaveDir: rec.overrideSaveDir,
      treeTargetDir: rec.treeTargetDir,
      content: rec.content,
      diskBaseText: diskText,
      diffBaseMode: 'disk',
      diffBaseText: diskText,
      encoding: rec.encoding,
      lineEnding: rec.lineEnding,
      languageId: rec.languageId || detectLanguageFromFilename(rec.title),
      revision: rev,
      savedRevision: 0,
      draftSavedRevision: rev,
      saveStatus: 'draft_saved',
      saveError: null,
      saveErrorCode: null,
      identity,
      pinned: false,
      bookmarks: [],
      cursorLine: 1,
      cursorColumn: 1,
      scrollTop: 0,
      selectionCount: 1,
      selectedCharCount: 0,
      wordCount: stats.wordCount,
      charCount: stats.charCount,
      isLargeFilePreview: false,
      largeFileReason: null,
      largeFileTotalBytes: 0,
      externalConflict: conflict,
      hadEncodingReplacement: false,
      hasMixedLineEndings: false,
      xmlDeclaredEncoding: null,
      isRtfSource: false,
    }
    ensureMonacoModel(doc.docId, doc.content, doc.languageId)
    replaceSingleUntouchedBlankIfNeeded(doc)
    activateDocument(doc.docId)
  }

  async function discardSavedDraft(draftDocId: string): Promise<void> {
    await ipc.removeDraft(draftDocId)
    await refreshDraftSummaries()
  }

  function reorderTabs(fromIndex: number, toIndex: number): void {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= docs.value.length ||
      toIndex >= docs.value.length
    ) {
      return
    }
    const [moved] = docs.value.splice(fromIndex, 1)
    docs.value.splice(toIndex, 0, moved)
  }

  function togglePinTab(docId: string): void {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return
    doc.pinned = !doc.pinned
    docs.value.sort((a, b) => Number(b.pinned) - Number(a.pinned))
  }

  function buildSessionSnapshot(sidebarOpen: boolean, workspaceRoots: string[]): SessionSnapshot {
    const tabs: SessionTabState[] = docs.value.map((d) => ({
      docId: d.docId,
      title: d.title,
      boundPath: d.boundPath,
      overrideSaveDir: d.overrideSaveDir,
      treeTargetDir: d.treeTargetDir,
      languageId: d.languageId,
      pinned: d.pinned,
      cursorLine: d.cursorLine,
      cursorColumn: d.cursorColumn,
      scrollTop: d.scrollTop,
      bookmarks: [...d.bookmarks],
    }))
    return {
      schemaVersion: 1,
      tabs,
      activeDocId: activeDocId.value,
      secondaryDocId: paneDocIds.value[1],
      splitOpen: layoutMode.value !== 'single',
      sidebarOpen,
      workspaceRoot: workspaceRoots[0] ?? null,
      workspaceRoots,
      layoutMode: layoutMode.value,
      paneDocIds: [...paneDocIds.value],
    }
  }

  async function restoreSessionOrBlank(isSecondaryWindow = false): Promise<{
    sidebarOpen: boolean | null
    workspaceRoots: string[]
  }> {
    await refreshDraftSummaries()

    if (isSecondaryWindow || settingsStore.settings.startupBehavior === 'new_blank_document') {
      createBlankDocument({ activate: true })
      return { sidebarOpen: null, workspaceRoots: [] }
    }

    try {
      const snap = await ipc.loadSession()
      if (!snap || snap.tabs.length === 0) {
        createBlankDocument({ activate: true })
        return { sidebarOpen: null, workspaceRoots: [] }
      }

      for (const tab of snap.tabs) {
        const draft = await ipc.loadDraft(tab.docId).catch(() => null)
        if (draft) {
          await restoreDraftById(tab.docId)
          const restored = docs.value.find((d) => d.docId === tab.docId)
          if (restored) {
            restored.pinned = tab.pinned
            restored.cursorLine = tab.cursorLine
            restored.cursorColumn = tab.cursorColumn
            restored.scrollTop = tab.scrollTop
            restored.bookmarks = tab.bookmarks ?? []
          }
        } else if (tab.boundPath) {
          const opened = await openFileFromPath(tab.boundPath, {
            lineNumber: tab.cursorLine,
            column: tab.cursorColumn,
          })
          if (opened) {
            opened.pinned = tab.pinned
            opened.scrollTop = tab.scrollTop
            opened.bookmarks = tab.bookmarks ?? []
          }
        }
      }

      if (docs.value.length === 0) {
        createBlankDocument({ activate: true })
      } else {
        const active =
          snap.activeDocId && docs.value.some((d) => d.docId === snap.activeDocId)
            ? snap.activeDocId
            : docs.value[0].docId
        activeDocId.value = active

        const mode = (snap.layoutMode as LayoutMode | undefined) || (snap.splitOpen ? 'cols-2' : 'single')
        if (['single', 'cols-2', 'rows-2', 'grid-2x2'].includes(mode)) {
          layoutMode.value = mode
        }
        const savedPanes = snap.paneDocIds ?? [active, snap.secondaryDocId, null, null]
        paneDocIds.value = [
          active,
          savedPanes[1] && docs.value.some((d) => d.docId === savedPanes[1]) ? savedPanes[1] : active,
          savedPanes[2] && docs.value.some((d) => d.docId === savedPanes[2]) ? savedPanes[2] : active,
          savedPanes[3] && docs.value.some((d) => d.docId === savedPanes[3]) ? savedPanes[3] : active,
        ]
      }

      const roots =
        snap.workspaceRoots && snap.workspaceRoots.length > 0
          ? snap.workspaceRoots
          : snap.workspaceRoot
            ? [snap.workspaceRoot]
            : []
      return { sidebarOpen: snap.sidebarOpen, workspaceRoots: roots }
    } catch {
      createBlankDocument({ activate: true })
      return { sidebarOpen: null, workspaceRoots: [] }
    }
  }

  return {
    docs,
    activeDocId,
    layoutMode,
    paneDocIds,
    focusedPaneSlot,
    visiblePaneSlots,
    selectedTabIds,
    secondaryDocId,
    splitOpen,
    activeDoc,
    secondaryDoc,
    hasMultipleTabs,
    closedTabs,
    savedDraftSummaries,
    toastMessage,
    showToast,
    isDirty,
    isUntouchedBlank,
    isSaveSheetOpenFor,
    getDocForPane,
    setPaneDocument,
    activateDocument,
    setLayoutMode,
    toggleSplitView,
    handleTabClick,
    clearTabSelection,
    splitSelectedTabs,
    toggleBookmarkOnLine,
    nextBookmarkLine,
    prevBookmarkLine,
    clearBookmarks,
    setDiffBaseMode,
    createBlankDocument,
    openFileFromPath,
    onContentChanged,
    flushDraftNow,
    flushAllDirtyDrafts,
    refreshDraftSummaries,
    saveBoundDocumentInPlace,
    executeSaveToTarget,
    requestManualSave,
    saveDocumentById,
    saveDocumentAs,
    saveAllDocuments,
    reloadBoundPathsFromDisk,
    checkExternalChangesForAll,
    revertDocumentToDisk,
    convertEncodingOrLineEnding,
    setDocumentLanguage,
    setDocumentOverrideDir,
    renameBoundDocument,
    finalizeCloseTab,
    reopenLastClosedTab,
    restoreDraftById,
    discardSavedDraft,
    reorderTabs,
    togglePinTab,
    buildSessionSnapshot,
    restoreSessionOrBlank,
  }
})
