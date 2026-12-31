<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { useUiStore } from '../stores/ui'
import { useDocumentsStore, basenameOf, dirnameOf, joinDirAndName } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useWorkspaceStore } from '../stores/workspace'
import { ipc } from '../ipc/bridge'
import {
  captureFocusedEditorViewSnapshot,
  restoreFocusedEditorViewSnapshot,
  type FocusedEditorViewSnapshot,
} from '../editor/monaco-adapter'
import {
  applyFormatToFilename,
  finalizeFilenameForSave,
  getFormatDisplayTitle,
  getPinnedSaveFormats,
  getStemSelectionRange,
  isBlockedOfficeFilename,
  normalizeClientExtension,
  SAVE_FORMAT_CATEGORY_LABELS,
  SAVE_FORMATS,
  searchSaveFormats,
  syncFormatFromTypedFilename,
  type SaveFormatCategory,
  type SaveFormatMeta,
} from '../editor/formats'
import type { EncodingSpec, FileIdentity, LineEnding } from '../types/models'

const uiStore = useUiStore()
const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const workspaceStore = useWorkspaceStore()

const cardRef = ref<HTMLElement | null>(null)
const nameInputRef = ref<HTMLInputElement | null>(null)
const formatTriggerRef = ref<HTMLButtonElement | null>(null)
const formatSearchInputRef = ref<HTMLInputElement | null>(null)
const formatListRef = ref<HTMLElement | null>(null)
const keepBothBtnRef = ref<HTMLButtonElement | null>(null)

let savedEditorView: FocusedEditorViewSnapshot | null = null

const filename = ref('')
const targetDir = ref('')
const useSystemDefaultDir = ref(false)
const formatId = ref('plaintext')
const customExt = ref('')
const encoding = ref<EncodingSpec>('utf8')
const lineEnding = ref<LineEnding>('lf')

const moreExpanded = ref(false)
const formatMenuOpen = ref(false)
const formatDropdownUpward = ref(false)
const formatListMaxHeight = ref(214)
const formatQuery = ref('')
const formatHighlightIdx = ref(0)
const submitting = ref(false)
const imeComposing = ref(false)
const userTouchedFormat = ref(false)

// 字段级错误与受控重名冲突状态（每次修改名称/目录/格式都会立即撤销旧覆盖许可）
const fieldErrors = ref<{
  name: string | null
  dir: string | null
  encoding: string | null
  general: string | null
}>({
  name: null,
  dir: null,
  encoding: null,
  general: null,
})

const conflictState = ref<{
  targetPath: string
  existingIdentity: FileIdentity | null
  suggestedCopyName: string
  changedDuringConfirm: boolean
} | null>(null)

const openTabConflict = ref<{
  docId: string
  title: string
} | null>(null)

const ENCODING_OPTIONS: { value: EncodingSpec; label: string }[] = [
  { value: 'utf8', label: 'UTF-8' },
  { value: 'utf8_bom', label: 'UTF-8 BOM' },
  { value: 'utf16_le', label: 'UTF-16 LE' },
  { value: 'utf16_be', label: 'UTF-16 BE' },
  { value: 'gb18030', label: 'GB18030' },
  { value: 'gbk', label: 'GBK' },
  { value: 'windows1252', label: 'Windows-1252' },
]

const sheet = computed(() => uiStore.saveSheet)

const sheetTitle = computed(() => {
  switch (sheet.value?.mode) {
    case 'save_as':
      return '另存为'
    case 'save_copy':
      return '保存副本'
    default:
      return '保存文档'
  }
})

const targetDoc = computed(() =>
  sheet.value ? docsStore.docs.find((d) => d.docId === sheet.value!.docId) ?? null : null,
)

const locationOptions = computed(() => {
  const list: Array<{ path: string; label: string; tag?: string; isSystemDefault?: boolean }> = []
  const seen = new Set<string>()
  const push = (path: string, label: string, tag?: string, isSystemDefault?: boolean) => {
    const clean = path.trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    list.push({ path: clean, label, tag, isSystemDefault })
  }

  // 1. 当前面板已选位置（确保手选外部目录也在下拉框中可见）
  if (targetDir.value) {
    const isDefault = targetDir.value === settingsStore.effectiveDefaultSaveDir
    push(
      targetDir.value,
      basenameOf(targetDir.value),
      isDefault ? '默认' : undefined,
      isDefault && !settingsStore.settings.defaultSaveDir?.trim(),
    )
  }

  // 2. 本篇原目录 / 项目目标目录
  if (targetDoc.value?.boundPath) {
    const d = dirnameOf(targetDoc.value.boundPath)
    push(d, basenameOf(d), '当前文件')
  }
  if (targetDoc.value?.treeTargetDir) {
    push(targetDoc.value.treeTargetDir, basenameOf(targetDoc.value.treeTargetDir), '项目')
  }

  // 3. 全局默认目录
  const defaultDir = settingsStore.effectiveDefaultSaveDir
  if (defaultDir) {
    push(
      defaultDir,
      settingsStore.effectiveDefaultSaveDirName,
      '默认',
      !settingsStore.settings.defaultSaveDir?.trim(),
    )
  }

  // 4. 工作区根目录
  for (const root of workspaceStore.roots) {
    push(root, basenameOf(root), '项目')
  }

  // 5. 快捷扩展已导入常用目录（仅开启开关时展示）
  if (settingsStore.settings.quickExtensions.showFavoriteFolders) {
    for (const fav of settingsStore.settings.quickExtensions.importedFavorites) {
      push(fav.path, fav.displayName, '快捷扩展')
    }
  }

  // 6. 本地常用目录
  for (const fav of settingsStore.settings.quickExtensions.localFavorites) {
    push(fav.path, fav.displayName, '常用')
  }

  return list
})

