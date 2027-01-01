<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import FolderPopover from './FolderPopover.vue'
import { useDocumentsStore, basenameOf, dirnameOf } from '../stores/documents'
import { useWorkspaceStore } from '../stores/workspace'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { useUpdaterStore } from '../stores/updater'
import { ipc } from '../ipc/bridge'
import { executeCommand } from '../commands/registry'
import { getLanguageLabel, isPlainTextLanguage } from '../editor/languages'
import type { EncodingSpec, LineEnding } from '../types/models'

const docsStore = useDocumentsStore()
const workspace = useWorkspaceStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()
const updaterStore = useUpdaterStore()

function openSettingsFromStatusBar(): void {
  if (updaterStore.hasUpdate) {
    void ipc.openSettingsWindow('general')
  } else {
    void executeCommand('app.settings')
  }
}

const doc = computed(() => docsStore.activeDoc)

type PlainMetricMode = 'words' | 'chars' | 'reading'
const plainMetricMode = ref<PlainMetricMode>('words')

function cyclePlainMetric(): void {
  if (plainMetricMode.value === 'words') {
    plainMetricMode.value = 'chars'
  } else if (plainMetricMode.value === 'chars') {
    plainMetricMode.value = 'reading'
  } else {
    plainMetricMode.value = 'words'
  }
}

const ENCODING_OPTIONS: { value: EncodingSpec; label: string }[] = [
  { value: 'utf8', label: 'UTF-8' },
  { value: 'utf8_bom', label: 'UTF-8 BOM' },
  { value: 'utf16_le', label: 'UTF-16 LE' },
  { value: 'utf16_be', label: 'UTF-16 BE' },
  { value: 'gb18030', label: 'GB18030' },
  { value: 'gbk', label: 'GBK' },
  { value: 'windows1252', label: 'Windows-1252' },
]

const targetFolderLabel = computed(() => {
  if (!doc.value) return settingsStore.effectiveDefaultSaveDirName
  if (doc.value.boundPath) {
    return basenameOf(dirnameOf(doc.value.boundPath))
  }
  const explicit = doc.value.overrideSaveDir ?? doc.value.treeTargetDir
  return explicit ? basenameOf(explicit) : settingsStore.effectiveDefaultSaveDirName
})

const folderDisplayText = computed(() => {
  if (!doc.value) return ''
  return doc.value.boundPath ? targetFolderLabel.value : `将存到 ${targetFolderLabel.value}`
})

const encodingLabel = computed(() => {
  const enc = doc.value?.encoding ?? 'utf8'
  return ENCODING_OPTIONS.find((e) => e.value === enc)?.label ?? 'UTF-8'
})

const lineEndingLabel = computed(() => (doc.value?.lineEnding === 'crlf' ? 'CRLF' : 'LF'))

const isPlain = computed(() => (doc.value ? isPlainTextLanguage(doc.value.languageId) : true))

const plainMetricText = computed(() => {
  const d = doc.value
  if (!d) return ''
  if (d.selectedCharCount > 0) {
    return `已选 ${d.selectedCharCount} / 共 ${d.wordCount} 字`
  }
  if (plainMetricMode.value === 'chars') {
    return `${d.charCount} 字符`
  }
  if (plainMetricMode.value === 'reading') {
    return `约 ${Math.max(1, Math.ceil(d.wordCount / 350))} 分钟阅读`
  }
  return `${d.wordCount} 字`
})

const plainMetricTitle = computed(() => {
  const d = doc.value
  if (!d) return ''
  const minutes = Math.max(1, Math.ceil(d.wordCount / 350))
  return `字数：${d.wordCount} · 字符：${d.charCount} · 约 ${minutes} 分钟阅读（点击切换统计口径）`
})

/**
 * 严格根据实际落盘版本与草稿回执展示保存状态，绝不产生虚假“草稿已保留”。
 */
