import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ipc, parseIpcError } from '../ipc/bridge'
import { useSettingsStore } from './settings'
import { detectLanguageFromFilename } from '../editor/languages'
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
  LayoutMode,
  LineEnding,
  SessionSnapshot,
  SessionTabState,
} from '../types/models'

interface ClosedTabEntry {
  title: string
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

export const useDocumentsStore = defineStore('documents', () => {
  const settingsStore = useSettingsStore()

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
        // 优先展示不同的打开标签，无更多标签时同文件多视图对照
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
    const ext = settingsStore.settings.defaultExtension.trim().replace(/^\.+/, '') || 'txt'
    const title = `未命名.${ext}`
    const languageId = detectLanguageFromFilename(title)
    const doc: EditorDocument = {
      docId: genId(),
      title,
      boundPath: null,
      overrideSaveDir: opts?.overrideSaveDir ?? null,
      treeTargetDir: opts?.treeTargetDir ?? null,
      content: '',
      diskBaseText: null,
      diffBaseMode: 'disk',
      diffBaseText: null,
      encoding: settingsStore.settings.defaultEncoding,
      lineEnding: settingsStore.settings.defaultLineEnding,
      languageId,
      revision: 0,
      savedRevision: 0,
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
      wordCount: 0,
      charCount: 0,
      isLargeFilePreview: false,
      largeFileReason: null,
      largeFileTotalBytes: 0,
      externalConflict: null,
      hadEncodingReplacement: false,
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
            wordCount: 0,
            charCount: 0,
            isLargeFilePreview: true,
            largeFileReason: inspection.reason,
            largeFileTotalBytes: inspection.totalBytes,
            externalConflict: null,
            hadEncodingReplacement: false,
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
        existing.saveStatus = 'saved'
        existing.saveError = null
        existing.saveErrorCode = null
        existing.externalConflict = null
        existing.isLargeFilePreview = false
        existing.largeFileReason = null
        existing.hadEncodingReplacement = loaded.hadReplacement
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
        wordCount: stats.wordCount,
        charCount: stats.charCount,
        isLargeFilePreview: false,
        largeFileReason: null,
        largeFileTotalBytes: loaded.identity.byteLen,
        externalConflict: null,
        hadEncodingReplacement: loaded.hadReplacement,
      }
      ensureMonacoModel(doc.docId, doc.content, doc.languageId)
      replaceSingleUntouchedBlankIfNeeded(doc)
      activateDocument(doc.docId)
      await settingsStore.recordRecentFile(loaded.path)
      return doc
    } catch (err) {
      const parsed = parseIpcError(err)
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

    if (doc.saveStatus === 'saved' || doc.saveStatus === 'error') {
      doc.saveStatus = 'idle'
    }

    if (settingsStore.settings.keepDrafts) {
      scheduleDraftFlush(doc.docId)
    }

    const autoMode = settingsStore.settings.autoSaveBoundFiles
    if (autoMode.mode === 'after_delay' && doc.boundPath && !doc.externalConflict) {
      const prev = autoSaveTimers.get(doc.docId)
      if (prev) clearTimeout(prev)
      autoSaveTimers.set(
        doc.docId,
        setTimeout(() => {
          autoSaveTimers.delete(doc.docId)
          void saveDocumentById(doc.docId)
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

    try {
      await ipc.saveDraft({
        docId: doc.docId,
        title: doc.title,
        boundPath: doc.boundPath,
        overrideSaveDir: doc.overrideSaveDir,
        treeTargetDir: doc.treeTargetDir,
        content: doc.content,
        encoding: doc.encoding,
        lineEnding: doc.lineEnding,
        languageId: doc.languageId,
        revision: doc.revision,
        baseDiskHash: doc.identity?.blake3Hash ?? null,
        updatedAtMs: Date.now(),
      })
      if (doc.saveStatus === 'idle' && isDirty(doc)) {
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

  async function saveDocumentById(
    docId: string,
    opts?: {
      explicitFilename?: string | null
      overwriteExplicit?: boolean
      forceOverwrite?: boolean
    },
  ): Promise<{
    ok: boolean
    errorCode?: string
    errorMessage?: string
    needsPromptFilename?: boolean
    needsSystemDialog?: boolean
  }> {
    return enqueueSave(docId, async () => {
      const doc = docs.value.find((d) => d.docId === docId)
      if (!doc) return { ok: false, errorMessage: '文档不存在' }
      if (doc.isLargeFilePreview) {
        showToast('大文件当前处于只读分块预览模式，禁止截断保存；如需编辑请切换完整模式。', true)
        return { ok: false, errorCode: 'large_file_readonly' }
      }

      if (!doc.boundPath && !opts?.explicitFilename) {
        if (settingsStore.settings.firstSaveMode === 'system_save_dialog') {
          return { ok: false, needsSystemDialog: true }
        }
        if (settingsStore.settings.firstSaveMode === 'prompt_file_name') {
          return { ok: false, needsPromptFilename: true }
        }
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
            overrideSaveDir: doc.overrideSaveDir,
            treeTargetDir: doc.treeTargetDir,
          },
          text: savedContentSnapshot,
          encoding: doc.encoding,
          lineEnding: doc.lineEnding,
          revision: targetRevision,
          explicitFilename: opts?.explicitFilename ?? null,
          overwriteExplicit: opts?.overwriteExplicit ?? false,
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
        doc.overrideSaveDir = null
        doc.treeTargetDir = null

        const nextLang = detectLanguageFromFilename(doc.title)
        if (doc.languageId === 'plaintext' && nextLang !== 'plaintext') {
          doc.languageId = nextLang
          setModelLanguage(doc.docId, nextLang)
        }

        if (res.savedRevision === doc.revision) {
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'saved'
          await ipc.removeDraft(doc.docId).catch(() => {})
          await refreshDraftSummaries()
        } else {
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'draft_saved'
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

  async function saveDocumentAs(docId: string, customDefaultDir?: string): Promise<boolean> {
    const doc = docs.value.find((d) => d.docId === docId)
    if (!doc) return false
    if (doc.isLargeFilePreview) {
      showToast('大文件当前处于只读分块预览模式，禁止截断另存。', true)
      return false
    }

    const defaultDir =
      customDefaultDir ??
      (doc.boundPath
        ? dirnameOf(doc.boundPath)
        : doc.overrideSaveDir ?? doc.treeTargetDir ?? settingsStore.effectiveDefaultSaveDir)
    const suggested = defaultDir ? `${defaultDir}/${doc.title}` : doc.title

    const chosenPath = await ipc.pickSavePath(suggested)
    if (!chosenPath) return false

    return enqueueSave(docId, async () => {
      const targetRevision = doc.revision
      const snapshot = doc.content
      doc.saveStatus = 'saving'
      doc.saveError = null
      doc.saveErrorCode = null
      try {
        const res = await ipc.saveDocumentAs({
          docId: doc.docId,
          targetPath: chosenPath,
          text: snapshot,
          encoding: doc.encoding,
          lineEnding: doc.lineEnding,
          revision: targetRevision,
        })
        doc.boundPath = res.outcome.path
        doc.title = basenameOf(res.outcome.path)
        doc.identity = res.outcome.identity
        doc.diskBaseText = snapshot
        if (doc.diffBaseMode === 'disk') doc.diffBaseText = snapshot
        doc.externalConflict = null
        doc.overrideSaveDir = null
        doc.treeTargetDir = null

        const nextLang = detectLanguageFromFilename(doc.title)
        doc.languageId = nextLang
        setModelLanguage(doc.docId, nextLang)

        if (res.savedRevision === doc.revision) {
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'saved'
          await ipc.removeDraft(doc.docId).catch(() => {})
          await refreshDraftSummaries()
        } else {
          doc.savedRevision = res.savedRevision
          doc.saveStatus = 'draft_saved'
        }
        await settingsStore.recordRecentFile(res.outcome.path)
        return true
      } catch (err) {
        const parsed = parseIpcError(err)
        doc.saveStatus = 'error'
        doc.saveError = parsed.message
        doc.saveErrorCode = parsed.code
        showToast(`另存为失败：${parsed.message}`, true)
        return false
      }
    })
  }

  async function saveAllDocuments(): Promise<void> {
    for (const doc of docs.value) {
      if (isDirty(doc) && !doc.isLargeFilePreview) {
        await saveDocumentById(doc.docId)
      }
    }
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
      doc.revision += 1
      doc.savedRevision = doc.revision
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
      const lang = detectLanguageFromFilename(trimmed)
      doc.languageId = lang
      setModelLanguage(doc.docId, lang)
      return true
    }

    try {
      const nextPath = await ipc.renameTreeEntry(doc.boundPath, trimmed)
      doc.boundPath = nextPath
      doc.title = basenameOf(nextPath)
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
  ): Promise<void> {
    const idx = docs.value.findIndex((d) => d.docId === docId)
    if (idx < 0) return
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
      await flushDraftNow(doc.docId)
    }

    if (!isUntouchedBlank(doc)) {
      closedTabs.value.unshift({
        title: doc.title,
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
      return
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

    let conflict: EditorDocument['externalConflict'] = null
    let identity: EditorDocument['identity'] = null
    let diskText: string | null = null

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
        // disk missing, still recover draft
      }
    }

    const stats = computeTextStats(rec.content)
    const doc: EditorDocument = {
      docId: rec.docId,
      title: rec.title,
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
      revision: Math.max(1, rec.revision),
      savedRevision: 0,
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
      wordCount: stats.wordCount,
      charCount: stats.charCount,
      isLargeFilePreview: false,
      largeFileReason: null,
      largeFileTotalBytes: 0,
      externalConflict: conflict,
      hadEncodingReplacement: false,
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
