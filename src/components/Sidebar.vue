<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import TreeItem from './TreeItem.vue'
import SpringCollapse from './SpringCollapse.vue'
import SpringSegmentedControl from './SpringSegmentedControl.vue'
import { useWorkspaceStore } from '../stores/workspace'
import { useDocumentsStore, basenameOf, dirnameOf } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useUiStore, type SidebarTab } from '../stores/ui'
import { ipc, parseIpcError } from '../ipc/bridge'
import { revealLineInFocusedEditor } from '../editor/monaco-adapter'
import { getShortTypeBadge } from '../editor/formats'
import type { DraftSummary, TreeEntry } from '../types/models'

const workspace = useWorkspaceStore()
const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()

const searchInputRef = ref<HTMLInputElement | null>(null)
const showReplaceBox = ref(false)
const showHistoryDrawer = ref(false)
const selectedReplaceFiles = ref<Record<string, boolean>>({})
const draftFilter = ref('')
const draftMoreMenu = ref<{ x: number; y: number; draft: DraftSummary } | null>(null)

// 侧栏可拖拽调宽（224–360px，确保四段弹簧胶囊始终优雅舒展）
const MIN_SIDEBAR_W = 224
const MAX_SIDEBAR_W = 360
const sidebarWidth = ref(
  Math.min(MAX_SIDEBAR_W, Math.max(MIN_SIDEBAR_W, settingsStore.settings.sidebarWidth || 240)),
)
const resizing = ref(false)

watch(
  () => settingsStore.settings.sidebarWidth,
  (w) => {
    if (w && !resizing.value) {
      sidebarWidth.value = Math.min(MAX_SIDEBAR_W, Math.max(MIN_SIDEBAR_W, w))
    }
  },
)

const sidebarTabOptions = computed(() => [
  { value: 'files', label: '项目', title: '项目文件树' },
  {
    value: 'drafts',
    label: '草稿',
    count: docsStore.savedDraftSummaries.length > 0 ? docsStore.savedDraftSummaries.length : undefined,
    title: '未保存草稿',
  },
  { value: 'search', label: '搜索', title: '工作区查找与替换' },
  { value: 'recent', label: '最近', title: '最近打开' },
])

function onSelectSidebarTab(next: string): void {
  if (next === 'files' || next === 'drafts' || next === 'search' || next === 'recent') {
    uiStore.sidebarTab = next as SidebarTab
  }
}

const recentEmptyFolders = computed(() => settingsStore.settings.recentFolders.slice(0, 5))

const filteredDrafts = computed(() => {
  const q = draftFilter.value.trim().toLowerCase()
  if (!q) return docsStore.savedDraftSummaries
  return docsStore.savedDraftSummaries.filter(
    (d) =>
      (d.title || '').toLowerCase().includes(q) ||
      (d.preview || '').toLowerCase().includes(q),
  )
})

function startResize(ev: MouseEvent): void {
  ev.preventDefault()
  resizing.value = true
  const startX = ev.clientX
  const startW = sidebarWidth.value

  const onMove = (moveEv: MouseEvent) => {
    const next = Math.min(MAX_SIDEBAR_W, Math.max(MIN_SIDEBAR_W, startW + (moveEv.clientX - startX)))
    sidebarWidth.value = next
  }
  const onUp = () => {
    resizing.value = false
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    void settingsStore.updateSettings((d) => {
      d.sidebarWidth = sidebarWidth.value
    })
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

onBeforeUnmount(() => {
  resizing.value = false
})

function openDraftMoreMenu(ev: MouseEvent, draft: DraftSummary): void {
  ev.stopPropagation()
  treeContext.value = null
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  draftMoreMenu.value = {
    x: Math.min(rect.right - 136, window.innerWidth - 154),
    y: Math.min(rect.bottom + 6, window.innerHeight - 96),
    draft,
  }
}

async function confirmDiscardDraft(draft: DraftSummary): Promise<void> {
  draftMoreMenu.value = null
  const ok = window.confirm(`确定要删除草稿“${draft.title}”吗？删除后将无法恢复。`)
  if (!ok) return
  await docsStore.discardSavedDraft(draft.docId)
  docsStore.showToast(`已删除草稿「${draft.title}」`)
}

function formatRelativeTime(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterdayStart = todayStart - 86_400_000
  if (ms >= todayStart) return `今天 ${hm}`
  if (ms >= yesterdayStart) return `昨天 ${hm}`
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}

const treeContext = ref<{ x: number; y: number; entry: TreeEntry; isRoot?: boolean } | null>(null)
const inlineAction = ref<{
  mode: 'new_file' | 'new_folder' | 'rename'
  targetDir: string
  oldPath?: string
  value: string
  error: string | null
} | null>(null)
const inlineInputRef = ref<HTMLInputElement | null>(null)

watch(
  () => uiStore.sidebarTab,
  (tab) => {
    if (tab === 'search') {
      void workspace.loadReplaceHistory()
      void nextTick(() => searchInputRef.value?.focus())
    } else if (tab === 'drafts') {
      void docsStore.refreshDraftSummaries()
    }
  },
)

watch(
  () => workspace.replacePreview,
  (preview) => {
    const map: Record<string, boolean> = {}
    if (preview) {
      for (const f of preview.files) map[f.path] = true
    }
    selectedReplaceFiles.value = map
  },
)

let searchDebounce: ReturnType<typeof setTimeout> | null = null
function onSearchQueryInput(): void {
  if (searchDebounce) clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    void workspace.runProjectSearch()
  }, 220)
}