const statusDisplay = computed<{ kind: 'saved' | 'draft' | 'saving' | 'error' | 'idle'; text: string }>(() => {
  const d = doc.value
  if (!d) return { kind: 'idle', text: '' }
  if (d.saveStatus === 'saving') return { kind: 'saving', text: '正在保存…' }
  if (d.saveStatus === 'error') return { kind: 'error', text: '保存失败' }
  if (d.boundPath && !docsStore.isDirty(d)) return { kind: 'saved', text: '已保存' }
  if (
    d.saveStatus === 'draft_saved' &&
    d.draftSavedRevision !== null &&
    d.draftSavedRevision === d.revision &&
    docsStore.isDirty(d)
  ) {
    return { kind: 'draft', text: '草稿已保留' }
  }
  if (docsStore.isDirty(d)) {
    return { kind: 'idle', text: '未保存' }
  }
  return { kind: 'idle', text: '' }
})

function toggleFolderPopover(): void {
  const next = !uiStore.folderPopoverOpen
  uiStore.closePopovers()
  uiStore.folderPopoverOpen = next
}

function toggleLanguageMenu(): void {
  const next = !uiStore.languageMenuOpen
  uiStore.closePopovers()
  uiStore.languageMenuOpen = next
}

function toggleEncodingPopover(): void {
  const next = !uiStore.encodingPopoverOpen
  uiStore.closePopovers()
  uiStore.encodingPopoverOpen = next
}

function openLanguagePicker(): void {
  uiStore.languageMenuOpen = false
  uiStore.openPalette('language')
}

async function triggerSaveAsOtherFormat(): Promise<void> {
  uiStore.languageMenuOpen = false
  if (!doc.value) return
  await docsStore.requestManualSave(doc.value.docId, 'save_as')
}

function openErrorRecovery(): void {
  if (!doc.value || !doc.value.saveError) return
  uiStore.saveErrorPrompt = {
    docId: doc.value.docId,
    code: doc.value.saveErrorCode ?? 'io_error',
    message: doc.value.saveError,
  }
}

async function applyEncoding(enc: EncodingSpec): Promise<void> {
  if (!doc.value) return
  uiStore.encodingPopoverOpen = false
  await docsStore.convertEncodingOrLineEnding(doc.value.docId, { encoding: enc })
}

async function reopenWithEncoding(enc: EncodingSpec): Promise<void> {
  if (!doc.value?.boundPath) return
  uiStore.encodingPopoverOpen = false
  await docsStore.openFileFromPath(doc.value.boundPath, { forcedEncoding: enc })
}

async function applyLineEnding(eol: LineEnding): Promise<void> {
  if (!doc.value) return
  uiStore.encodingPopoverOpen = false
  await docsStore.convertEncodingOrLineEnding(doc.value.docId, { lineEnding: eol })
}
</script>

