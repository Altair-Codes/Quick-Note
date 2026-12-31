<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import Icon from './Icon.vue'
import { useDocumentsStore } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { executeCommand } from '../commands/registry'
import { fileBadgeSpec } from '../editor/languages'
import { formatMiddleEllipsisFilename } from '../editor/formats'
import { ipc } from '../ipc/bridge'
import type { EditorDocument, LayoutMode } from '../types/models'

const emit = defineEmits<{
  (e: 'request-close-tab', docId: string): void
}>()

const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()

const isMac = computed(() => settingsStore.isMac)
const activeDoc = computed(() => docsStore.activeDoc)
const multiTab = computed(() => docsStore.hasMultipleTabs)
const hasMultiSelection = computed(() => docsStore.selectedTabIds.length > 1)

const renamingDocId = ref<string | null>(null)
const renameDraft = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)

const contextMenu = ref<{ x: number; y: number; docId: string } | null>(null)
const dragFromIndex = ref<number | null>(null)

function startRename(doc: EditorDocument): void {
  contextMenu.value = null
  renamingDocId.value = doc.docId
  renameDraft.value = doc.title
  void nextTick(() => {
    renameInputRef.value?.focus()
    const dot = renameDraft.value.lastIndexOf('.')
    if (dot > 0) {
      renameInputRef.value?.setSelectionRange(0, dot)
    } else {
      renameInputRef.value?.select()
    }
  })
}

async function commitRename(): Promise<void> {
  const id = renamingDocId.value
  const next = renameDraft.value.trim()
  renamingDocId.value = null
  if (!id || !next) return
  await docsStore.renameBoundDocument(id, next)
}

function cancelRename(): void {
  renamingDocId.value = null
}

function openTabMenu(ev: MouseEvent, docId: string): void {
  ev.preventDefault()
  ev.stopPropagation()
  uiStore.closePopovers()
  contextMenu.value = {
    x: Math.min(ev.clientX, window.innerWidth - 200),
    y: Math.min(ev.clientY, window.innerHeight - 280),
    docId,
  }
}

function openSingleTitleMenu(ev: MouseEvent): void {
  if (!activeDoc.value) return
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  uiStore.closePopovers()
  contextMenu.value = {
    x: Math.max(12, Math.min(rect.left, window.innerWidth - 210)),
    y: rect.bottom + 6,
    docId: activeDoc.value.docId,
  }
}

function closeContextMenu(): void {
  contextMenu.value = null
}

const contextDoc = computed(() =>
  contextMenu.value ? docsStore.docs.find((d) => d.docId === contextMenu.value!.docId) ?? null : null,
)

const singleDisplayTitle = computed(() => {
  if (!activeDoc.value) return '未命名'
  return formatMiddleEllipsisFilename(activeDoc.value.title, 38)
})

function tabDisplayLabel(title: string): string {
  return formatMiddleEllipsisFilename(title, 22)
}

function onTabClick(ev: MouseEvent, docId: string): void {
  docsStore.handleTabClick(docId, {
    metaOrCtrl: isMac.value ? ev.metaKey : ev.ctrlKey,
    shift: ev.shiftKey,
  })
}

function closeSelectedTabs(): void {
  const targets = [...docsStore.selectedTabIds]
  docsStore.clearTabSelection()
  for (const id of targets) {
    emit('request-close-tab', id)
  }
}

async function copyDocPath(doc: EditorDocument): Promise<void> {
  closeContextMenu()
  const text = doc.boundPath ?? doc.title
  try {
    await navigator.clipboard.writeText(text)
    docsStore.showToast('已复制路径')
  } catch {
    docsStore.showToast('复制失败', true)
  }
}

async function revealDoc(doc: EditorDocument): Promise<void> {
  closeContextMenu()
  if (!doc.boundPath) return
  try {
    await ipc.revealInFileManager(doc.boundPath)
  } catch {
    docsStore.showToast(`无法在${settingsStore.env.fileManagerName}中显示`, true)
  }
}

function openInSplit(doc: EditorDocument): void {
  closeContextMenu()
  docsStore.setLayoutMode('cols-2')
  docsStore.setPaneDocument(1, doc.docId)
}