async function openFolderDialog(): Promise<void> {
  const folder = await ipc.pickFolder('选择项目文件夹')
  if (folder) {
    await workspace.openFolder(folder)
    uiStore.sidebarTab = 'files'
  }
}

async function openRecentFolder(folder: string): Promise<void> {
  await workspace.openFolder(folder)
  uiStore.sidebarTab = 'files'
}

async function addFolderToWorkspace(): Promise<void> {
  const folder = await ipc.pickFolder('向工作区添加文件夹')
  if (folder) {
    await workspace.addFolder(folder)
    uiStore.sidebarTab = 'files'
  }
}

function onTreeContext(payload: { event: MouseEvent; entry: TreeEntry }): void {
  draftMoreMenu.value = null
  treeContext.value = {
    x: Math.min(payload.event.clientX, window.innerWidth - 196),
    y: Math.min(payload.event.clientY, window.innerHeight - 230),
    entry: payload.entry,
    isRoot: false,
  }
}

function openRootContext(ev: MouseEvent, root: string): void {
  draftMoreMenu.value = null
  treeContext.value = {
    x: Math.min(ev.clientX, window.innerWidth - 196),
    y: Math.min(ev.clientY, window.innerHeight - 230),
    entry: {
      name: basenameOf(root),
      path: root,
      isDir: true,
      extension: null,
    },
    isRoot: true,
  }
}

function startInlineAction(mode: 'new_file' | 'new_folder' | 'rename', entry: TreeEntry): void {
  treeContext.value = null
  const targetDir = entry.isDir ? entry.path : dirnameOf(entry.path)
  inlineAction.value = {
    mode,
    targetDir,
    oldPath: mode === 'rename' ? entry.path : undefined,
    value: mode === 'rename' ? entry.name : '',
    error: null,
  }
  void nextTick(() => inlineInputRef.value?.focus())
}

async function submitInlineAction(): Promise<void> {
  const act = inlineAction.value
  if (!act) return
  const raw = act.value.trim()
  if (!raw) {
    act.error = '名称不能为空'
    return
  }

  try {
    if (act.mode === 'new_file') {
      const outcome = await ipc.createTreeFile(act.targetDir, raw)
      await workspace.loadDirectory(act.targetDir)
      workspace.expandedDirs[act.targetDir] = true
      await docsStore.openFileFromPath(outcome.path)
      void workspace.refreshGitInfo()
    } else if (act.mode === 'new_folder') {
      await ipc.createTreeFolder(act.targetDir, raw)
      await workspace.loadDirectory(act.targetDir)
      workspace.expandedDirs[act.targetDir] = true
    } else if (act.mode === 'rename' && act.oldPath) {
      const renamedPath = await ipc.renameTreeEntry(act.oldPath, raw)
      await workspace.loadDirectory(dirnameOf(act.oldPath))
      const openDoc = docsStore.docs.find((d) => d.boundPath === act.oldPath)
      if (openDoc) {
        openDoc.boundPath = renamedPath
        openDoc.title = basenameOf(renamedPath)
      }
      void workspace.refreshGitInfo()
    }
    inlineAction.value = null
  } catch (err) {
    act.error = parseIpcError(err).message
  }
}