const pinnedFormats = computed(() => getPinnedSaveFormats())

interface FlatFormatOption {
  id: string
  label: string
  extHint: string
  note?: string
}

const formatOptionGroups = computed(() => {
  const q = formatQuery.value.trim()
  if (q) {
    const matched = searchSaveFormats(q)
    return {
      searching: true,
      pinned: [] as SaveFormatMeta[],
      categories: [] as Array<{ key: SaveFormatCategory; label: string; items: SaveFormatMeta[] }>,
      filtered: matched,
    }
  }

  const pinnedIds = new Set(pinnedFormats.value.map((f) => f.id))
  const catOrder: SaveFormatCategory[] = [
    'writing',
    'data',
    'markup_config',
    'web',
    'source',
    'ops',
  ]
  const categories = catOrder
    .map((key) => ({
      key,
      label: SAVE_FORMAT_CATEGORY_LABELS[key],
      items: SAVE_FORMATS.filter((f) => f.category === key && !pinnedIds.has(f.id)),
    }))
    .filter((c) => c.items.length > 0)

  return {
    searching: false,
    pinned: pinnedFormats.value,
    categories,
    filtered: [] as SaveFormatMeta[],
  }
})

const flatFormatOptions = computed<FlatFormatOption[]>(() => {
  const rows: FlatFormatOption[] = []
  const toRow = (f: SaveFormatMeta): FlatFormatOption => ({
    id: f.id,
    label: f.label,
    extHint: f.preferredExt
      ? `.${f.preferredExt}`
      : f.exactFilenames?.length
        ? f.exactFilenames[0]
        : '',
    note: f.note,
  })

  if (formatOptionGroups.value.searching) {
    for (const f of formatOptionGroups.value.filtered) rows.push(toRow(f))
  } else {
    for (const f of formatOptionGroups.value.pinned) rows.push(toRow(f))
    for (const cat of formatOptionGroups.value.categories) {
      for (const f of cat.items) rows.push(toRow(f))
    }
  }

  rows.push(
    { id: 'custom', label: '自定义扩展名', extHint: '手填后缀' },
    { id: 'exact', label: '保留完整文件名（不补后缀）', extHint: '原样保存' },
  )
  return rows
})

const resolvedFinalFilename = computed(() =>
  finalizeFilenameForSave(filename.value, formatId.value, customExt.value),
)

const resolvedFullPath = computed(() => {
  const name = resolvedFinalFilename.value || filename.value.trim()
  if (!name) return targetDir.value
  return joinDirAndName(targetDir.value, name)
})

const displayPreviewPath = computed(() => {
  const full = resolvedFullPath.value
  const docsDir = settingsStore.env.documentsDir
  if (docsDir) {
    const home = dirnameOf(docsDir)
    if (home && home.length > 1 && full.startsWith(home)) {
      return `~${full.slice(home.length)}`
    }
  }
  return full
})

const currentFormatDisplay = computed(() => getFormatDisplayTitle(formatId.value, customExt.value))

const encodingSummaryLabel = computed(() => {
  const enc = ENCODING_OPTIONS.find((e) => e.value === encoding.value)?.label ?? 'UTF-8'
  const eol = lineEnding.value === 'crlf' ? 'CRLF' : 'LF'
  return `${enc} · ${eol}`
})

function clearErrorsAndConflict(): void {
  fieldErrors.value = { name: null, dir: null, encoding: null, general: null }
  conflictState.value = null
  openTabConflict.value = null
}

function focusNameStem(): void {
  void nextTick(() => {
    const input = nameInputRef.value
    if (!input) return
    input.focus()
    const [start, end] = getStemSelectionRange(filename.value)
    input.setSelectionRange(start, end)
  })
}

function scrollHighlightedFormatIntoView(): void {
  void nextTick(() => {
    const activeEl = formatListRef.value?.querySelector<HTMLElement>('.format-option.highlighted')
    activeEl?.scrollIntoView({ block: 'nearest' })
  })
}

function computeDropdownPlacement(): void {
  const rect = formatTriggerRef.value?.getBoundingClientRect()
  if (!rect) {
    formatDropdownUpward.value = false
    formatListMaxHeight.value = 214
    return
  }
  const vh = window.innerHeight || 760
  const spaceBelow = vh - rect.bottom - 16
  const spaceAbove = rect.top - 16
  // 头部搜索框 + 底部双固定项共约 114px
  const chromeHeight = 114
  if (spaceBelow < 210 && spaceAbove > spaceBelow) {
    formatDropdownUpward.value = true
    formatListMaxHeight.value = Math.max(88, Math.min(214, Math.floor(spaceAbove - chromeHeight)))
  } else {
    formatDropdownUpward.value = false
    formatListMaxHeight.value = Math.max(88, Math.min(214, Math.floor(spaceBelow - chromeHeight)))
  }
}

