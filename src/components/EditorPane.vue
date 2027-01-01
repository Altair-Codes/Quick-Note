<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as monaco from 'monaco-editor'
import { useDocumentsStore } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { ipc, parseIpcError } from '../ipc/bridge'
import { initMonacoOfflineEnvironment, syncMonacoTheme } from '../editor/monaco-env'
import {
  handleMarkdownImagePasteFlow,
  interceptEditorContainerImagePaste,
} from '../editor/image-paste'
import {
  ensureMonacoModel,
  registerPaneEditor,
  restorePaneViewState,
  savePaneViewState,
  setFocusedPane,
  setModelContentExternally,
  type PaneSlot,
} from '../editor/monaco-adapter'
import {
  pushClipboardHistory,
  recordJumpLocation,
  recordMacroInsert,
  recordSoftSelection,
} from '../editor/pro-editing'
import { runOfflineSpellCheck } from '../editor/snippets-and-spell'
import {
  clampNumber,
  computeSyncedScrollTop,
  findFractionalLineAtY,
  resolveYForFractionalLine,
  type MarkdownScrollSnapshot,
} from '../editor/markdown-scroll-sync'
import type { DiffBaseMode, DiffHunk, EditorDocument } from '../types/models'

const props = defineProps<{
  pane: PaneSlot
  doc: EditorDocument
}>()

const emit = defineEmits<{
  (e: 'scroll-interact'): void
  (e: 'scroll-sync', snapshot: MarkdownScrollSnapshot): void
}>()

const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()

const paneRootRef = ref<HTMLElement | null>(null)
const editorHostRef = ref<HTMLElement | null>(null)
const diffHostRef = ref<HTMLElement | null>(null)
const showDiffView = ref(false)
const diffHunks = ref<DiffHunk[]>([])
const paneWidth = ref(900)
const dismissedMetaWarning = ref(false)

let editor: monaco.editor.IStandaloneCodeEditor | null = null
let resizeObserver: ResizeObserver | null = null
let diffEditor: monaco.editor.IStandaloneDiffEditor | null = null
let diffOriginalModel: monaco.editor.ITextModel | null = null
let diffModifiedModel: monaco.editor.ITextModel | null = null
let diffDecorationIds: string[] = []
let bookmarkDecorationIds: string[] = []
let diffTimer: ReturnType<typeof setTimeout> | null = null
let spellTimer: ReturnType<typeof setTimeout> | null = null
let scrollSyncRafId: number | null = null
const disposables: monaco.IDisposable[] = []
let currentBoundDocId: string | null = null
let suppressingChange = false
let lastJumpRecordedLine = 1

const EDITOR_BOTTOM_PADDING_PX = 64

function getEditorScrollMetrics(): {
  lineCount: number
  viewportHeight: number
  scrollTop: number
  effectiveMaxScroll: number
} | null {
  if (!editor || showDiffView.value) return null
  const model = editor.getModel()
  if (!model) return null
  const lineCount = Math.max(1, model.getLineCount())
  const viewportHeight = Math.max(1, editor.getLayoutInfo().height)
  const scrollTop = Math.max(0, editor.getScrollTop())
  const totalScrollHeight = Math.max(viewportHeight, editor.getScrollHeight())
  const rawMaxScroll = Math.max(0, totalScrollHeight - viewportHeight)
  const lastLineBottom = editor.getBottomForLineNumber(lineCount)
  // 排除 Monaco scrollBeyondLastLine 底部留白区，确保正文末尾与右侧预览底边精准汇合
  const contentMaxScroll = Math.max(0, lastLineBottom + EDITOR_BOTTOM_PADDING_PX - viewportHeight)
  const effectiveMaxScroll =
    contentMaxScroll > 0 ? Math.min(rawMaxScroll, contentMaxScroll) : rawMaxScroll
  return { lineCount, viewportHeight, scrollTop, effectiveMaxScroll }
}

function getMarkdownScrollSnapshot(): MarkdownScrollSnapshot | null {
  const metrics = getEditorScrollMetrics()
  if (!metrics || !editor) return null
  const { lineCount, viewportHeight, scrollTop, effectiveMaxScroll } = metrics
  const atTop = scrollTop <= 1
  const atBottom = effectiveMaxScroll > 0 && scrollTop >= effectiveMaxScroll - 1
  const progress =
    effectiveMaxScroll > 0 ? clampNumber(scrollTop / effectiveMaxScroll, 0, 1) : 0
  const focalDocY = scrollTop + progress * viewportHeight
  const ed = editor
  const focalLine = findFractionalLineAtY(
    focalDocY,
    lineCount,
    (line) => ed.getTopForLineNumber(line),
    (line) => ed.getBottomForLineNumber(line),
  )
  return {
    docId: props.doc.docId,
    focalLine,
    progress,
    atTop,
    atBottom,
    totalLines: lineCount,
  }
}