async function deleteEntry(entry: TreeEntry): Promise<void> {
  treeContext.value = null
  const ok = window.confirm(`确定要删除“${entry.name}”吗？此操作将直接从磁盘移除该项。`)
  if (!ok) return
  try {
    await ipc.deleteTreeEntry(entry.path)
    await workspace.loadDirectory(dirnameOf(entry.path))
    void workspace.refreshGitInfo()
    docsStore.showToast(`已删除 ${entry.name}`)
  } catch (err) {
    docsStore.showToast(`删除失败：${parseIpcError(err).message}`, true)
  }
}

async function revealEntry(entry: TreeEntry): Promise<void> {
  treeContext.value = null
  try {
    await ipc.revealInFileManager(entry.path)
  } catch (err) {
    docsStore.showToast(parseIpcError(err).message, true)
  }
}

async function jumpToSearchMatch(path: string, lineNumber: number, column: number): Promise<void> {
  await docsStore.openFileFromPath(path, { lineNumber, column })
  void nextTick(() => revealLineInFocusedEditor(lineNumber, column))
}

async function executePreviewedReplace(): Promise<void> {
  if (!workspace.replacePreview) return
  const selected = Object.entries(selectedReplaceFiles.value)
    .filter(([, checked]) => checked)
    .map(([p]) => p)
  if (selected.length === 0) {
    docsStore.showToast('请至少勾选一个待替换文件', true)
    return
  }
  const report = await workspace.applyBatchReplace(selected)
  if (report) {
    await docsStore.reloadBoundPathsFromDisk(report.filesModified)
    docsStore.showToast(
      `已替换 ${report.filesModified.length} 个文件共 ${report.totalReplacements} 处（已生成可恢复记录）`,
    )
    showHistoryDrawer.value = true
  }
}

async function rollbackBatch(batchId: string): Promise<void> {
  const report = await workspace.rollbackReplaceBatch(batchId)
  if (report) {
    await docsStore.reloadBoundPathsFromDisk(report.restoredFiles)
    docsStore.showToast(`已回滚恢复 ${report.restoredFiles.length} 个文件`)
  }
}