watch(
  () => uiStore.saveSheet,
  (next) => {
    if (!next) {
      formatMenuOpen.value = false
      formatQuery.value = ''
      clearErrorsAndConflict()
      return
    }
    // 面板展开前保存原编辑器光标、选区与滚动位置，关闭后精确还原
    savedEditorView = captureFocusedEditorViewSnapshot()

    filename.value = next.initialName
    targetDir.value = next.targetDir
    useSystemDefaultDir.value = next.useSystemDefaultDir
    formatId.value = next.formatId
    customExt.value = next.customExt
    encoding.value = next.encoding
    lineEnding.value = next.lineEnding
    moreExpanded.value = false
    formatMenuOpen.value = false
    formatQuery.value = ''
    formatHighlightIdx.value = 0
    submitting.value = false
    userTouchedFormat.value = false
    clearErrorsAndConflict()

    if (next.initialError) {
      fieldErrors.value[next.initialError.field] = next.initialError.message
      if (next.initialError.field === 'encoding') {
        moreExpanded.value = true
      }
    }

    focusNameStem()
  },
  { immediate: true },
)

// 同文档重复按 ⌘S 时聚焦当前已打开的面板，不叠弹窗
watch(
  () => uiStore.saveSheetFocusTick,
  () => {
    if (uiStore.saveSheet) {
      focusNameStem()
    }
  },
)

function onNameInput(): void {
  clearErrorsAndConflict()
  const synced = syncFormatFromTypedFilename(filename.value, formatId.value, customExt.value)
  formatId.value = synced.formatId
  customExt.value = synced.customExt
}

function onNameBlur(): void {
  if (formatMenuOpen.value) return
  const raw = filename.value.trim()
  if (!raw) return
  const finalized = finalizeFilenameForSave(raw, formatId.value, customExt.value)
  if (finalized && finalized !== filename.value) {
    filename.value = finalized
  }
}

function onCustomExtInput(): void {
  clearErrorsAndConflict()
  const clean = normalizeClientExtension(customExt.value)
  if (clean && filename.value.trim()) {
    filename.value = applyFormatToFilename(filename.value, 'custom', clean)
  }
}

function selectLocationFromDropdown(ev: Event): void {
  const val = (ev.target as HTMLSelectElement).value
  if (val === '__SYSTEM_SAVE_DIALOG__') {
    void openSystemSaveLocationPicker()
    ;(ev.target as HTMLSelectElement).value = targetDir.value
    return
  }
  clearErrorsAndConflict()
  targetDir.value = val
  const matched = locationOptions.value.find((o) => o.path === val)
  useSystemDefaultDir.value = Boolean(matched?.isSystemDefault)
}

async function resolveDialogFallbackDir(): Promise<string | undefined> {
  if (targetDir.value) {
    const check = await ipc.checkDirectoryAccessible(targetDir.value).catch(() => null)
    if (check?.exists && check.isDir) {
      return targetDir.value
    }
  }
  return settingsStore.env.documentsDir || undefined
}

async function pickFolderViaDialog(): Promise<void> {
  const fallbackDir = await resolveDialogFallbackDir()
  const chosen = await ipc.pickFolder('选择保存目录', fallbackDir)
  if (!chosen) {
    // 取消选址回到同一面板，保留全部已输入值
    focusNameStem()
    return
  }
  clearErrorsAndConflict()
  targetDir.value = chosen
  useSystemDefaultDir.value =
    chosen === settingsStore.effectiveDefaultSaveDir && !settingsStore.settings.defaultSaveDir?.trim()
  focusNameStem()
}

async function openSystemSaveLocationPicker(): Promise<void> {
  const fallbackDir = await resolveDialogFallbackDir()
  const suggestedName = resolvedFinalFilename.value || filename.value.trim()
  const suggested = fallbackDir && suggestedName
    ? joinDirAndName(fallbackDir, suggestedName)
    : resolvedFullPath.value || fallbackDir
  const chosenPath = await ipc.pickSavePath(suggested)
  if (!chosenPath) {
    focusNameStem()
    return
  }
  clearErrorsAndConflict()
  targetDir.value = dirnameOf(chosenPath)
  useSystemDefaultDir.value = false
  const chosenBase = basenameOf(chosenPath)
  // 若系统框返回未带扩展名的名称，按当前已选格式自动补全并复核
  const finalized = finalizeFilenameForSave(chosenBase, formatId.value, customExt.value)
  filename.value = finalized
  const synced = syncFormatFromTypedFilename(finalized, formatId.value, customExt.value)
  formatId.value = synced.formatId
  customExt.value = synced.customExt
  focusNameStem()
}

function toggleFormatMenu(): void {
  formatMenuOpen.value = !formatMenuOpen.value
  if (formatMenuOpen.value) {
    computeDropdownPlacement()
    formatQuery.value = ''
    const idx = flatFormatOptions.value.findIndex((o) => o.id === formatId.value)
    formatHighlightIdx.value = idx >= 0 ? idx : 0
    void nextTick(() => {
      formatSearchInputRef.value?.focus()
      scrollHighlightedFormatIntoView()
    })
  }
}

function chooseFormat(nextFormatId: string): void {
  clearErrorsAndConflict()
  userTouchedFormat.value = true
  formatId.value = nextFormatId
  formatMenuOpen.value = false
  formatQuery.value = ''

  if (nextFormatId !== 'custom') {
    customExt.value = ''
    filename.value = applyFormatToFilename(filename.value, nextFormatId)
  } else {
    const clean = normalizeClientExtension(customExt.value)
    if (clean) {
      filename.value = applyFormatToFilename(filename.value, 'custom', clean)
    }
  }
  focusNameStem()
}

function onFormatQueryInput(): void {
  formatHighlightIdx.value = 0
  scrollHighlightedFormatIntoView()
}