function syncToMarkdownSnapshot(snapshot: MarkdownScrollSnapshot): void {
  if (snapshot.docId !== props.doc.docId) return
  const metrics = getEditorScrollMetrics()
  if (!metrics || !editor) return
  const { lineCount, viewportHeight, effectiveMaxScroll } = metrics
  const ed = editor
  const targetDocY = resolveYForFractionalLine(
    snapshot.focalLine,
    lineCount,
    (line) => ed.getTopForLineNumber(line),
    (line) => ed.getBottomForLineNumber(line),
  )
  const targetTop = computeSyncedScrollTop({
    atTop: snapshot.atTop,
    atBottom: snapshot.atBottom,
    progress: snapshot.progress,
    targetDocY,
    targetViewportHeight: viewportHeight,
    targetMaxScroll: effectiveMaxScroll,
  })
  if (Math.abs(ed.getScrollTop() - targetTop) >= 0.5) {
    ed.setScrollTop(targetTop, monaco.editor.ScrollType.Immediate)
  }
}

function scheduleEmitScrollSync(): void {
  if (scrollSyncRafId !== null) return
  scrollSyncRafId = requestAnimationFrame(() => {
    scrollSyncRafId = null
    const snap = getMarkdownScrollSnapshot()
    if (snap) {
      emit('scroll-sync', snap)
    }
  })
}

const viewOpts = computed(() => settingsStore.resolveViewOptionsForLanguage(props.doc.languageId))
const isDark = computed(() => settingsStore.resolveEffectiveDark(props.doc.languageId))

function syncCurrentMonacoTheme(): void {
  syncMonacoTheme(
    isDark.value,
    settingsStore.settings.appearance.themePreset ?? 'classic',
    settingsStore.settings.customTheme,
  )
}

const activeHunkInspect = computed(() =>
  uiStore.hunkInspect && uiStore.hunkInspect.docId === props.doc.docId
    ? uiStore.hunkInspect.hunk
    : null,
)

const diffBaseLabel = computed(() => {
  switch (props.doc.diffBaseMode) {
    case 'git_head':
      return 'Git HEAD'
    case 'git_index':
      return 'Git 暂存区'
    default:
      return '磁盘版本'
  }
})

function normalizeXmlEncodingToSpec(declared: string): 'utf8' | 'utf16_le' | 'utf16_be' | 'gb18030' | 'gbk' | 'windows1252' | null {
  const norm = declared.trim().toLowerCase().replace(/[_-\s]/g, '')
  if (norm === 'utf8') return 'utf8'
  if (norm === 'utf16' || norm === 'utf16le') return 'utf16_le'
  if (norm === 'utf16be') return 'utf16_be'
  if (norm === 'gb18030') return 'gb18030'
  if (norm === 'gbk' || norm === 'gb2312') return 'gbk'
  if (norm === 'windows1252' || norm === 'iso88591' || norm === 'latin1') return 'windows1252'
  return null
}

const xmlEncodingMismatch = computed(() => {
  const decl = props.doc.xmlDeclaredEncoding
  if (!decl || props.doc.languageId !== 'xml') return null
  const expectedSpec = normalizeXmlEncodingToSpec(decl)
  const actual = props.doc.encoding
  const actualBase = actual === 'utf8_bom' ? 'utf8' : actual
  if (!expectedSpec || expectedSpec === actualBase) return null
  if (expectedSpec === 'gbk' && actualBase === 'gb18030') return null
  return { declared: decl, suggestedSpec: expectedSpec }
})