function formatTime(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
</script>

<template>
  <aside
    class="sidebar glass-sidebar"
    :style="{ width: sidebarWidth + 'px' }"
    @click="treeContext = null; draftMoreMenu = null"
  >
    <!-- 顶部弹簧分段胶囊导航：直切 项目 / 草稿 / 搜索 / 最近 -->
    <div class="sidebar-header">
      <SpringSegmentedControl
        :model-value="uiStore.sidebarTab"
        :options="sidebarTabOptions"
        size="sm"
        block
        @update:model-value="onSelectSidebarTab"
      />
    </div>

    <!-- 内联新建/重命名输入框 -->
    <div v-if="inlineAction" class="inline-form">
      <div class="inline-form-title">
        {{
          inlineAction.mode === 'new_file'
            ? '在此新建文件（支持 .env / Makefile）'
            : inlineAction.mode === 'new_folder'
              ? '新建文件夹'
              : '重命名'
        }}
      </div>
      <input
        ref="inlineInputRef"
        v-model="inlineAction.value"
        type="text"
        placeholder="输入名称后回车"
        @keydown.enter.prevent="submitInlineAction"
        @keydown.escape.prevent="inlineAction = null"
      />
      <div v-if="inlineAction.error" class="inline-error">{{ inlineAction.error }}</div>
      <div class="inline-actions">
        <button class="btn-quiet" @click="inlineAction = null">取消</button>
        <button class="btn-primary" @click="submitInlineAction">确定</button>
      </div>
    </div>

    <!-- 1. 多根目录项目树 -->
    <div v-if="uiStore.sidebarTab === 'files'" class="sidebar-body">
      <template v-if="workspace.roots.length > 0">
        <div class="files-subbar">
          <span class="subbar-label">工作区</span>
          <button
            class="mini-tool"
            title="切换打开项目文件夹…"
            aria-label="切换打开项目文件夹"
            @click.stop="openFolderDialog"
          >
            <Icon name="folder-plus" :size="14" />
          </button>
        </div>

        <div v-for="root in workspace.roots" :key="root" class="workspace-root-block">
          <div class="tree-root-header" @contextmenu.prevent="openRootContext($event, root)">
            <button class="tree-root-btn" :title="root" @click="workspace.toggleDirectory(root)">
              <span class="root-chevron" :class="{ expanded: workspace.expandedDirs[root] }">
                <Icon name="chevron-right" :size="11" />
              </span>
              <Icon name="folder-open" :size="14" class="root-folder-icon" />
              <span class="root-title">{{ basenameOf(root) }}</span>
            </button>
            <div class="tree-root-tools">
              <button
                class="mini-tool"
                title="在此根目录新建文件"
                @click="
                  startInlineAction('new_file', {
                    name: basenameOf(root),
                    path: root,
                    isDir: true,
                    extension: null,
                  })
                "
              >
                <Icon name="plus" :size="13" />
              </button>
            </div>
          </div>

          <SpringCollapse>
            <div v-if="workspace.expandedDirs[root]" class="tree-list">
              <TreeItem
                v-for="entry in workspace.childrenByDir[root] ?? []"
                :key="entry.path"
                :entry="entry"
                :depth="1"
                @context="onTreeContext"
              />
            </div>
          </SpringCollapse>
        </div>

        <div class="workspace-footer-actions">
          <button class="btn-quiet full-btn" @click="addFolderToWorkspace">
            + 添加文件夹到工作区
          </button>
        </div>
      </template>

      <div v-else class="sidebar-empty-wrap">
        <div class="sidebar-empty">
          <div class="empty-icon-badge">
            <Icon name="folder" :size="18" class="root-folder-icon" />
          </div>
          <p class="empty-hint">未打开项目文件夹</p>
          <button class="btn-primary empty-open-btn" @click="openFolderDialog">打开文件夹…</button>
        </div>

        <div v-if="recentEmptyFolders.length > 0" class="empty-recent-section">
          <div class="list-heading">最近文件夹</div>
          <button
            v-for="folder in recentEmptyFolders"
            :key="folder"
            class="recent-folder-card"
            :title="folder"
            @click="openRecentFolder(folder)"
          >
            <Icon name="folder" :size="14" class="root-folder-icon" />
            <div class="recent-folder-meta">
              <span class="recent-folder-name">{{ basenameOf(folder) }}</span>
              <span class="recent-folder-path">{{ dirnameOf(folder) }}</span>
            </div>
          </button>
        </div>
      </div>
    </div>

    <!-- 2. 项目内查找与批量替换（先预览、带可恢复回滚记录） -->
    <div v-else-if="uiStore.sidebarTab === 'search'" class="sidebar-body search-panel">
      <template v-if="workspace.roots.length > 0">
        <div class="search-controls">
          <input
            ref="searchInputRef"
            v-model="workspace.searchQuery"
            type="search"
            placeholder="在工作区查找…"
            @input="onSearchQueryInput"
            @keydown.enter.prevent="workspace.runProjectSearch()"
          />

          <div class="search-flags">
            <button
              class="flag-btn"
              :class="{ active: workspace.searchCaseSensitive }"
              title="区分大小写"
              @click="workspace.searchCaseSensitive = !workspace.searchCaseSensitive; workspace.runProjectSearch()"
            >
              Aa
            </button>
            <button
              class="flag-btn"
              :class="{ active: workspace.searchUseRegex }"
              title="正则表达式"
              @click="workspace.searchUseRegex = !workspace.searchUseRegex; workspace.runProjectSearch()"
            >
              .*
            </button>
            <button
              class="flag-btn"
              :class="{ active: showReplaceBox }"
              title="展开批量替换"
              @click="showReplaceBox = !showReplaceBox"
            >
              替换
            </button>
            <button
              class="flag-btn"
              :class="{ active: showHistoryDrawer }"
              title="查看可恢复替换记录"
              @click="showHistoryDrawer = !showHistoryDrawer; workspace.loadReplaceHistory()"
            >
              回滚
            </button>
          </div>

          <div class="filter-inputs">
            <input
              v-model="workspace.searchInclude"
              type="text"
              placeholder="包含（如 *.ts, src/**）"
              @keydown.enter.prevent="workspace.runProjectSearch()"
            />
            <input
              v-model="workspace.searchExclude"
              type="text"
              placeholder="排除（如 *.test.ts）"
              @keydown.enter.prevent="workspace.runProjectSearch()"
            />
          </div>

          <div v-if="showReplaceBox" class="replace-controls">
            <input
              v-model="workspace.replaceWith"
              type="text"
              placeholder="替换为…"
              @keydown.enter.prevent="workspace.runReplacePreview()"
            />
            <div class="replace-btn-row">
              <button
                class="btn-quiet"
                :disabled="workspace.searching || !workspace.searchQuery.trim()"
                @click="workspace.runReplacePreview()"
              >
                预览替换
              </button>
              <button
                v-if="workspace.replacePreview && workspace.replacePreview.files.length > 0"
                class="btn-primary tabular-nums"
                :disabled="workspace.searching"
                @click="executePreviewedReplace"
              >
                执行替换 ({{ workspace.replacePreview.totalReplacements }})
              </button>
            </div>
          </div>

          <div class="search-meta-line">
            <span v-if="workspace.searching" class="search-meta">处理中…</span>
            <span v-else-if="workspace.replacePreview" class="search-meta tabular-nums">
              预览：{{ workspace.replacePreview.files.length }} 文件共
              {{ workspace.replacePreview.totalReplacements }} 处
            </span>
            <span v-else-if="workspace.searchResult" class="search-meta tabular-nums">
              {{ workspace.searchResult.totalMatches }} 处匹配{{
                workspace.searchResult.truncated ? '+' : ''
              }}
            </span>
          </div>
        </div>

        <div v-if="workspace.searchError" class="inline-error pad-x">{{ workspace.searchError }}</div>

        <!-- 可恢复批量替换历史记录 -->
        <div v-if="showHistoryDrawer" class="history-drawer">
          <div class="history-title">批量替换恢复记录</div>
          <div v-if="workspace.replaceHistory.length === 0" class="empty-hint">暂无批量替换记录</div>
          <div
            v-for="item in workspace.replaceHistory"
            :key="item.batchId"
            class="history-card"
          >
            <div class="history-desc">
              <code>{{ item.query }}</code> → <code>{{ item.replaceWith || '（空）' }}</code>
            </div>
            <div class="history-meta tabular-nums">
              {{ formatTime(item.createdAtMs) }} · {{ item.fileCount }} 文件 · {{ item.totalReplacements }} 处
            </div>
            <button
              v-if="!item.restored"
              class="btn-quiet history-restore-btn"
              @click="rollbackBatch(item.batchId)"
            >
              一键回滚恢复
            </button>
            <span v-else class="restored-tag">已回滚</span>
          </div>
        </div>

        <!-- 批量替换只读预览 -->
        <div v-if="workspace.replacePreview" class="search-results">
          <div
            v-for="file in workspace.replacePreview.files"
            :key="file.path"
            class="replace-file-card"
          >
            <label class="replace-file-header">
              <input v-model="selectedReplaceFiles[file.path]" type="checkbox" />
              <span class="replace-rel" :title="file.relativePath">{{ file.relativePath }}</span>
              <span class="replace-cnt tabular-nums">{{ file.replacementCount }}</span>
            </label>
            <div v-for="ln in file.lines.slice(0, 6)" :key="ln.lineNumber" class="replace-diff-line">
              <div class="diff-before">- {{ ln.lineNumber }}: {{ ln.beforeLine }}</div>
              <div class="diff-after">+ {{ ln.lineNumber }}: {{ ln.afterLine }}</div>
            </div>
          </div>
        </div>

        <!-- 普通搜索结果 -->
        <div v-else-if="workspace.searchResult" class="search-results">
          <div
            v-for="group in workspace.searchResult.groups"
            :key="group.path"
            class="search-group"
          >
            <div class="search-group-title" :title="group.relativePath">
              {{ group.relativePath }}
            </div>
            <button
              v-for="m in group.matches"
              :key="group.path + ':' + m.lineNumber + ':' + m.column"
              class="search-match-row"
              @click="jumpToSearchMatch(group.path, m.lineNumber, m.column)"
            >
              <span class="match-ln tabular-nums">{{ m.lineNumber }}</span>
              <span class="match-text">{{ m.lineText }}</span>
            </button>
          </div>
        </div>
      </template>
      <div v-else class="sidebar-empty">
        <p class="empty-hint">打开文件夹后可跨文件检索与批量替换</p>
        <button class="btn-quiet" @click="openFolderDialog">打开文件夹…</button>
      </div>
    </div>

    <!-- 3. 最近文件与文件夹 -->
    <div v-else-if="uiStore.sidebarTab === 'recent'" class="sidebar-body list-panel">
      <div v-if="settingsStore.settings.recentFolders.length" class="list-section">
        <div class="list-heading">最近文件夹</div>
        <button
          v-for="folder in settingsStore.settings.recentFolders"
          :key="folder"
          class="list-row"
          :title="folder"
          @click="openRecentFolder(folder)"
        >
          <Icon name="folder" :size="13" class="root-folder-icon" />
          <span class="list-row-text">{{ basenameOf(folder) }}</span>
        </button>
      </div>

      <div class="list-section">
        <div class="list-heading">最近文件</div>
        <template v-if="settingsStore.settings.recentFiles.length">
          <button
            v-for="file in settingsStore.settings.recentFiles"
            :key="file"
            class="list-row"
            :title="file"
            @click="docsStore.openFileFromPath(file)"
          >
            <Icon name="file" :size="13" class="muted-icon" />
            <span class="list-row-text">{{ basenameOf(file) }}</span>
          </button>
        </template>
        <p v-else class="empty-hint pad-x">暂无最近文件</p>
      </div>
    </div>

    <!-- 4. 未保存草稿（顶部实时筛选 + 一键新建空白笔记；时间与字数等宽数字防抖动） -->
    <div v-else class="sidebar-body list-panel">
      <div class="drafts-toolbar">
        <div class="draft-search-box">
          <Icon name="search" :size="13" class="draft-search-icon" />
          <input
            v-model="draftFilter"
            type="search"
            class="draft-filter-input"
            placeholder="筛选草稿…"
            aria-label="筛选草稿"
          />
        </div>
        <button
          class="icon-btn draft-new-btn"
          title="新建空白笔记"
          aria-label="新建空白笔记"
          @click.stop="docsStore.createBlankDocument({ activate: true })"
        >
          <Icon name="plus" :size="14" />
        </button>
      </div>

      <template v-if="filteredDrafts.length">
        <div
          v-for="draft in filteredDrafts"
          :key="draft.docId"
          class="draft-row"
          :class="{ active: docsStore.activeDocId === draft.docId }"
          :title="draft.preview ? `${draft.title}\n${draft.preview}` : draft.title"
        >
          <button class="draft-open" @click="docsStore.restoreDraftById(draft.docId)">
            <div class="draft-title">{{ draft.title || '未命名' }}</div>
            <div class="draft-meta-line">
              <span class="draft-time tabular-nums">{{ formatRelativeTime(draft.updatedAtMs) }}</span>
              <span class="draft-meta-right">
                <span class="draft-chars tabular-nums">{{ draft.charCount }} 字</span>
                <span class="draft-type">{{ getShortTypeBadge(draft.title, draft.languageId) }}</span>
              </span>
            </div>
          </button>
          <button
            class="draft-more"
            title="草稿更多操作"
            aria-label="草稿更多操作"
            @click="openDraftMoreMenu($event, draft)"
          >
            <Icon name="ellipsis" :size="14" />
          </button>
        </div>
      </template>

      <div v-else-if="docsStore.savedDraftSummaries.length > 0" class="sidebar-empty">
        <p class="empty-hint">未找到匹配的草稿</p>
        <button class="btn-quiet" @click="draftFilter = ''">清空筛选</button>
      </div>

      <div v-else class="sidebar-empty">
        <p class="empty-hint">暂无保留中的草稿</p>
        <button class="btn-quiet" @click="docsStore.createBlankDocument({ activate: true })">
          新建空白笔记
        </button>
      </div>
    </div>

    <!-- 草稿更多菜单 -->
    <Transition name="glass-pop">
      <div
        v-if="draftMoreMenu"
        class="glass-popover tree-context-menu draft-context-menu"
        :style="{ left: draftMoreMenu.x + 'px', top: draftMoreMenu.y + 'px' }"
        @click.stop
      >
        <button
          class="menu-row"
          @click="docsStore.restoreDraftById(draftMoreMenu.draft.docId); draftMoreMenu = null"
        >
          打开草稿
        </button>
        <div class="menu-divider" />
        <button class="menu-row danger" @click="confirmDiscardDraft(draftMoreMenu.draft)">
          删除草稿…
        </button>
      </div>
    </Transition>

    <!-- 右侧拖拽调宽热区 -->
    <div
      class="sidebar-resizer"
      :class="{ dragging: resizing }"
      title="拖动调整侧栏宽度"
      @mousedown="startResize"
    />

    <!-- 树节点右键菜单 -->
    <Transition name="glass-pop">
      <div
        v-if="treeContext"
        class="glass-popover tree-context-menu"
        :style="{ left: treeContext.x + 'px', top: treeContext.y + 'px' }"
        @click.stop
      >
        <button class="menu-row" @click="startInlineAction('new_file', treeContext.entry)">
          在此新建文件…
        </button>
        <button class="menu-row" @click="startInlineAction('new_folder', treeContext.entry)">
          新建文件夹…
        </button>
        <div class="menu-divider" />
        <button
          v-if="!treeContext.isRoot"
          class="menu-row"
          @click="startInlineAction('rename', treeContext.entry)"
        >
          重命名…
        </button>
        <button class="menu-row" @click="revealEntry(treeContext.entry)">
          在 {{ settingsStore.env.fileManagerName }} 中显示
        </button>
        <template v-if="treeContext.isRoot">
          <div class="menu-divider" />
          <button
            class="menu-row danger"
            @click="workspace.removeFolder(treeContext.entry.path); treeContext = null"
          >
            从工作区移除此文件夹
          </button>
        </template>
        <template v-else>
          <div class="menu-divider" />
          <button class="menu-row danger" @click="deleteEntry(treeContext.entry)">删除…</button>
        </template>
      </div>
    </Transition>
  </aside>
</template>

<style scoped>
.sidebar {
  width: var(--sidebar-width);
  min-width: 224px;
  max-width: 360px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  margin: 8px 0 8px 8px;
  height: calc(100% - 16px);
  border-radius: var(--radius-shell, 14px);
  overflow: hidden;
  position: relative;
  z-index: 15;
}

.sidebar-header {
  display: flex;
  align-items: center;
  padding: 8px 8px 7px;
  border-bottom: 1px solid var(--border-hairline);
  flex-shrink: 0;
}

.sidebar-resizer {
  position: absolute;
  top: 10px;
  right: 0;
  bottom: 10px;
  width: 5px;
  border-radius: 999px;
  cursor: col-resize;
  z-index: 30;
  transition: background-color 140ms ease;
}

.sidebar-resizer:hover,
.sidebar-resizer.dragging {
  background: var(--accent-soft);
}

.sidebar-body {
  flex: 1;
  overflow-y: auto;
  padding: 6px 0;
}

.files-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 10px 6px 12px;
}

