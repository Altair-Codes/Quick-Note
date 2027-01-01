<script setup lang="ts">
import { computed, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import Icon from './Icon.vue'
import ThemeToggleButton from './ThemeToggleButton.vue'
import RenameInput from './titlebar/RenameInput.vue'
import TabStrip from './titlebar/TabStrip.vue'
import TabContextMenu from './titlebar/TabContextMenu.vue'
import { useDocumentsStore } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { useUpdaterStore } from '../stores/updater'
import { executeCommand } from '../commands/registry'
import { buildEffectiveBindings, formatShortcutLabel } from '../commands/keymap'
import { formatMiddleEllipsisFilename } from '../editor/formats'
import { isMarkdownDocument } from '../editor/markdown'
import { runThemeWaveTransition } from '../utils/spring'
import { ipc } from '../ipc/bridge'
import type { EditorDocument, LayoutMode } from '../types/models'

const emit = defineEmits<{
  (e: 'request-close-tab', docId: string): void
}>()

const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()
const updaterStore = useUpdaterStore()

const isMac = computed(() => settingsStore.isMac)
const activeDoc = computed(() => docsStore.activeDoc)
const multiTab = computed(() => docsStore.hasMultipleTabs)

const effectiveDark = computed(() =>
  settingsStore.resolveEffectiveDark(activeDoc.value?.languageId ?? 'plaintext'),
)

const activeViewOpts = computed(() =>
  settingsStore.resolveViewOptionsForLanguage(activeDoc.value?.languageId ?? 'plaintext'),
)

const isActiveDocMarkdown = computed(() =>
  activeDoc.value ? isMarkdownDocument(activeDoc.value.languageId, activeDoc.value.title) : false,
)

const dirtyMap = computed<Record<string, boolean>>(() => {
  const map: Record<string, boolean> = {}
  for (const doc of docsStore.docs) {
    map[doc.docId] = docsStore.isDirty(doc)
  }
  return map
})

const shortcutMap = computed(() => {
  const bindings = buildEffectiveBindings(settingsStore.settings.keymapOverrides)
  const map = new Map<string, string>()
  for (const b of bindings) {
    map.set(b.commandId, formatShortcutLabel(b.steps, isMac.value))
  }
  return map
})

function shortcutFor(commandId: string): string {
  return shortcutMap.value.get(commandId) ?? ''
}

const renamingDocId = ref<string | null>(null)
const renameDraft = ref('')
const contextMenu = ref<{ x: number; y: number; docId: string } | null>(null)

function startRename(doc: EditorDocument): void {
  contextMenu.value = null
  renamingDocId.value = doc.docId
  renameDraft.value = doc.title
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
    x: Math.min(ev.clientX, window.innerWidth - 208),
    y: Math.min(ev.clientY, window.innerHeight - 280),
    docId,
  }
}