function buildEditorOptions(): monaco.editor.IStandaloneEditorConstructionOptions {
  const opts = viewOpts.value
  const isPlain = opts.isPlainText
  const fontFamily = isPlain
    ? settingsStore.isMac
      ? '-apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif'
      : '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif'
    : settingsStore.isMac
      ? '"SF Mono", Menlo, Monaco, Consolas, "PingFang SC", monospace'
      : '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace'

  // 按当前编辑分栏真实宽度计算左边距（24–48px）；仅在专注模式启用居中窄栏，滚动条始终贴最右侧边缘
  let plainLeftPadding = Math.min(48, Math.max(24, Math.round(paneWidth.value * 0.038)))
  if (uiStore.distractionFree && paneWidth.value > 820) {
    plainLeftPadding = Math.max(48, Math.round((paneWidth.value - 740) / 2))
  }

  return {
    theme: isDark.value ? 'frostnote-dark' : 'frostnote-light',
    automaticLayout: false,
    fontFamily,
    fontSize: opts.fontSize,
    lineHeight: Math.round(opts.fontSize * opts.lineHeight),
    fontLigatures: !isPlain,
    wordWrap: opts.wordWrap ? 'on' : 'off',
    lineNumbers: opts.lineNumbers ? 'on' : 'off',
    lineNumbersMinChars: opts.lineNumbers ? 3 : 0,
    glyphMargin: !isPlain || props.doc.bookmarks.length > 0 || diffHunks.value.length > 0,
    folding: !isPlain,
    lineDecorationsWidth: opts.lineNumbers ? 14 : isPlain ? plainLeftPadding : 12,
    minimap: { enabled: opts.minimap },
    guides: { indentation: !isPlain, bracketPairs: !isPlain },
    renderLineHighlight: isPlain ? 'none' : 'line',
    renderWhitespace: 'none',
    scrollBeyondLastLine: true,
    smoothScrolling: true,
    cursorBlinking: 'smooth',
    cursorSmoothCaretAnimation: 'on',
    cursorWidth: 2,
    padding: {
      top: uiStore.distractionFree ? 16 : isPlain ? 28 : 14,
      bottom: 64,
    },
    tabSize: opts.tabSize,
    insertSpaces: true,
    bracketPairColorization: { enabled: !isPlain },
    multiCursorModifier: 'alt',
    overviewRulerBorder: false,
    overviewRulerLanes: 0,
    hideCursorInOverviewRuler: true,
    scrollbar: {
      vertical: 'auto',
      horizontal: 'auto',
      verticalScrollbarSize: 8,
      horizontalScrollbarSize: 8,
      useShadows: false,
    },
    quickSuggestions: !isPlain,
    suggestOnTriggerCharacters: !isPlain,
    unicodeHighlight: {
      ambiguousCharacters: false,
      invisibleCharacters: false,
    },
  }
}

function applyBookmarkDecorations(): void {
  if (!editor) return
  const decos: monaco.editor.IModelDeltaDecoration[] = props.doc.bookmarks.map((ln) => ({
    range: new monaco.Range(ln, 1, ln, 1),
    options: {
      isWholeLine: true,
      glyphMarginClassName: 'frostnote-bookmark-glyph',
      glyphMarginHoverMessage: { value: `第 ${ln} 行书签` },
    },
  }))
  bookmarkDecorationIds = editor.deltaDecorations(bookmarkDecorationIds, decos)
}

function applyDiffDecorations(hunks: DiffHunk[]): void {
  if (!editor) return
  const decos: monaco.editor.IModelDeltaDecoration[] = []
  for (const h of hunks) {
    const startLine = Math.max(1, h.newStart)
    const endLine = Math.max(startLine, startLine + Math.max(1, h.newCount) - 1)
    const linesClassName =
      h.kind === 'added'
        ? 'frostnote-diff-added'
        : h.kind === 'deleted'
          ? 'frostnote-diff-deleted'
          : 'frostnote-diff-modified'
    decos.push({
      range: new monaco.Range(startLine, 1, endLine, 1),
      options: {
        isWholeLine: true,
        linesDecorationsClassName: linesClassName,
      },
    })
  }
  diffDecorationIds = editor.deltaDecorations(diffDecorationIds, decos)
}

async function refreshIncrementalDiff(): Promise<void> {
  const base = props.doc.diffBaseText
  if (base === null || props.doc.isLargeFilePreview) {
    diffHunks.value = []
    applyDiffDecorations([])
    return
  }
  try {
    const hunks = await ipc.computeDocumentDiff(base, props.doc.content)
    diffHunks.value = hunks
    applyDiffDecorations(hunks)
  } catch {
    // ignore
  }
}

function scheduleDiffRefresh(): void {
  if (diffTimer) clearTimeout(diffTimer)
  diffTimer = setTimeout(() => {
    void refreshIncrementalDiff()
  }, 240)
}