.subbar-label {
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.02em;
}

.workspace-root-block {
  margin-bottom: 8px;
}

.workspace-footer-actions {
  padding: 8px 10px 12px;
}

.full-btn {
  width: 100%;
  border-radius: var(--radius-item, 8px);
}

.tree-root-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 8px 4px 8px;
}

.tree-root-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: var(--font-size-body, 13px);
  font-weight: 600;
  color: var(--text-primary);
}

.root-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  transition: transform 200ms var(--ease-apple-out);
}

.root-chevron.expanded {
  transform: rotate(90deg);
}

.root-folder-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.muted-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.root-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-tool {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-secondary);
  transition: background-color 120ms ease, color 120ms ease;
}

.mini-tool:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.sidebar-empty-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sidebar-empty {
  padding: 26px 16px 18px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-icon-badge {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-soft);
}

.empty-open-btn {
  border-radius: var(--radius-item, 8px);
}

.empty-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
}

.empty-recent-section {
  padding: 6px 8px 12px;
  border-top: 1px solid var(--border-hairline);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.recent-folder-card {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--radius-item, 8px);
  text-align: left;
  transition: background-color 120ms ease, transform 120ms var(--ease-apple-out);
}

.recent-folder-card:hover {
  background: var(--bg-hover);
}

.recent-folder-card:active {
  transform: scale(0.98);
}

