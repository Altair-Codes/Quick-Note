<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import FolderPopover from './FolderPopover.vue'
import { useDocumentsStore, basenameOf, dirnameOf } from '../stores/documents'
import { useWorkspaceStore } from '../stores/workspace'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { executeCommand } from '../commands/registry'
import { getLanguageLabel, isPlainTextLanguage } from '../editor/languages'
import type { EncodingSpec, LineEnding } from '../types/models'

const docsStore = useDocumentsStore()
const workspace = useWorkspaceStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()

const doc = computed(() => docsStore.activeDoc)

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

const encodingLabel = computed(() => {
  const enc = doc.value?.encoding ?? 'utf8'
  return ENCODING_OPTIONS.find((e) => e.value === enc)?.label ?? 'UTF-8'
})

const lineEndingLabel = computed(() => (doc.value?.lineEnding === 'crlf' ? 'CRLF' : 'LF'))

const isPlain = computed(() => (doc.value ? isPlainTextLanguage(doc.value.languageId) : true))

const statusDisplay = computed<{ kind: 'saved' | 'draft' | 'saving' | 'error' | 'idle'; text: string }>(() => {
  const d = doc.value
  if (!d) return { kind: 'idle', text: '' }
  if (d.saveStatus === 'saving') return { kind: 'saving', text: '正在保存…' }
  if (d.saveStatus === 'error') return { kind: 'error', text: '保存失败' }
  if (d.boundPath && !docsStore.isDirty(d)) return { kind: 'saved', text: '已保存' }
  if (d.saveStatus === 'draft_saved') return { kind: 'draft', text: '草稿已保留' }
  if (docsStore.isDirty(d)) {
    return settingsStore.settings.keepDrafts
      ? { kind: 'draft', text: '草稿已保留' }
      : { kind: 'idle', text: '未保存' }
  }
  return { kind: 'idle', text: '' }
})

function toggleFolderPopover(): void {
  const next = !uiStore.folderPopoverOpen
  uiStore.closePopovers()
  uiStore.folderPopoverOpen = next
}

function toggleEncodingPopover(): void {
  const next = !uiStore.encodingPopoverOpen
  uiStore.closePopovers()
  uiStore.encodingPopoverOpen = next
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
    <FolderPopover v-if="uiStore.folderPopoverOpen" />

    <!-- 左侧：Git 分支 / 目标目录选择器 + 实时保存状态 -->
    <div class="status-left">
      <button
        v-if="workspace.gitBranch"
        class="status-btn git-chip"
        title="点击与 Git HEAD 对比当前文档差异"
        @click.stop="executeCommand('diff.compareGitHead')"
      >
        <Icon name="git-branch" :size="13" />
        <span>{{ workspace.gitBranch }}</span>
      </button>

      <button
        v-if="doc"
        class="status-btn folder-btn"
        :class="{ active: uiStore.folderPopoverOpen }"
        :title="doc.boundPath ? '查看文件位置' : '选择本篇保存目录'"
        @click.stop="toggleFolderPopover"
      >
        <Icon name="folder" :size="14" class="folder-accent" />
        <span class="folder-name">{{ targetFolderLabel }}</span>
        <Icon name="chevron-down" :size="11" class="chev-muted" />
      </button>

      <span v-if="statusDisplay.text" class="status-sep" />

      <button
        v-if="statusDisplay.kind === 'error'"
        class="status-btn status-error"
        :title="doc?.saveError || '点击查看保存错误并重试'"
        @click.stop="openErrorRecovery"
      >
        <Icon name="warning" :size="13" />
        <span>{{ statusDisplay.text }}</span>
      </button>
      <span v-else-if="statusDisplay.text" class="status-state" :class="statusDisplay.kind">
        <Icon
          v-if="statusDisplay.kind === 'saved' || statusDisplay.kind === 'draft'"
          name="check"
          :size="12"
        />
        <span>{{ statusDisplay.text }}</span>
      </span>
    </div>

    <!-- 右侧：行列跳转 / 书签 / 语言 / 编码与换行 -->
    <div v-if="doc" class="status-right">
      <button
        v-if="doc.bookmarks.length > 0"
        class="status-btn hide-narrow"
        title="点击跳转到下一个书签 (F2)"
        @click.stop="executeCommand('nav.nextBookmark')"
      >
        书签 {{ doc.bookmarks.length }}
      </button>

      <button
        v-if="doc.selectionCount > 1"
        class="status-btn hide-narrow"
        title="当前多光标数量"
      >
        {{ doc.selectionCount }} 处光标
      </button>

      <button
        class="status-btn hide-narrow"
        title="点击跳转到指定行 (Ctrl+G)"
        @click.stop="uiStore.openPalette('goto_line')"
      >
        第 {{ doc.cursorLine }} 行 第 {{ doc.cursorColumn }} 列
      </button>

      <button
        class="status-btn"
        title="点击切换语法高亮"
        @click.stop="uiStore.openPalette('language')"
      >
        {{ getLanguageLabel(doc.languageId) }}
      </button>

      <div class="encoding-anchor">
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

        <div v-if="uiStore.encodingPopoverOpen" class="encoding-popover" @click.stop>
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
            <Icon v-if="doc.encoding === opt.value" name="check" :size="13" class="enc-check" />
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
  font-size: 12px;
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

.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-secondary);
}

.status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 12px;
  color: var(--text-secondary);
  transition: background-color 0.1s ease, color 0.1s ease;
}

.status-btn:hover,
.status-btn.active {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.folder-accent {
  color: var(--accent);
}

.folder-name {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chev-muted {
  color: var(--text-muted);
}

.status-sep {
  width: 1px;
  height: 12px;
  background: var(--border-hairline);
}

.status-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--text-secondary);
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
  margin-left: 6px;
}

.encoding-anchor {
  position: relative;
}

.encoding-popover {
  position: absolute;
  right: 0;
  bottom: 30px;
  width: 224px;
  padding: 8px;
  border-radius: 12px;
  background: var(--bg-popover);
  border: 1px solid var(--border-popover);
  box-shadow: var(--shadow-popover);
  backdrop-filter: blur(20px);
  z-index: 170;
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
  border-radius: 6px;
  font-size: 11.5px;
  border: 1px solid var(--border-control);
  background: var(--bg-control);
  color: var(--text-primary);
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
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-primary);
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

@media (max-width: 640px) {
  .hide-narrow {
    display: none;
  }
}
</style>