function closeOthers(docId: string): void {
  closeContextMenu()
  for (const d of [...docsStore.docs]) {
    if (d.docId !== docId && !d.pinned) {
      emit('request-close-tab', d.docId)
    }
  }
}

function closeToRight(docId: string): void {
  closeContextMenu()
  const idx = docsStore.docs.findIndex((d) => d.docId === docId)
  if (idx < 0) return
  for (const d of docsStore.docs.slice(idx + 1)) {
    if (!d.pinned) {
      emit('request-close-tab', d.docId)
    }
  }
}

function onDragStart(idx: number): void {
  dragFromIndex.value = idx
}

function onDropTab(targetIdx: number): void {
  if (dragFromIndex.value !== null) {
    docsStore.reorderTabs(dragFromIndex.value, targetIdx)
  }
  dragFromIndex.value = null
}

function toggleLayoutMenu(): void {
  contextMenu.value = null
  const next = !uiStore.layoutMenuOpen
  uiStore.closePopovers()
  uiStore.layoutMenuOpen = next
}

function pickLayout(mode: LayoutMode): void {
  uiStore.layoutMenuOpen = false
  docsStore.setLayoutMode(mode)
}

function toggleMoreMenu(): void {
  contextMenu.value = null
  const next = !uiStore.moreMenuOpen
  uiStore.closePopovers()
  uiStore.moreMenuOpen = next
}

function runAndCloseMore(cmd: string): void {
  uiStore.moreMenuOpen = false
  void executeCommand(cmd)
}

async function winMinimize(): Promise<void> {
  await getCurrentWindow().minimize()
}
async function winToggleMaximize(): Promise<void> {
  await getCurrentWindow().toggleMaximize()
}
async function winClose(): Promise<void> {
  await getCurrentWindow().close()
}
</script>