function scheduleSpellCheck(): void {
  if (spellTimer) clearTimeout(spellTimer)
  spellTimer = setTimeout(() => {
    const model = editor?.getModel()
    if (!model) return
    runOfflineSpellCheck(
      model,
      settingsStore.settings.spellCheckEnabled,
      settingsStore.settings.spellUserDictionary,
    )
  }, 320)
}

function findHunkAtLine(lineNumber: number): DiffHunk | null {
  for (const h of diffHunks.value) {
    const start = Math.max(1, h.newStart)
    const end = Math.max(start, start + Math.max(1, h.newCount) - 1)
    if (lineNumber >= start && lineNumber <= end) {
      return h
    }
  }
  return null
}

function inspectHunkAtCursor(): void {
  const line = editor?.getPosition()?.lineNumber ?? props.doc.cursorLine
  const hunk = findHunkAtLine(line) ?? diffHunks.value[0] ?? null
  if (!hunk) {
    docsStore.showToast(`相对${diffBaseLabel.value}暂无差异块`)
    return
  }
  uiStore.hunkInspect = { docId: props.doc.docId, hunk }
}

async function revertInspectedHunk(hunk: DiffHunk): Promise<void> {
  try {
    const nextText = await ipc.revertDocumentHunk(props.doc.content, hunk)
    setModelContentExternally(props.doc.docId, nextText)
    docsStore.onContentChanged(props.doc.docId, nextText)
    uiStore.hunkInspect = null
    scheduleDiffRefresh()
    docsStore.showToast('已还原该差异块')
  } catch {
    docsStore.showToast('还原差异块失败', true)
  }
}

async function switchDiffBase(mode: DiffBaseMode): Promise<void> {
  const ok = await docsStore.setDiffBaseMode(props.doc.docId, mode)
  if (ok) {
    uiStore.hunkInspect = null
    void refreshIncrementalDiff()
  }
}

function attachDocument(doc: EditorDocument): void {
  if (!editor) return
  if (currentBoundDocId && currentBoundDocId !== doc.docId) {
    savePaneViewState(props.pane, currentBoundDocId, editor)
  }

  const model = ensureMonacoModel(doc.docId, doc.content, doc.languageId)
  suppressingChange = true
  try {
    if (editor.getModel() !== model) {
      editor.setModel(model)
    }
    const restored = restorePaneViewState(props.pane, doc.docId, editor)
    if (!restored) {
      editor.setPosition({
        lineNumber: Math.max(1, doc.cursorLine),
        column: Math.max(1, doc.cursorColumn),
      })
      if (doc.scrollTop > 0) {
        editor.setScrollTop(doc.scrollTop)
      }
    }
  } finally {
    suppressingChange = false
  }
  currentBoundDocId = doc.docId
  lastJumpRecordedLine = doc.cursorLine
  editor.updateOptions(buildEditorOptions())
  applyBookmarkDecorations()
  void refreshIncrementalDiff()
  scheduleSpellCheck()
  if (props.pane === docsStore.focusedPaneSlot) {
    editor.focus()
  }
}