function onFormatMenuKeydown(ev: KeyboardEvent): void {
  if (imeComposing.value || ev.isComposing || ev.keyCode === 229) return

  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    formatMenuOpen.value = false
    focusNameStem()
    return
  }
  if (ev.key === 'ArrowDown') {
    ev.preventDefault()
    ev.stopPropagation()
    const total = flatFormatOptions.value.length
    if (total > 0) {
      formatHighlightIdx.value = (formatHighlightIdx.value + 1) % total
      scrollHighlightedFormatIntoView()
    }
    return
  }
  if (ev.key === 'ArrowUp') {
    ev.preventDefault()
    ev.stopPropagation()
    const total = flatFormatOptions.value.length
    if (total > 0) {
      formatHighlightIdx.value = (formatHighlightIdx.value - 1 + total) % total
      scrollHighlightedFormatIntoView()
    }
    return
  }
  if (ev.key === 'Enter') {
    ev.preventDefault()
    ev.stopPropagation()
    const picked = flatFormatOptions.value[formatHighlightIdx.value]
    if (picked) {
      chooseFormat(picked.id)
    }
  }
}

function trapTabFocus(ev: KeyboardEvent): void {
  const root = cardRef.value
  if (!root) return
  const focusables = Array.from(
    root.querySelectorAll<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null)
  if (focusables.length === 0) return

  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const current = document.activeElement as HTMLElement | null

  if (ev.shiftKey) {
    if (!current || current === first || !root.contains(current)) {
      ev.preventDefault()
      last.focus()
    }
  } else {
    if (!current || current === last || !root.contains(current)) {
      ev.preventDefault()
      first.focus()
    }
  }
}

function onSheetKeydown(ev: KeyboardEvent): void {
  if (imeComposing.value || ev.isComposing || ev.keyCode === 229) return

  if (ev.key === 'Tab') {
    trapTabFocus(ev)
    return
  }

  if (formatMenuOpen.value) {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      formatMenuOpen.value = false
      focusNameStem()
    }
    return
  }

  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    cancelSheet()
    return
  }

  if (ev.key === 'Enter') {
    const tag = (ev.target as HTMLElement | null)?.tagName
    if (tag === 'BUTTON' || tag === 'SELECT') return
    ev.preventDefault()
    ev.stopPropagation()
    // 存在未决重名冲突时，回车绝不直接触发替换！
    if (conflictState.value) {
      keepBothBtnRef.value?.focus()
      return
    }
    void submitSave('fail_if_exists')
  }
}

function dismissUpgradeNotice(): void {
  void settingsStore.updateSettings((d) => {
    d.savePanelUpgradeNoticePending = false
  })
}

function finishAndRestoreEditor(result: 'saved' | 'cancelled' | 'failed'): void {
  const snapshot = savedEditorView
  savedEditorView = null
  uiStore.closeSaveSheet(result)
  void nextTick(() => restoreFocusedEditorViewSnapshot(snapshot))
}

function cancelSheet(): void {
  finishAndRestoreEditor('cancelled')
}

function switchToConflictingTab(): void {
  if (!openTabConflict.value) return
  const id = openTabConflict.value.docId
  savedEditorView = null
  uiStore.closeSaveSheet('cancelled')
  docsStore.activateDocument(id)
}

async function refreshWorkspaceTreeIfInside(savedPath: string): Promise<void> {
  if (workspaceStore.roots.length === 0) return
  const parentDir = dirnameOf(savedPath)
  const normParent = parentDir.replace(/[\\/]+$/, '')
  const matched = workspaceStore.roots.some((root) => {
    const normRoot = root.replace(/[\\/]+$/, '')
    return normParent === normRoot || normParent.startsWith(`${normRoot}/`) || normParent.startsWith(`${normRoot}\\`)
  })
  if (matched) {
    if (workspaceStore.childrenByDir[normParent] || workspaceStore.roots.includes(normParent)) {
      await workspaceStore.loadDirectory(normParent).catch(() => {})
    }
    void workspaceStore.refreshGitInfo()
  }
}