<template>
  <header
    class="titlebar"
    :class="{ 'is-mac': isMac, 'is-win': !isMac }"
    data-tauri-drag-region
    @click="closeContextMenu"
  >
    <div class="titlebar-left" data-tauri-drag-region>
      <div v-if="isMac" class="mac-traffic-spacer" data-tauri-drag-region />
      <button
        class="icon-btn"
        :class="{ active: uiStore.sidebarOpen }"
        title="显示或隐藏侧栏"
        aria-label="显示或隐藏侧栏"
        @click.stop="executeCommand('view.toggleSidebar')"
      >
        <Icon name="sidebar" :size="16" />
      </button>
      <button
        v-if="!multiTab"
        class="icon-btn"
        title="新建文档"
        aria-label="新建文档"
        @click.stop="executeCommand('file.new')"
      >
        <Icon name="new-doc" :size="15" />
      </button>
    </div>

    <div class="titlebar-center" data-tauri-drag-region>
      <template v-if="!multiTab && activeDoc">
        <div
          class="single-doc-title"
          @dblclick.stop="startRename(activeDoc)"
          @contextmenu="openTabMenu($event, activeDoc.docId)"
        >
          <Icon name="file" :size="14" class="single-doc-icon" />
          <input
            v-if="renamingDocId === activeDoc.docId"
            ref="renameInputRef"
            v-model="renameDraft"
            type="text"
            class="rename-input"
            @keydown.enter.prevent="commitRename"
            @keydown.escape.prevent="cancelRename"
            @blur="commitRename"
            @click.stop
          />
          <button
            v-else
            class="single-doc-trigger"
            :title="activeDoc.boundPath || activeDoc.title"
            @click.stop="openSingleTitleMenu"
          >
            <span class="doc-name">{{ singleDisplayTitle }}</span>
            <span v-if="docsStore.isDirty(activeDoc)" class="edited-hint">· 已编辑</span>
            <Icon name="chevron-down" :size="12" class="disclosure-chevron" />
          </button>
        </div>
      </template>

      <template v-else>
        <div class="tabs-strip" role="tablist">
          <div
            v-for="(doc, idx) in docsStore.docs"
            :key="doc.docId"
            role="tab"
            :aria-selected="doc.docId === docsStore.activeDocId"
            class="tab-item"
            :class="{
              active: doc.docId === docsStore.activeDocId,
              multiSelected: docsStore.selectedTabIds.includes(doc.docId),
              pinned: doc.pinned,
            }"
            :title="`${doc.boundPath || doc.title}（${isMac ? '⌘' : 'Ctrl'}+点击可多选标签）`"
            draggable="true"
            @click.stop="onTabClick($event, doc.docId)"
            @dblclick.stop="startRename(doc)"
            @contextmenu="openTabMenu($event, doc.docId)"
            @dragstart="onDragStart(idx)"
            @dragover.prevent
            @drop.prevent="onDropTab(idx)"
          >
            <span
              v-if="fileBadgeSpec(doc.title).text"
              class="file-badge"
              :style="{ color: fileBadgeSpec(doc.title).color }"
            >
              {{ fileBadgeSpec(doc.title).text }}
            </span>
            <Icon v-else name="file" :size="13" class="tab-file-icon" />

            <input
              v-if="renamingDocId === doc.docId"
              ref="renameInputRef"
              v-model="renameDraft"
              type="text"
              class="rename-input tab-rename"
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
              @blur="commitRename"
              @click.stop
            />
            <span v-else class="tab-label">{{ tabDisplayLabel(doc.title) }}</span>

            <span v-if="doc.pinned" class="pin-mark" title="已固定">
              <Icon name="pin" :size="11" />
            </span>
            <span v-if="docsStore.isDirty(doc)" class="dirty-dot" title="未保存改动" />
            <button
              class="tab-close-btn"
              title="关闭标签"
              aria-label="关闭标签"
              @click.stop="emit('request-close-tab', doc.docId)"
            >
              <Icon name="close" :size="11" />
            </button>
          </div>

          <button
            class="icon-btn tab-add-btn"
            title="新建文档"
            aria-label="新建文档"
            @click.stop="executeCommand('file.new')"
          >
            <Icon name="plus" :size="14" />
          </button>

          <!-- 标签多选批处理工具条 -->
          <div v-if="hasMultiSelection" class="multi-tab-bar" @click.stop>
            <span class="multi-count">已选 {{ docsStore.selectedTabIds.length }}</span>
            <button class="multi-pill" @click="docsStore.splitSelectedTabs()">分栏对照</button>
            <button class="multi-pill danger" @click="closeSelectedTabs">关闭所选</button>
            <button class="multi-pill" @click="docsStore.clearTabSelection()">取消</button>
          </div>
        </div>
      </template>
    </div>

    <div class="titlebar-right" data-tauri-drag-region>
      <button
        class="icon-btn hide-narrow"
        title="查找"
        aria-label="查找"
        @click.stop="executeCommand('find.open')"
      >
        <Icon name="search" :size="15" />
      </button>

      <!-- 分栏布局菜单（单栏 / 左右 / 上下 / 2×2 网格） -->
      <div class="more-anchor hide-narrow">
        <button
          class="icon-btn"
          :class="{ active: docsStore.layoutMode !== 'single' || uiStore.layoutMenuOpen }"
          title="分栏与网格布局"
          aria-label="分栏与网格布局"
          @click.stop="toggleLayoutMenu"
        >
          <Icon name="split" :size="15" />
        </button>

        <div v-if="uiStore.layoutMenuOpen" class="floating-menu more-menu" @click.stop>
          <button class="menu-row" @click="pickLayout('single')">
            <span>单栏视图</span>
            <span v-if="docsStore.layoutMode === 'single'" class="menu-check">✓</span>
          </button>
          <button class="menu-row" @click="pickLayout('cols-2')">
            <span>左右双栏对照</span>
            <span v-if="docsStore.layoutMode === 'cols-2'" class="menu-check">✓</span>
          </button>
          <button class="menu-row" @click="pickLayout('rows-2')">
            <span>上下双栏对照</span>
            <span v-if="docsStore.layoutMode === 'rows-2'" class="menu-check">✓</span>
          </button>
          <button class="menu-row" @click="pickLayout('grid-2x2')">
            <span>2×2 网格分栏</span>
            <span v-if="docsStore.layoutMode === 'grid-2x2'" class="menu-check">✓</span>
          </button>
        </div>
      </div>

      <div class="more-anchor">
        <button
          class="icon-btn"
          :class="{ active: uiStore.moreMenuOpen }"
          title="更多操作"
          aria-label="更多操作"
          @click.stop="toggleMoreMenu"
        >
          <Icon name="more" :size="16" />
        </button>

        <div v-if="uiStore.moreMenuOpen" class="floating-menu more-menu" @click.stop>
          <button class="menu-row" @click="runAndCloseMore('file.save')">保存</button>
          <button class="menu-row" @click="runAndCloseMore('file.saveAs')">另存为…</button>
          <button class="menu-row" @click="runAndCloseMore('file.saveCopy')">保存副本…</button>
          <button class="menu-row" @click="runAndCloseMore('window.new')">新建窗口</button>
          <div class="menu-divider" />
          <button class="menu-row" @click="runAndCloseMore('file.open')">打开文件…</button>
          <button class="menu-row" @click="runAndCloseMore('file.openFolder')">打开文件夹…</button>
          <button class="menu-row" @click="runAndCloseMore('workspace.addFolder')">
            向工作区添加文件夹…
          </button>
          <div class="menu-divider" />
          <button class="menu-row" @click="runAndCloseMore('app.commandPalette')">命令面板…</button>
          <button class="menu-row" @click="runAndCloseMore('find.inProject')">项目查找与批量替换…</button>
          <button class="menu-row" @click="runAndCloseMore('nav.gotoSymbol')">跳转到文件符号…</button>
          <button class="menu-row" @click="runAndCloseMore('nav.gotoProjectSymbol')">跳转到项目符号…</button>
          <div class="menu-divider" />
          <button class="menu-row" @click="runAndCloseMore('diff.toggleInline')">查看当前行差异块</button>
          <button class="menu-row" @click="runAndCloseMore('diff.compareGitHead')">对比 Git HEAD</button>
          <button class="menu-row" @click="runAndCloseMore('diff.compareGitIndex')">对比 Git 暂存区</button>
          <div class="menu-divider" />
          <button class="menu-row" @click="runAndCloseMore('edit.pasteHistory')">历史剪贴板粘贴…</button>
          <button class="menu-row" @click="runAndCloseMore('edit.toggleSpellCheck')">切换拼写检查</button>
          <button class="menu-row" @click="runAndCloseMore('file.print')">打印当前文档…</button>
          <div class="menu-divider" />
          <button class="menu-row" @click="runAndCloseMore('view.toggleDistractionFree')">切换专注模式</button>
          <button class="menu-row" @click="runAndCloseMore('app.settings')">手记设置…</button>
        </div>
      </div>

      <div v-if="!isMac" class="win-controls">
        <button class="win-btn" title="最小化" aria-label="最小化" @click="winMinimize">
          <Icon name="minimize" :size="13" />
        </button>
        <button class="win-btn" title="最大化" aria-label="最大化" @click="winToggleMaximize">
          <Icon name="maximize" :size="12" />
        </button>
        <button class="win-btn win-close" title="关闭" aria-label="关闭" @click="winClose">
          <Icon name="close" :size="13" />
        </button>
      </div>
    </div>

    <div
      v-if="contextMenu && contextDoc"
      class="floating-menu context-menu"
      :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
      @click.stop
    >
      <button class="menu-row" @click="startRename(contextDoc)">重命名…</button>
      <button class="menu-row" @click="docsStore.requestManualSave(contextDoc.docId, 'save_as'); closeContextMenu()">
        另存为…
      </button>
      <button class="menu-row" @click="docsStore.requestManualSave(contextDoc.docId, 'save_copy'); closeContextMenu()">
        保存副本…
      </button>
      <button v-if="contextDoc.boundPath" class="menu-row" @click="copyDocPath(contextDoc)">
        复制文件路径
      </button>
      <button v-if="contextDoc.boundPath" class="menu-row" @click="revealDoc(contextDoc)">
        在 {{ settingsStore.env.fileManagerName }} 中显示
      </button>
      <div class="menu-divider" />
      <button class="menu-row" @click="openInSplit(contextDoc)">在右侧分栏对照</button>
      <button class="menu-row" @click="docsStore.togglePinTab(contextDoc.docId); closeContextMenu()">
        {{ contextDoc.pinned ? '取消固定标签' : '固定标签' }}
      </button>
      <template v-if="multiTab">
        <div class="menu-divider" />
        <button class="menu-row" @click="closeOthers(contextDoc.docId)">关闭其他标签</button>
        <button class="menu-row" @click="closeToRight(contextDoc.docId)">关闭右侧标签</button>
        <button class="menu-row danger" @click="emit('request-close-tab', contextDoc.docId); closeContextMenu()">
          关闭标签
        </button>
      </template>
    </div>
  </header>