function openSingleTitleMenu(ev: MouseEvent): void {
  if (!activeDoc.value) return
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  uiStore.closePopovers()
  contextMenu.value = {
    x: Math.max(12, Math.min(rect.left, window.innerWidth - 216)),
    y: rect.bottom + 8,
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

function runQuickToggle(cmd: string, closeAfter = false): void {
  if (closeAfter) {
    uiStore.moreMenuOpen = false
  }
  void executeCommand(cmd)
}

async function onThemeToggle(ev: MouseEvent): Promise<void> {
  const originEl =
    (ev.currentTarget as HTMLElement | null) ??
    (ev.target as HTMLElement | null) ??
    document.querySelector<HTMLElement>('[data-theme-toggle-btn]')
  let nextMode: 'light' | 'dark' = effectiveDark.value ? 'light' : 'dark'
  await runThemeWaveTransition(originEl, async () => {
    nextMode = await settingsStore.toggleDayNightTheme(
      activeDoc.value?.languageId ?? 'plaintext',
    )
  })
  docsStore.showToast(nextMode === 'dark' ? '已切换至夜晚模式' : '已切换至白日模式')
}

async function onThemeResetSystem(): Promise<void> {
  const originEl = document.querySelector<HTMLElement>('[data-theme-toggle-btn]')
  await runThemeWaveTransition(originEl, async () => {
    await settingsStore.resetThemeToSystem()
  })
  docsStore.showToast('已恢复主题跟随系统')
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
      <div class="glass-capsule titlebar-capsule">
        <button
          class="icon-btn capsule-btn"
          :class="{ active: uiStore.sidebarOpen }"
          :title="shortcutFor('view.toggleSidebar') ? `显示或隐藏侧栏 (${shortcutFor('view.toggleSidebar')})` : '显示或隐藏侧栏'"
          aria-label="显示或隐藏侧栏"
          @click.stop="executeCommand('view.toggleSidebar')"
        >
          <Icon name="sidebar" :size="16" />
        </button>
        <button
          v-if="!multiTab"
          class="icon-btn capsule-btn"
          :title="shortcutFor('file.new') ? `新建文档 (${shortcutFor('file.new')})` : '新建文档'"
          aria-label="新建文档"
          @click.stop="executeCommand('file.new')"
        >
          <Icon name="new-doc" :size="15" />
        </button>
      </div>
    </div>

    <!-- 单文档居中标题胶囊 ↔ 多标签条平滑 morph 过渡 -->
    <div class="titlebar-center" data-tauri-drag-region>
      <Transition name="titlebar-morph">
        <div
          v-if="!multiTab && activeDoc"
          key="single-capsule"
          class="single-doc-title glass-capsule"
          @dblclick.stop="startRename(activeDoc)"
          @contextmenu="openTabMenu($event, activeDoc.docId)"
        >
          <RenameInput
            v-if="renamingDocId === activeDoc.docId"
            v-model="renameDraft"
            variant="single"
            @commit="commitRename"
            @cancel="cancelRename"
          />
          <button
            v-else
            class="single-doc-trigger"
            :title="activeDoc.boundPath || activeDoc.title"
            @click.stop="openSingleTitleMenu"
          >
            <Icon name="file" :size="14" class="single-doc-icon" />
            <span class="doc-name">{{ singleDisplayTitle }}</span>
            <span v-if="docsStore.isDirty(activeDoc)" class="dirty-dot" title="有未保存改动" />
            <Icon name="chevron-down" :size="12" class="disclosure-chevron" />
          </button>
        </div>

        <TabStrip
          v-else-if="multiTab"
          key="multi-strip"
          :docs="docsStore.docs"
          :active-doc-id="docsStore.activeDocId"
          :selected-tab-ids="docsStore.selectedTabIds"
          :renaming-doc-id="renamingDocId"
          :rename-draft="renameDraft"
          :is-mac="isMac"
          :new-doc-shortcut="shortcutFor('file.new')"
          :dirty-map="dirtyMap"
          @tab-click="onTabClick"
          @start-rename="startRename"
          @update:rename-draft="renameDraft = $event"
          @commit-rename="commitRename"
          @cancel-rename="cancelRename"
          @open-menu="openTabMenu"
          @close-tab="emit('request-close-tab', $event)"
          @new-doc="executeCommand('file.new')"
          @reorder-tabs="(from, to) => docsStore.reorderTabs(from, to)"
          @split-selected="docsStore.splitSelectedTabs()"
          @close-selected="closeSelectedTabs"
          @clear-selection="docsStore.clearTabSelection()"
        />
      </Transition>
    </div>

    <div class="titlebar-right" data-tauri-drag-region>
      <div class="glass-capsule titlebar-capsule">
        <button
          class="icon-btn capsule-btn hide-narrow"
          :title="shortcutFor('find.open') ? `查找 (${shortcutFor('find.open')})` : '查找'"
          aria-label="查找"
          @click.stop="executeCommand('find.open')"
        >
          <Icon name="search" :size="15" />
        </button>

        <button
          v-if="isActiveDocMarkdown"
          class="icon-btn capsule-btn md-preview-btn"
          :class="{
            active: activeDoc ? uiStore.getMarkdownPreviewMode(activeDoc.docId) !== 'off' : false,
          }"
          :title="shortcutFor('view.toggleMarkdownPreview') ? `切换 Markdown 实时预览 (${shortcutFor('view.toggleMarkdownPreview')})` : '切换 Markdown 实时预览'"
          aria-label="切换 Markdown 实时预览"
          @click.stop="executeCommand('view.toggleMarkdownPreview')"
        >
          <Icon name="preview" :size="15" />
        </button>

        <ThemeToggleButton
          data-theme-toggle-btn
          class="capsule-btn"
          :is-dark="effectiveDark"
          :global-theme="settingsStore.settings.appearance.globalTheme"
          :shortcut-label="shortcutFor('view.toggleTheme')"
          @toggle="onThemeToggle"
          @reset-system="onThemeResetSystem"
        />

        <!-- 分栏布局菜单（单栏 / 左右 / 上下 / 2×2 网格） -->
        <div class="more-anchor hide-narrow">
          <button
            class="icon-btn capsule-btn"
            :class="{ active: docsStore.layoutMode !== 'single' || uiStore.layoutMenuOpen }"
            :title="shortcutFor('view.toggleSplit') ? `分栏与网格布局 (${shortcutFor('view.toggleSplit')})` : '分栏与网格布局'"
            aria-label="分栏与网格布局"
            @click.stop="toggleLayoutMenu"
          >
            <Icon name="split" :size="15" />
          </button>

          <Transition name="glass-pop">
            <div v-if="uiStore.layoutMenuOpen" class="glass-popover floating-menu more-menu" @click.stop>
              <button class="menu-row" @click="pickLayout('single')">
                <span>单栏视图</span>
                <Icon v-if="docsStore.layoutMode === 'single'" name="check" :size="13" class="menu-check" />
              </button>
              <button class="menu-row" @click="pickLayout('cols-2')">
                <span>左右双栏对照</span>
                <Icon v-if="docsStore.layoutMode === 'cols-2'" name="check" :size="13" class="menu-check" />
              </button>
              <button class="menu-row" @click="pickLayout('rows-2')">
                <span>上下双栏对照</span>
                <Icon v-if="docsStore.layoutMode === 'rows-2'" name="check" :size="13" class="menu-check" />
              </button>
              <button class="menu-row" @click="pickLayout('grid-2x2')">
                <span>2×2 网格分栏</span>
                <Icon v-if="docsStore.layoutMode === 'grid-2x2'" name="check" :size="13" class="menu-check" />
              </button>
            </div>
          </Transition>
        </div>

        <div class="more-anchor">
          <button
            class="icon-btn capsule-btn"
            :class="{ active: uiStore.moreMenuOpen }"
            title="更多操作"
            aria-label="更多操作"
            @click.stop="toggleMoreMenu"
          >
            <Icon name="more" :size="16" />
          </button>

          <Transition name="glass-pop">
            <div
              v-if="uiStore.moreMenuOpen"
              class="glass-popover floating-menu more-menu more-menu-wide"
              @click.stop
            >
              <!-- 顶部快捷开关区 -->
              <div class="menu-section-label">快捷开关</div>
              <div class="quick-toggle-grid">
                <button
                  class="quick-toggle-btn"
                  :class="{ active: activeViewOpts.wordWrap }"
                  @click="runQuickToggle('view.toggleWordWrap')"
                >
                  <Icon name="wrap" :size="13" />
                  <span class="qt-label">自动换行</span>
                  <Icon v-if="activeViewOpts.wordWrap" name="check" :size="11" class="qt-check" />
                </button>
                <button
                  class="quick-toggle-btn"
                  :class="{ active: activeViewOpts.lineNumbers }"
                  @click="runQuickToggle('view.toggleLineNumbers')"
                >
                  <Icon name="hash" :size="13" />
                  <span class="qt-label">显示行号</span>
                  <Icon v-if="activeViewOpts.lineNumbers" name="check" :size="11" class="qt-check" />
                </button>
                <button
                  class="quick-toggle-btn"
                  :class="{ active: settingsStore.settings.spellCheckEnabled }"
                  @click="runQuickToggle('edit.toggleSpellCheck')"
                >
                  <Icon name="check" :size="13" />
                  <span class="qt-label">拼写检查</span>
                  <Icon
                    v-if="settingsStore.settings.spellCheckEnabled"
                    name="check"
                    :size="11"
                    class="qt-check"
                  />
                </button>
                <button
                  class="quick-toggle-btn"
                  :class="{ active: uiStore.distractionFree }"
                  @click="runQuickToggle('view.toggleDistractionFree', true)"
                >
                  <Icon name="sparkles" :size="13" />
                  <span class="qt-label">专注模式</span>
                  <Icon v-if="uiStore.distractionFree" name="check" :size="11" class="qt-check" />
                </button>
              </div>

              <div class="menu-divider" />
              <div class="menu-section-label">文件</div>
              <button class="menu-row" @click="runAndCloseMore('file.save')">
                <span>保存</span>
                <span v-if="shortcutFor('file.save')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('file.save') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('file.saveAs')">
                <span>另存为…</span>
                <span v-if="shortcutFor('file.saveAs')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('file.saveAs') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('file.open')">
                <span>打开文件…</span>
                <span v-if="shortcutFor('file.open')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('file.open') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('file.openFolder')">
                <span>打开文件夹…</span>
                <span v-if="shortcutFor('file.openFolder')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('file.openFolder') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('window.new')">
                <span>新建窗口</span>
                <span v-if="shortcutFor('window.new')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('window.new') }}
                </span>
              </button>

              <div class="menu-divider" />
              <div class="menu-section-label">工具</div>
              <button class="menu-row" @click="runAndCloseMore('app.commandPalette')">
                <span>命令面板…</span>
                <span v-if="shortcutFor('app.commandPalette')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('app.commandPalette') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('find.inProject')">
                <span>项目查找与替换…</span>
                <span v-if="shortcutFor('find.inProject')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('find.inProject') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('diff.compareGitHead')">
                <span>对比 Git HEAD</span>
                <span v-if="shortcutFor('diff.compareGitHead')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('diff.compareGitHead') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('edit.pasteHistory')">
                <span>历史剪贴板粘贴…</span>
                <span v-if="shortcutFor('edit.pasteHistory')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('edit.pasteHistory') }}
                </span>
              </button>

              <div class="menu-divider" />
              <div class="menu-section-label">偏好</div>
              <button class="menu-row" @click="runAndCloseMore('file.print')">
                <span>打印当前文档…</span>
                <span v-if="shortcutFor('file.print')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('file.print') }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('app.checkForUpdates')">
                <span>检查应用更新…</span>
                <span v-if="updaterStore.hasUpdate" class="menu-update-pill tabular-nums">
                  v{{ updaterStore.state.availableVersion }}
                </span>
              </button>
              <button class="menu-row" @click="runAndCloseMore('app.settings')">
                <span>快捷笔记设置…</span>
                <span v-if="shortcutFor('app.settings')" class="menu-shortcut tabular-nums">
                  {{ shortcutFor('app.settings') }}
                </span>
              </button>
            </div>
          </Transition>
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

    <TabContextMenu
      :doc="contextDoc"
      :x="contextMenu?.x ?? 0"
      :y="contextMenu?.y ?? 0"
      :multi-tab="multiTab"
      :file-manager-name="settingsStore.env.fileManagerName"
      @rename="startRename"
      @save-as="(d) => { docsStore.requestManualSave(d.docId, 'save_as'); closeContextMenu() }"
      @save-copy="(d) => { docsStore.requestManualSave(d.docId, 'save_copy'); closeContextMenu() }"
      @copy-path="copyDocPath"
      @reveal="revealDoc"
      @open-split="openInSplit"
      @toggle-pin="(d) => { docsStore.togglePinTab(d.docId); closeContextMenu() }"
      @close-others="closeOthers"
      @close-to-right="closeToRight"
      @close-tab="(id) => { emit('request-close-tab', id); closeContextMenu() }"
    />
  </header>
</template>

<style scoped>
.titlebar {
  display: flex;
  align-items: center;
  height: var(--titlebar-height);
  padding: 0 12px;
  background-color: var(--bg-titlebar-glass, var(--bg-titlebar));
  backdrop-filter: var(--glass-capsule-filter);
  -webkit-backdrop-filter: var(--glass-capsule-filter);
  border-bottom: 1px solid var(--border-hairline);
  box-shadow: inset 0 -1px 0 var(--glass-capsule-rim);
  gap: 10px;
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
  height: 100%;
  gap: 6px;
  flex-shrink: 0;
}

.mac-traffic-spacer {
  width: 74px;
  height: 100%;
  flex-shrink: 0;
}

.titlebar-capsule {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 1px 2px;
  border-radius: var(--radius-pill, 999px);
  gap: 2px;
}

.capsule-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-pill, 999px);
  flex-shrink: 0;
}