async function submitSave(
  resolutionMode: 'fail_if_exists' | 'keep_both' | 'replace_verified',
): Promise<void> {
  if (!sheet.value || submitting.value) return

  // 关键顺序：必须在清空错误/冲突态之前捕获已核对的目标身份指纹
  const verifiedIdentity =
    resolutionMode === 'replace_verified' ? conflictState.value?.existingIdentity ?? null : null

  const finalName = finalizeFilenameForSave(filename.value, formatId.value, customExt.value)
  filename.value = finalName
  clearErrorsAndConflict()

  if (!finalName) {
    fieldErrors.value.name = '请输入文件名'
    focusNameStem()
    return
  }
  if (!targetDir.value.trim()) {
    fieldErrors.value.dir = '请选择有效的保存目录'
    return
  }
  if (isBlockedOfficeFilename(finalName)) {
    fieldErrors.value.name =
      '暂不支持通过修改扩展名冒充保存为 Word、Excel、PowerPoint 或 PDF 办公格式，请选择文本/代码格式。'
    focusNameStem()
    return
  }

  const finalFullPath = joinDirAndName(targetDir.value, finalName)

  // 检查目标路径是否已在另一标签打开且有未保存改动（避免覆盖另一编辑中标签）
  if (resolutionMode !== 'keep_both') {
    const otherOpen = docsStore.docs.find(
      (d) =>
        d.docId !== sheet.value!.docId &&
        d.boundPath === finalFullPath &&
        docsStore.isDirty(d),
    )
    if (otherOpen) {
      openTabConflict.value = { docId: otherOpen.docId, title: otherOpen.title }
      return
    }
  }

  let resolution:
    | { mode: 'fail_if_exists' }
    | { mode: 'keep_both' }
    | { mode: 'replace_verified'; expected_identity: FileIdentity }
  if (resolutionMode === 'keep_both') {
    resolution = { mode: 'keep_both' }
  } else if (resolutionMode === 'replace_verified') {
    if (!verifiedIdentity) {
      fieldErrors.value.general = '目标文件状态已失效，请重新点击保存核对后再确认替换。'
      return
    }
    resolution = { mode: 'replace_verified', expected_identity: verifiedIdentity }
  } else {
    resolution = { mode: 'fail_if_exists' }
  }

  submitting.value = true
  try {
    const res = await docsStore.executeSaveToTarget({
      docId: sheet.value.docId,
      mode: sheet.value.mode,
      targetDir: targetDir.value,
      filename: finalName,
      useSystemDefaultDir: useSystemDefaultDir.value,
      encoding: encoding.value,
      lineEnding: lineEnding.value,
      conflictResolution: resolution,
      consumeSequenceCounter: sheet.value.usedSequenceSuggestion && sheet.value.mode === 'first_save',
    })

    if (res.ok) {
      if (settingsStore.settings.savePanelUpgradeNoticePending) {
        dismissUpgradeNotice()
      }
      if (res.savedPath) {
        void refreshWorkspaceTreeIfInside(res.savedPath)
      }
      finishAndRestoreEditor('saved')
      return
    }

    const code = res.errorCode ?? 'io_error'
    if (code === 'already_exists' || code === 'target_changed_during_confirmation') {
      conflictState.value = {
        targetPath: res.targetPath || finalFullPath,
        existingIdentity: res.existingIdentity ?? null,
        suggestedCopyName: res.suggestedCopyName || `${finalName} (2)`,
        changedDuringConfirm: code === 'target_changed_during_confirmation',
      }
      // 明确把焦点放到“保留两份”，默认焦点绝不落在“替换”上
      void nextTick(() => keepBothBtnRef.value?.focus())
      return
    }

    if (code === 'invalid_path' || code === 'unsupported_office_target') {
      fieldErrors.value.name = res.errorMessage ?? '文件名无效'
      focusNameStem()
    } else if (code === 'directory_unavailable' || code === 'permission_denied' || code === 'disk_full') {
      fieldErrors.value.dir = res.errorMessage ?? '目标目录不可用或没有写入权限'
    } else if (code === 'encoding_unrepresentable') {
      moreExpanded.value = true
      fieldErrors.value.encoding = res.errorMessage ?? '当前编码无法无损表示文档中的部分字符'
    } else if (code === 'external_conflict') {
      finishAndRestoreEditor('failed')
    } else {
      fieldErrors.value.general = res.errorMessage ?? '保存失败，请重试或更换位置'
    }
  } finally {
    submitting.value = false
  }
}

async function switchEncodingToUtf8AndRetry(): Promise<void> {
  encoding.value = 'utf8'
  fieldErrors.value.encoding = null
  await submitSave('fail_if_exists')
}
</script>