function mountEditor(): void {
  const hostEl = editorHostRef.value
  if (!hostEl) return
  initMonacoOfflineEnvironment()
  syncCurrentMonacoTheme()

  // 关键顺序约束：Monaco 在 `monaco.editor.create(hostEl, ...)` 内会给 `hostEl` 注册 capture 阶段
  // `paste` 监听（CopyPasteController）并调用 `stopImmediatePropagation()` 把图片吞成文件名纯文本。
  // 因此必须将图片拦截监听注册在更外层的 `paneRootRef`（且位于 `monaco.editor.create` 之前），
  // 确保 DOM 捕获阶段绝对优先于 Monaco 拦截图片并阻断传播，同时保持普通文本粘贴直通 Monaco。
  const pasteCaptureEl = paneRootRef.value ?? hostEl
  const onPasteImage = (ev: ClipboardEvent) => {
    const candidate = interceptEditorContainerImagePaste({
      ev,
      editorHostEl: hostEl,
      languageId: props.doc.languageId,
      title: props.doc.title,
      disabled: !editor || showDiffView.value || props.doc.isLargeFilePreview,
    })
    if (!candidate || !editor) return

    const docId = props.doc.docId
    const targetEditor = editor
    const capturedSelections = targetEditor.getSelections()

    void handleMarkdownImagePasteFlow({
      docId,
      candidate,
      deps: {
        savePastedImage: (documentPath, bytes, filenamePrefix) =>
          ipc.savePastedImage(documentPath, bytes, filenamePrefix),
        requestDocumentSave: (id) => docsStore.requestManualSave(id, 'save'),
        getDocumentBoundPath: (id) =>
          docsStore.docs.find((d) => d.docId === id)?.boundPath ?? null,
        insertMarkdownAtCursor: (markdown) => {
          const liveDoc = docsStore.docs.find((d) => d.docId === docId)
          if (!liveDoc) return false
          if (editor && editor === targetEditor && currentBoundDocId === docId) {
            const sels = editor.getSelections() ?? capturedSelections
            if (sels && sels.length > 0) {
              const edits = sels.map((range) => ({
                range,
                text: markdown,
                forceMoveMarkers: true,
              }))
              editor.executeEdits('frostnote-image-paste', edits)
              editor.focus()
              return true
            }
          }
          // 兜底：若焦点已切换但原模型仍在，直接在末尾追加
          const model = ensureMonacoModel(docId, liveDoc.content, liveDoc.languageId)
          const lastLine = model.getLineCount()
          const lastCol = model.getLineMaxColumn(lastLine)
          const prefix = lastCol > 1 ? '\n' : ''
          model.pushEditOperations(
            [],
            [
              {
                range: new monaco.Range(lastLine, lastCol, lastLine, lastCol),
                text: `${prefix}${markdown}`,
              },
            ],
            () => null,
          )
          return true
        },
        showToast: (text, isError) => docsStore.showToast(text, isError),
        parseErrorMessage: (err) => parseIpcError(err).message,
      },
    })
  }
  pasteCaptureEl.addEventListener('paste', onPasteImage, true)

  editor = monaco.editor.create(hostEl, buildEditorOptions())
  registerPaneEditor(props.pane, editor)

  // 监听编辑器内复制/剪切填充历史剪贴板
  const domNode = editor.getDomNode()
  const onCopyOrCut = () => {
    if (!editor) return
    const model = editor.getModel()
    const sel = editor.getSelection()
    if (model && sel && !sel.isEmpty()) {
      pushClipboardHistory(model.getValueInRange(sel))
    }
  }
  domNode?.addEventListener('copy', onCopyOrCut)
  domNode?.addEventListener('cut', onCopyOrCut)

  const onScrollInteract = () => {
    emit('scroll-interact')
  }
  domNode?.addEventListener('wheel', onScrollInteract, { passive: true })
  domNode?.addEventListener('pointerdown', onScrollInteract, { passive: true })
  domNode?.addEventListener('touchstart', onScrollInteract, { passive: true })
  domNode?.addEventListener('keydown', onScrollInteract, { passive: true })

  disposables.push(
    {
      dispose() {
        pasteCaptureEl.removeEventListener('paste', onPasteImage, true)
        domNode?.removeEventListener('copy', onCopyOrCut)
        domNode?.removeEventListener('cut', onCopyOrCut)
        domNode?.removeEventListener('wheel', onScrollInteract)
        domNode?.removeEventListener('pointerdown', onScrollInteract)
        domNode?.removeEventListener('touchstart', onScrollInteract)
        domNode?.removeEventListener('keydown', onScrollInteract)
      },
    },
    editor.onDidFocusEditorText(() => {
      setFocusedPane(props.pane)
      docsStore.focusedPaneSlot = props.pane
      docsStore.activeDocId = props.doc.docId
    }),
    editor.onDidChangeModelContent((ev) => {
      if (suppressingChange || !editor) return
      const model = editor.getModel()
      if (!model) return
      for (const ch of ev.changes) {
        if (ch.text.length > 0 && ch.text.length <= 4 && !ev.isFlush) {
          recordMacroInsert(ch.text)
        }
      }
      docsStore.onContentChanged(props.doc.docId, model.getValue())
      scheduleDiffRefresh()
      scheduleSpellCheck()
    }),
    editor.onDidChangeCursorPosition((ev) => {
      if (props.pane === docsStore.focusedPaneSlot || docsStore.activeDocId === props.doc.docId) {
        props.doc.cursorLine = ev.position.lineNumber
        props.doc.cursorColumn = ev.position.column
      }
      if (Math.abs(ev.position.lineNumber - lastJumpRecordedLine) >= 8) {
        recordJumpLocation({
          docId: props.doc.docId,
          boundPath: props.doc.boundPath,
          lineNumber: lastJumpRecordedLine,
          column: 1,
        })
        lastJumpRecordedLine = ev.position.lineNumber
      }
    }),
    editor.onDidChangeCursorSelection((ev) => {
      const count = 1 + (ev.secondarySelections?.length ?? 0)
      props.doc.selectionCount = count
      const model = editor?.getModel()
      const sels = editor?.getSelections()
      if (model && sels) {
        let selectedChars = 0
        for (const s of sels) {
          if (!s.isEmpty()) {
            selectedChars += model.getValueInRange(s).length
          }
        }
        props.doc.selectedCharCount = selectedChars
        recordSoftSelection(props.doc.docId, model.getAlternativeVersionId(), sels)
      }
    }),
    editor.onDidScrollChange((ev) => {
      if (props.pane === 0) {
        props.doc.scrollTop = Math.round(ev.scrollTop)
      }
      if (ev.scrollTopChanged && !suppressingChange && !showDiffView.value) {
        scheduleEmitScrollSync()
      }
    }),
    // 点击左侧行差异槽标可弹出该差异块并一键还原
    editor.onMouseDown((ev) => {
      if (ev.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS) {
        const line = ev.target.position?.lineNumber
        if (line) {
          const hunk = findHunkAtLine(line)
          if (hunk) {
            uiStore.hunkInspect = { docId: props.doc.docId, hunk }
          }
        }
      }
    }),
  )

  attachDocument(props.doc)

  // 用分栏实际宽度即时重算布局与内边距，避免侧栏/分栏切换时首行跳出视野或滚动条错位
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect || !editor) return
      const nextWidth = Math.round(rect.width)
      if (nextWidth > 0 && nextWidth !== paneWidth.value) {
        paneWidth.value = nextWidth
        editor.updateOptions(buildEditorOptions())
      }
      editor.layout({ width: rect.width, height: rect.height })
    })
    resizeObserver.observe(hostEl)
  }
}