</template>

<style scoped>
.titlebar {
  display: flex;
  align-items: center;
  height: var(--titlebar-height);
  padding: 0 10px;
  background: var(--bg-titlebar);
  border-bottom: 1px solid var(--border-hairline);
  gap: 8px;
  flex-shrink: 0;
  position: relative;
  z-index: 30;
}

.titlebar.is-win {
  padding-right: 0;
}

.titlebar-left,
.titlebar-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.mac-traffic-spacer {
  width: 68px;
  height: 100%;
  flex-shrink: 0;
}

.titlebar-center {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

.single-doc-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
}

.single-doc-icon {
  color: var(--text-secondary);
  flex-shrink: 0;
}

.single-doc-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  max-width: 360px;
}

.single-doc-trigger:hover {
  background: var(--bg-hover);
}

.doc-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.edited-hint {
  margin-left: 2px;
  font-size: 12px;
  font-weight: 400;
  color: var(--text-muted);
  flex-shrink: 0;
}

.disclosure-chevron {
  color: var(--text-muted);
  flex-shrink: 0;
}

.tabs-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  padding: 0 6px;
  scrollbar-width: none;
}

.tabs-strip::-webkit-scrollbar {
  display: none;
}

.tab-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px 0 10px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--text-secondary);
  cursor: pointer;
  max-width: 196px;
  min-width: 82px;
  flex-shrink: 0;
  border: 1px solid transparent;
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.tab-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.tab-item.active {
  background: var(--bg-active-tab);
  color: var(--text-primary);
  font-weight: 500;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.tab-item.multiSelected {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.multi-tab-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
  padding: 2px 6px;
  border-radius: 7px;
  background: var(--bg-card);
  border: 1px solid var(--border-control);
  flex-shrink: 0;
}

.multi-count {
  font-size: 11px;
  color: var(--text-muted);
  padding: 0 3px;
}

.multi-pill {
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 11px;
  color: var(--text-primary);
}

.multi-pill:hover {
  background: var(--bg-hover);
}

.multi-pill.danger {
  color: var(--danger);
}

.file-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: -0.02em;
  flex-shrink: 0;
}