.md-preview-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.titlebar-center {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

/* 单文档居中胶囊 ↔ 多标签条平滑 morph 过渡 */
.titlebar-morph-enter-active {
  transition:
    opacity 200ms var(--ease-apple-out),
    transform 240ms cubic-bezier(0.22, 1.14, 0.36, 1);
}

.titlebar-morph-leave-active {
  position: absolute;
  pointer-events: none;
  transition:
    opacity 135ms ease-in,
    transform 160ms var(--ease-apple-out);
}

.titlebar-morph-enter-from {
  opacity: 0;
  transform: scale(0.94, 0.9);
}

.titlebar-morph-leave-to {
  opacity: 0;
  transform: scale(0.96, 0.92);
}

.single-doc-title {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 1px 3px;
  border-radius: var(--radius-pill, 999px);
  max-width: min(100%, 400px);
}

.single-doc-icon {
  color: var(--text-secondary);
  flex-shrink: 0;
}

.single-doc-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-pill, 999px);
  font-size: var(--font-size-body, 13px);
  font-weight: 500;
  color: var(--text-primary);
  max-width: 100%;
  transition: background-color 140ms var(--ease-apple-out), transform 120ms var(--ease-apple-out);
}

.single-doc-trigger:hover {
  background: var(--bg-hover);
}