.recent-folder-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.recent-folder-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-folder-path {
  font-size: 10.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inline-form {
  margin: 8px;
  padding: 9px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-card);
  border: 1px solid var(--border-control);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.inline-form-title {
  font-size: 11.5px;
  color: var(--text-secondary);
}

.inline-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.inline-error {
  font-size: 11.5px;
  color: var(--danger);
}

.pad-x {
  padding: 0 12px;
}

.search-controls {
  padding: 4px 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.search-flags {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.flag-btn {
  padding: 2px 7px;
  border-radius: var(--radius-sm, 6px);
  font-size: var(--font-size-caption, 11px);
  border: 1px solid var(--border-control);
  color: var(--text-secondary);
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}

.flag-btn.active {
  background: var(--selection-bg, var(--accent-soft));
  border-color: var(--accent);
  color: var(--selection-fg, var(--accent));
  font-weight: 600;
}

.filter-inputs,
.replace-controls {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.replace-btn-row {
  display: flex;
  gap: 6px;
}

.search-meta-line {
  display: flex;
  justify-content: space-between;
}

.search-meta {
  font-size: 11px;
  color: var(--text-muted);
}

.history-drawer {
  margin: 0 8px 8px;
  padding: 8px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.history-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
}

.history-card {
  padding: 6px 8px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-hover);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.history-desc {
  font-size: 11.5px;
  word-break: break-all;
}

.history-meta {
  font-size: 10.5px;
  color: var(--text-muted);
}

.history-restore-btn {
  align-self: flex-start;
  height: 22px;
  font-size: 11px;
}

.restored-tag {
  font-size: 10.5px;
  color: var(--text-muted);
}

.replace-file-card {
  margin: 4px 8px 8px;
  padding: 6px 8px;
  border-radius: var(--radius-item, 8px);
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
}

.replace-file-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.replace-rel {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.replace-cnt {
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  color: var(--accent);
}

.replace-diff-line {
  margin-top: 4px;
  font-family: var(--font-mono);
  font-size: var(--font-size-caption, 11px);
  line-height: 1.45;
  overflow: hidden;
}

.diff-before {
  color: var(--danger);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.diff-after {
  color: var(--success);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.search-group {
  margin-bottom: 8px;
}

.search-group-title {
  padding: 3px 10px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-match-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: calc(100% - 12px);
  margin: 1px 6px;
  padding: 3px 8px;
  border-radius: var(--radius-item, 8px);
  text-align: left;
  font-size: 11.5px;
  font-family: var(--font-mono);
  color: var(--text-primary);
  transition: background-color 110ms ease;
}

.search-match-row:hover {
  background: var(--bg-hover);
}

.match-ln {
  color: var(--text-muted);
  min-width: 26px;
  text-align: right;
  flex-shrink: 0;
}

.match-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.list-section {
  margin-bottom: 12px;
}

.list-heading {
  padding: 4px 12px;
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  color: var(--text-muted);
}

.list-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: calc(100% - 12px);
  margin: 1px 6px;
  padding: 6px 9px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  color: var(--text-primary);
  text-align: left;
  transition: background-color 110ms ease;
}

.list-row:hover {
  background: var(--bg-hover);
}

.list-row-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drafts-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 8px;
}

.draft-search-box {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.draft-search-icon {
  position: absolute;
  left: 8px;
  color: var(--text-muted);
  pointer-events: none;
}

.draft-filter-input {
  width: 100%;
  height: 28px;
  padding: 0 8px 0 26px;
  border-radius: var(--radius-item, 8px);
  font-size: 12px;
}

.draft-new-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-item, 8px);
  border: 1px solid var(--border-control);
  background: var(--bg-control);
  flex-shrink: 0;
}

.draft-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 2px 6px;
  padding: 7px 9px 7px 11px;
  border-radius: var(--radius-item, 8px);
  transition: background-color 120ms ease, color 120ms ease;
}

.draft-row::before {
  content: '';
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: var(--selection-indicator-width, 3px);
  border-radius: var(--selection-indicator-radius, 2px);
  background: var(--selection-indicator, var(--accent));
  opacity: 0;
  transform: scaleY(0.4);
  transition: opacity 140ms var(--ease-apple-out), transform 180ms var(--ease-apple-out);
}

.draft-row:hover {
  background: var(--bg-hover);
}

.draft-row.active {
  background: var(--selection-bg, var(--bg-tree-selected));
}

.draft-row.active::before {
  opacity: 1;
  transform: scaleY(1);
}

.draft-open {
  flex: 1;
  min-width: 0;
  text-align: left;
}

.draft-title {
  font-size: var(--font-size-body, 13px);
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draft-row.active .draft-title {
  color: var(--selection-fg, var(--accent));
  font-weight: 600;
}

.draft-meta-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 3px;
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
}

.draft-time {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draft-meta-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.draft-chars {
  font-size: 10.5px;
  color: var(--text-muted);
}

.draft-type {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.draft-more {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-muted);
  background: transparent;
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms ease, background-color 120ms ease;
}

.draft-row:hover .draft-more,
.draft-more:focus-visible {
  opacity: 1;
  pointer-events: auto;
}

.draft-more:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.draft-context-menu {
  min-width: 136px;
}

.tree-context-menu {
  position: fixed;
  min-width: 188px;
  padding: 5px;
  border-radius: var(--radius-panel, 12px);
  transform-origin: top left;
  z-index: 200;
}

.menu-row {
  display: flex;
  width: 100%;
  padding: 6px 9px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  text-align: left;
  color: var(--text-primary);
  transition: background-color 110ms ease, color 110ms ease;
}

.menu-row:hover {
  background: var(--accent);
  color: var(--text-on-accent);
}

.menu-row.danger {
  color: var(--danger);
}

.menu-row.danger:hover {
  background: var(--danger);
  color: var(--text-on-accent);
}

.menu-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--border-hairline);
}

@media (prefers-reduced-motion: reduce) {
  .root-chevron,
  .draft-row::before {
    transition: none;
  }
}
</style>