.tab-file-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.tab-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.pin-mark {
  display: inline-flex;
  color: var(--text-muted);
}

.dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
}

.tab-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  border-radius: 4px;
  color: var(--text-muted);
  opacity: 0;
}

.tab-item:hover .tab-close-btn,
.tab-item.active .tab-close-btn {
  opacity: 0.85;
}

.tab-close-btn:hover {
  opacity: 1;
  background: var(--bg-hover);
  color: var(--text-primary);
}

.tab-add-btn {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
}

.rename-input {
  height: 24px;
  padding: 0 7px;
  font-size: 12.5px;
  min-width: 140px;
}

.tab-rename {
  min-width: 80px;
  max-width: 130px;
}

.more-anchor {
  position: relative;
}

.floating-menu {
  position: fixed;
  min-width: 196px;
  padding: 5px;
  border-radius: 10px;
  background: var(--bg-popover);
  border: 1px solid var(--border-popover);
  box-shadow: var(--shadow-popover);
  backdrop-filter: blur(18px);
  z-index: 200;
}

.more-menu {
  position: absolute;
  top: 34px;
  right: 0;
}

.menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  text-align: left;
  color: var(--text-primary);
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
  color: #fff;
}

.menu-check {
  font-size: 12px;
}

.menu-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--border-hairline);
}

.win-controls {
  display: flex;
  align-items: stretch;
  height: var(--titlebar-height);
  margin-left: 6px;
}

.win-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 100%;
  color: var(--text-secondary);
}

.win-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.win-btn.win-close:hover {
  background: #e81123;
  color: #ffffff;
}

@media (max-width: 640px) {
  .hide-narrow {
    display: none;
  }
}
</style>