.single-doc-trigger:active {
  transform: scale(0.98);
}

.doc-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
}

.disclosure-chevron {
  color: var(--text-muted);
  flex-shrink: 0;
}

.more-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.floating-menu {
  position: fixed;
  min-width: 196px;
  padding: 5px;
  border-radius: var(--radius-panel, 12px);
  z-index: 200;
}

.more-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  transform-origin: top right;
}

.more-menu-wide {
  min-width: 248px;
  padding: 6px;
}

.menu-section-label {
  padding: 4px 9px 3px;
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
}

.quick-toggle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 2px 3px 4px;
}

.quick-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-caption, 11px);
  color: var(--text-secondary);
  background: var(--bg-hover);
  border: 1px solid transparent;
  transition:
    background-color 140ms var(--ease-apple-out),
    color 140ms var(--ease-apple-out),
    border-color 140ms var(--ease-apple-out),
    transform 120ms var(--ease-apple-out);
}

.quick-toggle-btn:hover {
  color: var(--text-primary);
  border-color: var(--border-control);
}

.quick-toggle-btn:active {
  transform: scale(0.96);
}

.quick-toggle-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 32%, transparent);
  font-weight: 500;
}

.qt-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qt-check {
  margin-left: auto;
  flex-shrink: 0;
}

.menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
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