<template>
  <Transition name="glass-modal">
    <div
      v-if="sheet"
      class="sheet-backdrop"
      @keydown="onSheetKeydown"
      @compositionstart.capture="imeComposing = true"
      @compositionend.capture="imeComposing = false"
    >
      <div
        ref="cardRef"
        class="sheet-card glass-popover"
        role="dialog"
        aria-modal="true"
        :aria-label="sheetTitle"
        @click="formatMenuOpen = false"
      >
      <header class="sheet-header">
        <h2 class="sheet-title">{{ sheetTitle }}</h2>
        <span v-if="sheet.mode === 'save_copy'" class="sheet-badge">不影响当前标签</span>
      </header>

      <!-- 升级后首次打开保存面板的简短一次性提示 -->
      <div v-if="settingsStore.settings.savePanelUpgradeNoticePending" class="upgrade-notice">
        <span>新版保存已支持直接选择文件格式，原有的默认目录与命名规则均已保留。</span>
        <button type="button" class="notice-dismiss" @click="dismissUpgradeNotice">知道了</button>
      </div>

      <div class="sheet-form">
        <!-- 1. 名称 -->
        <div class="form-row">
          <label class="form-label" for="save-sheet-name">名称</label>
          <div class="form-field">
            <input
              id="save-sheet-name"
              ref="nameInputRef"
              v-model="filename"
              type="text"
              class="text-input"
              placeholder="例如：月度汇总.sql、mapper.xml 或 .env"
              autocomplete="off"
              spellcheck="false"
              @input="onNameInput"
              @blur="onNameBlur"
            />
            <p v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
          </div>
        </div>

        <!-- 2. 位置 -->
        <div class="form-row">
          <label class="form-label" for="save-sheet-dir">位置</label>
          <div class="form-field">
            <div class="location-line">
              <div class="location-select-wrap">
                <select
                  id="save-sheet-dir"
                  class="location-select"
                  :value="targetDir"
                  :title="targetDir"
                  @change="selectLocationFromDropdown"
                >
                  <option v-for="opt in locationOptions" :key="opt.path" :value="opt.path">
                    {{ opt.label }}{{ opt.tag ? `（${opt.tag}）` : '' }}
                  </option>
                  <option value="__SYSTEM_SAVE_DIALOG__">在系统中选择位置…</option>
                </select>
                <Icon name="chevron-down" :size="12" class="select-chev" />
              </div>
              <button type="button" class="btn-quiet choose-dir-btn" @click="pickFolderViaDialog">
                选择…
              </button>
            </div>
            <div v-if="fieldErrors.dir" class="dir-error-row">
              <p class="field-error">{{ fieldErrors.dir }}</p>
              <button type="button" class="inline-fix-btn" @click="pickFolderViaDialog">
                重选目录…
              </button>
            </div>
          </div>
        </div>

        <!-- 3. 文件格式（支持键入搜索、置顶常用与分类分组，小窗自动限高或向上展开） -->
        <div class="form-row">
          <label class="form-label">文件格式</label>
          <div class="form-field format-field" @click.stop>
            <button
              ref="formatTriggerRef"
              type="button"
              class="format-trigger"
              :class="{ open: formatMenuOpen }"
              :aria-expanded="formatMenuOpen"
              @click="toggleFormatMenu"
              @keydown.arrow-down.prevent="!formatMenuOpen && toggleFormatMenu()"
            >
              <span class="format-trigger-text">{{ currentFormatDisplay }}</span>
              <Icon name="chevron-down" :size="12" class="chev" />
            </button>

            <div
              v-if="sheet.contentSuggestion && !userTouchedFormat && formatId === sheet.contentSuggestion.formatId"
              class="suggestion-hint"
            >
              {{ sheet.contentSuggestion.reason }}，已预选此格式（可随时更改）
            </div>

            <div v-if="formatId === 'custom'" class="custom-ext-row">
              <span class="custom-ext-prefix">.</span>
              <input
                v-model="customExt"
                type="text"
                class="custom-ext-input"
                placeholder="输入扩展名，如 abc 或 d.ts"
                autocomplete="off"
                spellcheck="false"
                @input="onCustomExtInput"
              />
            </div>

            <!-- 展开的可搜索格式列表 -->
            <Transition :name="formatDropdownUpward ? 'glass-pop-up' : 'glass-pop'">
              <div
                v-if="formatMenuOpen"
                class="format-dropdown glass-popover"
                :class="{ upward: formatDropdownUpward }"
                @keydown="onFormatMenuKeydown"
              >
              <div class="format-search-wrap">
                <Icon name="search" :size="13" class="search-icon" />
                <input
                  ref="formatSearchInputRef"
                  v-model="formatQuery"
                  type="text"
                  class="format-search-input"
                  placeholder="搜索格式，如 sql、.xml、md、Markdown…"
                  autocomplete="off"
                  spellcheck="false"
                  @input="onFormatQueryInput"
                />
              </div>

              <div
                ref="formatListRef"
                class="format-list"
                role="listbox"
                :style="{ maxHeight: formatListMaxHeight + 'px' }"
              >
                <template v-if="!formatOptionGroups.searching">
                  <div class="format-group-title">常用格式</div>
                  <button
                    v-for="fmt in formatOptionGroups.pinned"
                    :key="fmt.id"
                    type="button"
                    role="option"
                    :aria-selected="formatId === fmt.id"
                    class="format-option"
                    :class="{
                      selected: formatId === fmt.id,
                      highlighted: flatFormatOptions[formatHighlightIdx]?.id === fmt.id,
                    }"
                    @mouseenter="formatHighlightIdx = flatFormatOptions.findIndex((o) => o.id === fmt.id)"
                    @click="chooseFormat(fmt.id)"
                  >
                    <span class="opt-check">
                      <Icon v-if="formatId === fmt.id" name="check" :size="12" />
                    </span>
                    <span class="opt-label">{{ fmt.label }}</span>
                    <span class="opt-ext">.{{ fmt.preferredExt }}</span>
                  </button>

                  <template v-for="cat in formatOptionGroups.categories" :key="cat.key">
                    <div class="format-group-title">{{ cat.label }}</div>
                    <button
                      v-for="fmt in cat.items"
                      :key="fmt.id"
                      type="button"
                      role="option"
                      :aria-selected="formatId === fmt.id"
                      class="format-option"
                      :class="{
                        selected: formatId === fmt.id,
                        highlighted: flatFormatOptions[formatHighlightIdx]?.id === fmt.id,
                      }"
                      @mouseenter="formatHighlightIdx = flatFormatOptions.findIndex((o) => o.id === fmt.id)"
                      @click="chooseFormat(fmt.id)"
                    >
                      <span class="opt-check">
                        <Icon v-if="formatId === fmt.id" name="check" :size="12" />
                      </span>
                      <span class="opt-label">
                        {{ fmt.label }}
                        <span v-if="fmt.note" class="opt-note">{{ fmt.note }}</span>
                      </span>
                      <span class="opt-ext">
                        {{ fmt.preferredExt ? `.${fmt.preferredExt}` : fmt.exactFilenames?.[0] || '' }}
                      </span>
                    </button>
                  </template>
                </template>

                <template v-else>
                  <button
                    v-for="fmt in formatOptionGroups.filtered"
                    :key="fmt.id"
                    type="button"
                    role="option"
                    :aria-selected="formatId === fmt.id"
                    class="format-option"
                    :class="{
                      selected: formatId === fmt.id,
                      highlighted: flatFormatOptions[formatHighlightIdx]?.id === fmt.id,
                    }"
                    @mouseenter="formatHighlightIdx = flatFormatOptions.findIndex((o) => o.id === fmt.id)"
                    @click="chooseFormat(fmt.id)"
                  >
                    <span class="opt-check">
                      <Icon v-if="formatId === fmt.id" name="check" :size="12" />
                    </span>
                    <span class="opt-label">{{ fmt.label }}</span>
                    <span class="opt-ext">
                      {{ fmt.preferredExt ? `.${fmt.preferredExt}` : fmt.exactFilenames?.[0] || '' }}
                    </span>
                  </button>
                  <div v-if="formatOptionGroups.filtered.length === 0" class="format-empty">
                    未匹配预设格式，可使用下方自定义扩展名或保留完整文件名
                  </div>
                </template>
              </div>

              <!-- 底部固定：自定义扩展名 & 保留完整文件名（展开即可见，无需滚动） -->
              <div class="format-sticky-footer">
                <button
                  type="button"
                  class="format-option"
                  :class="{
                    selected: formatId === 'custom',
                    highlighted: flatFormatOptions[formatHighlightIdx]?.id === 'custom',
                  }"
                  @mouseenter="formatHighlightIdx = flatFormatOptions.findIndex((o) => o.id === 'custom')"
                  @click="chooseFormat('custom')"
                >
                  <span class="opt-check">
                    <Icon v-if="formatId === 'custom'" name="check" :size="12" />
                  </span>
                  <span class="opt-label">自定义扩展名</span>
                  <span class="opt-ext">自定义</span>
                </button>
                <button
                  type="button"
                  class="format-option"
                  :class="{
                    selected: formatId === 'exact',
                    highlighted: flatFormatOptions[formatHighlightIdx]?.id === 'exact',
                  }"
                  @mouseenter="formatHighlightIdx = flatFormatOptions.findIndex((o) => o.id === 'exact')"
                  @click="chooseFormat('exact')"
                >
                  <span class="opt-check">
                    <Icon v-if="formatId === 'exact'" name="check" :size="12" />
                  </span>
                  <span class="opt-label">保留完整文件名（不补后缀）</span>
                  <span class="opt-ext">原样</span>
                </button>
              </div>
              </div>
            </Transition>
          </div>
        </div>

        <!-- 4. 折叠更多选项（编码与换行符） -->
        <div class="more-section">
          <button type="button" class="more-toggle" @click="moreExpanded = !moreExpanded">
            <Icon :name="moreExpanded ? 'chevron-down' : 'chevron-right'" :size="12" />
            <span>更多选项</span>
            <span class="more-summary">{{ encodingSummaryLabel }}</span>
          </button>

          <div v-if="moreExpanded" class="more-panel">
            <div class="more-field">
              <label for="save-sheet-enc">编码</label>
              <select id="save-sheet-enc" v-model="encoding" @change="clearErrorsAndConflict">
                <option v-for="opt in ENCODING_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>
            <div class="more-field">
              <label for="save-sheet-eol">换行符</label>
              <select id="save-sheet-eol" v-model="lineEnding" @change="clearErrorsAndConflict">
                <option value="lf">LF (macOS / Linux)</option>
                <option value="crlf">CRLF (Windows)</option>
              </select>
            </div>
          </div>

          <div v-if="fieldErrors.encoding" class="encoding-error-box">
            <p class="field-error">{{ fieldErrors.encoding }}</p>
            <button type="button" class="btn-quiet" @click="switchEncodingToUtf8AndRetry">
              改用 UTF-8 并保存
            </button>
          </div>
        </div>

        <!-- 5. 最终保存目标路径实时预览 -->
        <div class="preview-line" :title="resolvedFullPath">
          <span class="preview-prefix">将保存到</span>
          <code class="preview-target">{{ displayPreviewPath }}</code>
        </div>

        <p v-if="fieldErrors.general" class="field-error">{{ fieldErrors.general }}</p>

        <!-- 其他标签已打开且有未保存改动提醒 -->
        <div v-if="openTabConflict" class="conflict-panel">
          <p class="conflict-title">
            目标文件「{{ openTabConflict.title }}」已在另一标签打开且有未保存改动。
          </p>
          <p class="conflict-desc">为避免覆盖另一标签中的编辑内容，请切换至该标签处理，或更改本次保存名称。</p>
          <div class="conflict-actions">
            <button type="button" class="btn-quiet" @click="openTabConflict = null; focusNameStem()">
              修改文件名
            </button>
            <button type="button" class="btn-primary" @click="switchToConflictingTab">
              切换到该标签
            </button>
          </div>
        </div>

        <!-- 受控重名冲突确认区（默认焦点绝不落在替换上） -->
        <div v-if="conflictState" class="conflict-panel">
          <p class="conflict-title">
            {{
              conflictState.changedDuringConfirm
                ? '等待确认期间目标文件已被其他程序修改或移除'
                : `目标位置已存在同名文件「${basenameOf(conflictState.targetPath)}」`
            }}
          </p>
          <p class="conflict-desc">
            目标路径：{{ conflictState.targetPath }}。选择「保留两份」将自动保存为
            <strong>{{ conflictState.suggestedCopyName }}</strong>，原文件保持完整不变。
          </p>
          <div class="conflict-actions">
            <button
              type="button"
              class="btn-quiet"
              @click="conflictState = null; focusNameStem()"
            >
              取消
            </button>
            <button
              v-if="conflictState.existingIdentity"
              type="button"
              class="btn-danger"
              :disabled="submitting"
              @click="submitSave('replace_verified')"
            >
              替换原文件…
            </button>
            <button
              ref="keepBothBtnRef"
              type="button"
              class="btn-primary"
              :disabled="submitting"
              @click="submitSave('keep_both')"
            >
              保留两份
            </button>
          </div>
        </div>
      </div>

      <footer class="sheet-footer">
        <button type="button" class="btn-quiet" :disabled="submitting" @click="cancelSheet">
          取消
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="submitting || Boolean(conflictState)"
          @click="submitSave('fail_if_exists')"
        >
          {{ submitting ? '正在保存…' : sheet.mode === 'save_copy' ? '保存副本' : '保存' }}
        </button>
      </footer>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.sheet-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.22);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: min(84px, 10vh);
  z-index: 420;
}