<template>
  <footer class="statusbar">
    <Transition name="glass-pop-up">
      <FolderPopover v-if="uiStore.folderPopoverOpen" />
    </Transition>

    <!-- 左侧：设置入口、位置与实盘状态 -->
    <div class="status-left">
      <button
        class="status-btn status-settings-btn"
        :class="{ 'has-update': updaterStore.hasUpdate }"
        :title="
          updaterStore.hasUpdate
            ? `发现新版本 v${updaterStore.state.availableVersion} · 点击打开设置更新`
            : settingsStore.isMac
              ? '快捷笔记设置 (⌘,)'
              : '快捷笔记设置 (Ctrl+,)'
        "
        aria-label="快捷笔记设置"
        @click.stop="openSettingsFromStatusBar"
      >
        <Icon name="settings" :size="16" class="settings-gear-icon" />
        <span v-if="updaterStore.hasUpdate" class="update-dot" aria-hidden="true" />
      </button>

      <span class="status-divider" aria-hidden="true" />

      <button
        v-if="workspace.gitBranch"
        class="status-btn git-chip hide-narrow"
        title="点击与 Git HEAD 对比当前文档差异"
        @click.stop="executeCommand('diff.compareGitHead')"
      >
        <Icon name="git-branch" :size="12" />
        <span>{{ workspace.gitBranch }}</span>
      </button>

      <button
        v-if="doc"
        class="status-btn folder-btn"
        :class="{ active: uiStore.folderPopoverOpen }"
        :title="doc.boundPath ? doc.boundPath : '选择本篇保存目录'"
        @click.stop="toggleFolderPopover"
      >
        <span class="folder-name">{{ folderDisplayText }}</span>
        <Icon name="chevron-down" :size="11" class="chev-muted" />
      </button>

      <button
        v-if="statusDisplay.kind === 'error'"
        class="status-btn status-error"
        :title="doc?.saveError || '点击查看保存错误并重试'"
        @click.stop="openErrorRecovery"
      >
        <Icon name="warning" :size="12" />
        <span>{{ statusDisplay.text }}</span>
      </button>
      <span v-else-if="statusDisplay.text" class="status-state" :class="statusDisplay.kind">
        <span>{{ statusDisplay.text }}</span>
      </span>
    </div>

    <!-- 右侧：纯文本实时统计 / 代码行列 / 语言格式菜单 / 编码与换行 -->
    <div v-if="doc" class="status-right">
      <button
        v-if="doc.bookmarks.length > 0"
        class="status-btn tabular-nums hide-narrow"
        title="点击跳转到下一个书签 (F2)"
        @click.stop="executeCommand('nav.nextBookmark')"
      >
        书签 {{ doc.bookmarks.length }}
      </button>

      <button
        v-if="isPlain"
        class="status-btn status-metric tabular-nums hide-narrow"
        :title="plainMetricTitle"
        @click.stop="cyclePlainMetric"
      >
        {{ plainMetricText }}
      </button>

      <button
        v-else
        class="status-btn tabular-nums hide-narrow"
        title="点击跳转到指定行 (Ctrl+G)"
        @click.stop="uiStore.openPalette('goto_line')"
      >
        <template v-if="doc.selectionCount > 1">{{ doc.selectionCount }} 处光标 · </template>
        第 {{ doc.cursorLine }} 行，第 {{ doc.cursorColumn }} 列
      </button>

      <!-- 语言/格式入口（窄窗下始终保留）：提供“切换语法”和“另存为其他格式…” -->
      <div class="popover-anchor">
        <button
          class="status-btn format-btn"
          :class="{ active: uiStore.languageMenuOpen }"
          title="切换语法高亮或另存为其他格式"
          @click.stop="toggleLanguageMenu"
        >
          <span>{{ getLanguageLabel(doc.languageId) }}</span>
          <Icon name="chevron-down" :size="10" class="chev-muted" />
        </button>

        <Transition name="glass-pop-up">
          <div v-if="uiStore.languageMenuOpen" class="glass-popover status-popover lang-popover" @click.stop>
            <button class="enc-row" @click="openLanguagePicker">
              <span>切换语法高亮…</span>
            </button>
            <button class="enc-row" @click="triggerSaveAsOtherFormat">
              <span>另存为其他格式…</span>
            </button>
            <div class="popover-footnote">切换语法不更改磁盘文件后缀</div>
          </div>
        </Transition>
      </div>

      <!-- 编码与换行 -->
      <div class="popover-anchor hide-xs">
        <button
          class="status-btn"
          :class="{ active: uiStore.encodingPopoverOpen }"
          title="切换编码与换行符"
          @click.stop="toggleEncodingPopover"
        >
          <span>{{ encodingLabel }}</span>
          <span v-if="!isPlain || doc.lineEnding === 'crlf'" class="eol-tag">{{
            lineEndingLabel
          }}</span>
        </button>

        <Transition name="glass-pop-up">
          <div
            v-if="uiStore.encodingPopoverOpen"
            class="glass-popover status-popover encoding-popover"
            @click.stop
          >
            <div class="enc-section">换行符</div>
            <div class="enc-eol-row">
              <button
                class="enc-pill"
                :class="{ active: doc.lineEnding === 'lf' }"
                @click="applyLineEnding('lf')"
              >
                LF (macOS / Linux)
              </button>
              <button
                class="enc-pill"
                :class="{ active: doc.lineEnding === 'crlf' }"
                @click="applyLineEnding('crlf')"
              >
                CRLF (Windows)
              </button>
            </div>

            <div class="enc-divider" />
            <div class="enc-section">保存编码转换</div>
            <button
              v-for="opt in ENCODING_OPTIONS"
              :key="opt.value"
              class="enc-row"
              @click="applyEncoding(opt.value)"
            >
              <span>{{ opt.label }}</span>
              <Icon v-if="doc.encoding === opt.value" name="check" :size="12" class="enc-check" />
            </button>

            <template v-if="doc.boundPath">
              <div class="enc-divider" />
              <div class="enc-section">按编码重新打开</div>
              <div class="reopen-grid">
                <button
                  v-for="opt in ENCODING_OPTIONS.slice(0, 5)"
                  :key="'reopen-' + opt.value"
                  class="enc-pill"
                  @click="reopenWithEncoding(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>
            </template>
          </div>
        </Transition>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.statusbar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--statusbar-height);
  padding: 0 12px;
  background: var(--bg-statusbar);
  border-top: 1px solid var(--border-hairline);
  font-size: var(--font-size-caption, 11px);
  color: var(--text-secondary);
  flex-shrink: 0;
  z-index: 25;
}