.menu-row:hover .menu-shortcut,
.menu-row:hover .menu-check {
  color: var(--text-on-accent);
  opacity: 0.88;
}

.menu-shortcut {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
  flex-shrink: 0;
}

.menu-update-pill {
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill, 999px);
  background: var(--accent-soft);
  color: var(--accent);
  flex-shrink: 0;
}

.menu-row:hover .menu-update-pill {
  background: rgba(255, 255, 255, 0.24);
  color: var(--text-on-accent);
}

.menu-check {
  color: var(--accent);
  flex-shrink: 0;
}

.menu-divider {
  height: 1px;
  margin: 5px 6px;
  background: var(--border-hairline);
}

.win-controls {
  display: flex;
  align-items: stretch;
  height: var(--titlebar-height);
  margin-left: 4px;
}

.win-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 100%;
  color: var(--text-secondary);
  transition: background-color 120ms ease, color 120ms ease;
}

.win-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.win-btn.win-close:hover {
  background: var(--danger);
  color: var(--text-on-accent);
}

@media (max-width: 640px) {
  .hide-narrow {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .titlebar-morph-enter-active,
  .titlebar-morph-leave-active {
    transition: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .titlebar {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-color: var(--bg-titlebar);
    box-shadow: none;
  }
}
</style>