.sheet-card {
  width: clamp(320px, 512px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-shell, 14px);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-dialog);
  padding: 16px 20px 14px;
  transform-origin: top center;
}

.sheet-header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 14px;
}

.sheet-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.sheet-badge {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--bg-badge);
  color: var(--text-secondary);
}

.upgrade-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--text-primary);
  font-size: 12px;
}

.notice-dismiss {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--accent);
  flex-shrink: 0;
}

.sheet-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: visible;
}

.form-row {
  display: grid;
  grid-template-columns: 64px 1fr;
  align-items: start;
  gap: 10px;
}

.form-label {
  font-size: 12.5px;
  color: var(--text-secondary);
  text-align: right;
  line-height: 30px;
  white-space: nowrap;
}

.form-field {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.text-input {
  width: 100%;
  height: 30px;
  font-size: 13px;
}

.location-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.location-select-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.location-select {
  width: 100%;
  height: 30px;
  padding-right: 26px;
  font-size: 12.5px;
  appearance: none;
  -webkit-appearance: none;
}

.select-chev {
  position: absolute;
  right: 9px;
  color: var(--text-muted);
  pointer-events: none;
}

.choose-dir-btn {
  height: 30px;
  padding: 0 11px;
  flex-shrink: 0;
}

.dir-error-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.inline-fix-btn {
  font-size: 11.5px;
  color: var(--accent);
  flex-shrink: 0;
}

.inline-fix-btn:hover {
  text-decoration: underline;
}

.format-field {
  position: relative;
}

.format-trigger {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-control);
  background: var(--bg-control);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-primary);
  text-align: left;
}