function disposeDiffEditor(): void {
  if (diffEditor) {
    diffEditor.dispose()
    diffEditor = null
  }
  if (diffOriginalModel) {
    diffOriginalModel.dispose()
    diffOriginalModel = null
  }
  if (diffModifiedModel) {
    diffModifiedModel.dispose()
    diffModifiedModel = null
  }
}

function mountDiffEditor(): void {
  disposeDiffEditor()
  if (!diffHostRef.value) return
  const baseText = props.doc.externalConflict?.diskText ?? props.doc.diffBaseText
  if (baseText === null) return
  initMonacoOfflineEnvironment()
  syncCurrentMonacoTheme()
  diffEditor = monaco.editor.createDiffEditor(diffHostRef.value, {
    theme: isDark.value ? 'frostnote-dark' : 'frostnote-light',
    readOnly: true,
    automaticLayout: true,
    renderSideBySide: true,
    fontSize: 13,
  })
  diffOriginalModel = monaco.editor.createModel(baseText, props.doc.languageId)
  diffModifiedModel = monaco.editor.createModel(props.doc.content, props.doc.languageId)
  diffEditor.setModel({ original: diffOriginalModel, modified: diffModifiedModel })
}

watch(
  () => props.doc.docId,
  () => {
    showDiffView.value = false
    dismissedMetaWarning.value = false
    disposeDiffEditor()
    attachDocument(props.doc)
  },
)

watch(
  () => props.doc.bookmarks,
  () => {
    applyBookmarkDecorations()
    editor?.updateOptions(buildEditorOptions())
  },
  { deep: true },
)

watch(
  () => [props.doc.diffBaseText, props.doc.diffBaseMode],
  () => {
    void refreshIncrementalDiff()
    if (showDiffView.value) {
      requestAnimationFrame(() => mountDiffEditor())
    }
  },
)

watch(
  () => [settingsStore.settings.spellCheckEnabled, settingsStore.settings.spellUserDictionary],
  () => scheduleSpellCheck(),
  { deep: true },
)

watch(
  [
    isDark,
    () => settingsStore.settings.appearance.themePreset,
    () => settingsStore.settings.customTheme,
  ],
  () => {
    syncCurrentMonacoTheme()
  },
  { deep: true },
)