.status-left,
.status-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.status-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--radius-sm, 6px);
  font-size: var(--font-size-caption, 11px);
  color: var(--text-secondary);
  transition: background-color 120ms ease, color 120ms ease, transform 110ms var(--ease-apple-out);
  white-space: nowrap;
}

.status-btn:hover,
.status-btn.active {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.status-btn:active {
  transform: scale(0.97);
}

.status-settings-btn {
  position: relative;
  width: 24px;
  height: 24px;
  padding: 0;
  justify-content: center;
  flex-shrink: 0;
  color: var(--text-primary);
  opacity: 0.78;
}

.status-settings-btn:hover {
  opacity: 1;
}

.update-dot {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 1.5px var(--bg-statusbar);
}

.settings-gear-icon {
  transition: transform 220ms var(--ease-apple-out);
}

.status-settings-btn:hover .settings-gear-icon {
  transform: rotate(35deg);
}

.status-divider {
  width: 1px;
  height: 12px;
  background: var(--border-hairline);
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .settings-gear-icon {
    transition: none;
  }

  .status-settings-btn:hover .settings-gear-icon {
    transform: none;
  }
}

.status-metric {
  color: var(--text-secondary);
}

.folder-name {
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chev-muted {
  color: var(--text-muted);
}

.status-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--text-muted);
  white-space: nowrap;
}

.status-state.saving {
  color: var(--accent);
}

.status-error {
  color: var(--danger);
  background: var(--danger-soft);
  font-weight: 500;
}

.eol-tag {
  margin-left: 4px;
}

.popover-anchor {
  position: relative;
}

.status-popover {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  padding: 6px;
  border-radius: var(--radius-panel, 12px);
  transform-origin: bottom right;
  z-index: 170;
}

.lang-popover {
  width: 188px;
}

.encoding-popover {
  width: 228px;
  padding: 8px;
}

.popover-footnote {
  margin-top: 4px;
  padding: 4px 8px 2px;
  border-top: 1px solid var(--border-hairline);
  font-size: 10.5px;
  color: var(--text-muted);
}

.enc-section {
  padding: 2px 6px 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
}

.enc-eol-row,
.reopen-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 0 4px 4px;
}

.enc-pill {
  padding: 4px 8px;
  border-radius: var(--radius-item, 8px);
  font-size: 11.5px;
  border: 1px solid var(--border-control);
  background: var(--bg-control);
  color: var(--text-primary);
  transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
}

.enc-pill.active,
.enc-pill:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.enc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 5px 8px;
  border-radius: var(--radius-item, 8px);
  font-size: 12px;
  color: var(--text-primary);
  text-align: left;
  transition: background-color 110ms ease, color 110ms ease;
}

.enc-row:hover {
  background: var(--accent);
  color: var(--text-on-accent);
}

.enc-row:hover .enc-check {
  color: var(--text-on-accent);
}

.enc-check {
  color: var(--accent);
}

.enc-divider {
  height: 1px;
  margin: 6px 4px;
  background: var(--border-hairline);
}

@media (max-width: 680px) {
  .hide-narrow {
    display: none;
  }
}

@media (max-width: 480px) {
  .hide-xs {
    display: none;
  }
}
</style>