.format-trigger:focus,
.format-trigger.open {
  border-color: var(--accent);
  box-shadow: 0 0 0 2.5px var(--accent-soft);
  outline: none;
}

.format-trigger-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chev {
  color: var(--text-muted);
  flex-shrink: 0;
}

.suggestion-hint {
  font-size: 11.5px;
  color: var(--text-muted);
}

.custom-ext-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
}

.custom-ext-prefix {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--text-secondary);
}

.custom-ext-input {
  flex: 1;
  height: 28px;
  font-family: var(--font-mono);
  font-size: 12px;
}

.format-dropdown {
  position: absolute;
  top: 34px;
  left: 0;
  right: 0;
  border-radius: var(--radius-panel, 12px);
  transform-origin: top center;
  z-index: 460;
  overflow: hidden;
}

.format-dropdown.upward {
  top: auto;
  bottom: 34px;
  transform-origin: bottom center;
}

.format-search-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--border-hairline);
}

.search-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.format-search-input {
  flex: 1;
  height: 24px;
  border: none;
  background: transparent;
  padding: 0;
  font-size: 12.5px;
}

.format-search-input:focus {
  box-shadow: none;
}

.format-list {
  max-height: 214px;
  overflow-y: auto;
  padding: 5px;
}

.format-sticky-footer {
  padding: 5px;
  border-top: 1px solid var(--border-hairline);
  background: transparent;
}

.format-group-title {
  padding: 5px 8px 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
}

.format-option {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--text-primary);
  text-align: left;
  transition: background-color 110ms ease, color 110ms ease;
}

.format-option.highlighted {
  background: var(--accent);
  color: var(--text-on-accent);
}

.format-option.highlighted .opt-ext,
.format-option.highlighted .opt-note,
.format-option.highlighted .opt-check {
  color: rgba(255, 255, 255, 0.88);
}

.opt-check {
  width: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
  flex-shrink: 0;
}

.opt-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.opt-note {
  margin-left: 5px;
  font-size: 10.5px;
  color: var(--text-muted);
}

.opt-ext {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.format-empty {
  padding: 10px 8px;
  font-size: 12px;
  color: var(--text-muted);
}

.more-section {
  margin-top: 2px;
  padding-left: 74px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.more-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--text-secondary);
  align-self: flex-start;
  padding: 2px 4px;
  border-radius: 5px;
}

.more-toggle:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.more-summary {
  margin-left: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.more-panel {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-hover);
  border: 1px solid var(--border-hairline);
}

.more-field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

.more-field select {
  height: 26px;
  font-size: 12px;
}

.encoding-error-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.preview-line {
  margin-top: 2px;
  padding: 7px 10px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-hover);
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 11.5px;
  color: var(--text-secondary);
  overflow: hidden;
}

.preview-prefix {
  flex-shrink: 0;
  color: var(--text-muted);
}

.preview-target {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: text;
}

.field-error {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--danger);
}

.conflict-panel {
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--warning-soft);
  border: 1px solid var(--border-hairline);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.conflict-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.conflict-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  word-break: break-all;
}

.conflict-actions {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 2px;
}

.sheet-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--border-hairline);
}

@media (max-height: 460px) {
  .sheet-backdrop {
    padding-top: 14px;
  }
  .sheet-card {
    padding: 12px 16px 10px;
  }
  .sheet-header {
    margin-bottom: 10px;
  }
  .sheet-footer {
    margin-top: 10px;
    padding-top: 8px;
  }
}

@media (max-width: 520px) {
  .form-row {
    grid-template-columns: 1fr;
    gap: 4px;
  }
  .form-label {
    text-align: left;
    line-height: 1.4;
  }
  .more-section {
    padding-left: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .format-option {
    transition: none;
  }
}
</style>