watch(
  [viewOpts, isDark, () => uiStore.distractionFree],
  () => {
    if (editor) {
      editor.updateOptions(buildEditorOptions())
      editor.layout()
    }
  },
  { deep: true },
)

watch(showDiffView, (open) => {
  if (open) {
    requestAnimationFrame(() => mountDiffEditor())
  } else {
    disposeDiffEditor()
  }
})

watch(
  () => props.doc.externalConflict,
  (conflict) => {
    if (!conflict && props.doc.diffBaseMode === 'disk') {
      showDiffView.value = false
      disposeDiffEditor()
    }
  },
)

onMounted(() => {
  mountEditor()
})

onBeforeUnmount(() => {
  if (diffTimer) clearTimeout(diffTimer)
  if (spellTimer) clearTimeout(spellTimer)
  if (scrollSyncRafId !== null) {
    cancelAnimationFrame(scrollSyncRafId)
    scrollSyncRafId = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  if (editor && currentBoundDocId) {
    savePaneViewState(props.pane, currentBoundDocId, editor)
  }
  disposeDiffEditor()
  for (const d of disposables) {
    d.dispose()
  }
  disposables.length = 0
  registerPaneEditor(props.pane, null)
  if (editor) {
    editor.dispose()
    editor = null
  }
})

async function overwriteDiskAnyway(): Promise<void> {
  await docsStore.saveBoundDocumentInPlace(props.doc.docId, { forceOverwrite: true })
}

async function reopenByXmlDeclaredEncoding(): Promise<void> {
  if (!props.doc.boundPath || !xmlEncodingMismatch.value) return
  await docsStore.openFileFromPath(props.doc.boundPath, {
    forcedEncoding: xmlEncodingMismatch.value.suggestedSpec,
  })
}

defineExpose({
  inspectHunkAtCursor,
  getMarkdownScrollSnapshot,
  syncToMarkdownSnapshot,
  toggleFullDiffView: () => {
    showDiffView.value = !showDiffView.value
  },
})
</script>

<template>
  <div ref="paneRootRef" class="editor-pane" :class="{ 'plain-canvas': viewOpts.isPlainText }">
    <!-- 外部修改冲突提示条 -->
    <div v-if="doc.externalConflict" class="conflict-bar">
      <span class="conflict-text">磁盘上的文件已被其他程序修改，已暂停自动保存以防覆盖。</span>
      <div class="conflict-actions">
        <button class="btn-quiet" @click="showDiffView = !showDiffView">
          {{ showDiffView ? '返回编辑' : '查看差异' }}
        </button>
        <button class="btn-quiet" @click="docsStore.requestManualSave(doc.docId, 'save_copy')">另存副本</button>
        <button class="btn-quiet" @click="docsStore.revertDocumentToDisk(doc.docId)">重新载入</button>
        <button class="btn-danger" @click="overwriteDiskAnyway">确认覆盖</button>
      </div>
    </div>

    <!-- XML 编码声明矛盾 / 混合换行 / 解码替换 / RTF 源码温和提示条（不篡改原文） -->
    <div
      v-else-if="
        !dismissedMetaWarning &&
        (xmlEncodingMismatch || doc.hadEncodingReplacement || doc.hasMixedLineEndings || doc.isRtfSource)
      "
      class="meta-notice-bar"
    >
      <span class="meta-notice-text">
        <template v-if="xmlEncodingMismatch">
          XML 声明编码为 {{ xmlEncodingMismatch.declared }}，与当前打开编码不一致（不会自动修改原文声明）。
        </template>
        <template v-else-if="doc.hadEncodingReplacement">
          文件按当前编码解码时出现替换字符，建议重新选择原编码打开或另存副本以避免有损覆盖。
        </template>
        <template v-else-if="doc.hasMixedLineEndings">
          检测到文件混合使用 LF 与 CRLF 换行，保存时将统一按当前选定换行符写出。
        </template>
        <template v-else-if="doc.isRtfSource">
          RTF 富文本当前以纯文本源码模式查看，不执行富文本版式渲染。
        </template>
      </span>
      <div class="conflict-actions">
        <button
          v-if="xmlEncodingMismatch && doc.boundPath"
          class="btn-quiet"
          @click="reopenByXmlDeclaredEncoding"
        >
          按 {{ xmlEncodingMismatch.declared }} 重开
        </button>
        <button
          v-if="doc.hadEncodingReplacement || doc.hasMixedLineEndings"
          class="btn-quiet"
          @click="docsStore.requestManualSave(doc.docId, 'save_copy')"
        >
          另存副本…
        </button>
        <button class="btn-quiet" @click="dismissedMetaWarning = true">知道了</button>
      </div>
    </div>

    <!-- Git / 行级差异基线提示条（当用户切换到 Git HEAD / 暂存区 或打开逐块差异面板时显示） -->
    <div
      v-else-if="doc.diffBaseMode !== 'disk' || activeHunkInspect"
      class="hunk-bar"
    >
      <div class="hunk-bar-top">
        <span class="hunk-badge">
          差异基线：{{ diffBaseLabel }}（共 {{ diffHunks.length }} 处差异块）
        </span>
        <div class="hunk-controls">
          <button
            class="mini-pill"
            :class="{ active: doc.diffBaseMode === 'disk' }"
            @click="switchDiffBase('disk')"
          >
            磁盘
          </button>
          <button
            class="mini-pill"
            :class="{ active: doc.diffBaseMode === 'git_index' }"
            @click="switchDiffBase('git_index')"
          >
            暂存区
          </button>
          <button
            class="mini-pill"
            :class="{ active: doc.diffBaseMode === 'git_head' }"
            @click="switchDiffBase('git_head')"
          >
            HEAD
          </button>
          <button class="btn-quiet" @click="showDiffView = !showDiffView">
            {{ showDiffView ? '返回编辑' : '全文件对比' }}
          </button>
          <button
            v-if="activeHunkInspect"
            class="btn-primary"
            @click="revertInspectedHunk(activeHunkInspect)"
          >
            还原此块
          </button>
          <button
            v-if="activeHunkInspect"
            class="btn-quiet"
            @click="uiStore.hunkInspect = null"
          >
            收起
          </button>
        </div>
      </div>

      <div v-if="activeHunkInspect" class="hunk-preview">
        <div v-for="(line, i) in activeHunkInspect.oldLines" :key="'old-' + i" class="hunk-old">
          - {{ line }}
        </div>
        <div v-for="(line, i) in activeHunkInspect.newLines" :key="'new-' + i" class="hunk-new">
          + {{ line }}
        </div>
      </div>
    </div>

    <div v-if="showDiffView && (doc.externalConflict || doc.diffBaseText !== null)" class="diff-container">
      <div class="diff-legend">
        <span>左侧：{{ doc.externalConflict ? '磁盘最新内容' : diffBaseLabel }}</span>
        <span>右侧：当前编辑内容</span>
      </div>
      <div ref="diffHostRef" class="diff-host" />
    </div>

    <div
      v-show="!showDiffView"
      ref="editorHostRef"
      class="monaco-host"
    />
  </div>
</template>

<style scoped>
.editor-pane {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
  overflow: hidden;
}

.monaco-host {
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 0;
}

.meta-notice-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 14px;
  background: var(--bg-statusbar);
  border-bottom: 1px solid var(--border-hairline);
  font-size: 12px;
}

.meta-notice-text {
  color: var(--text-secondary);
}

.conflict-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 14px;
  background: var(--warning-soft);
  border-bottom: 1px solid var(--border-hairline);
  font-size: 12px;
}

.conflict-text {
  color: var(--warning);
  font-weight: 500;
}

.conflict-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hunk-bar {
  background: var(--bg-statusbar);
  border-bottom: 1px solid var(--border-hairline);
  padding: 6px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hunk-bar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.hunk-badge {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.hunk-controls {
  display: flex;
  align-items: center;
  gap: 5px;
}

.mini-pill {
  padding: 2px 8px;
  border-radius: 5px;
  font-size: 11px;
  border: 1px solid var(--border-control);
  color: var(--text-secondary);
}

.mini-pill.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--text-on-accent);
}

.hunk-preview {
  max-height: 120px;
  overflow-y: auto;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--bg-canvas);
  border: 1px solid var(--border-hairline);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.45;
  user-select: text;
}

.hunk-old {
  color: var(--danger);
  white-space: pre-wrap;
}

.hunk-new {
  color: var(--success);
  white-space: pre-wrap;
}

.diff-container {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.diff-legend {
  display: flex;
  justify-content: space-around;
  padding: 5px 12px;
  font-size: 11.5px;
  color: var(--text-secondary);
  background: var(--bg-statusbar);
  border-bottom: 1px solid var(--border-hairline);
}

.diff-host {
  flex: 1;
  min-height: 0;
}
</style>
