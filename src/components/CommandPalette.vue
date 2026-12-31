<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useUiStore } from '../stores/ui'
import { useSettingsStore } from '../stores/settings'
import { useDocumentsStore } from '../stores/documents'
import { useWorkspaceStore } from '../stores/workspace'
import { executeCommand, searchCommands } from '../commands/registry'
import { buildEffectiveBindings, formatShortcutLabel } from '../commands/keymap'
import { SUPPORTED_LANGUAGES } from '../editor/languages'
import { fuzzyMatchScore, toPinyinInitials } from '../commands/pinyin'
import {
  focusActiveEditor,
  insertTextAtFocusedEditor,
  revealLineInFocusedEditor,
} from '../editor/monaco-adapter'
import { clipboardHistory, recordJumpLocation } from '../editor/pro-editing'
import { ipc } from '../ipc/bridge'
import type { DocumentSymbol, FuzzyFileMatch } from '../types/models'

const uiStore = useUiStore()
const settingsStore = useSettingsStore()
const docsStore = useDocumentsStore()
const workspace = useWorkspaceStore()

const inputRef = ref<HTMLInputElement | null>(null)
const query = ref('')
const selectedIndex = ref(0)
const projectMatches = ref<FuzzyFileMatch[]>([])
const fileSymbols = ref<DocumentSymbol[]>([])
const projectSymbols = ref<DocumentSymbol[]>([])

const placeholderText = computed(() => {
  switch (uiStore.paletteMode) {
    case 'commands':
      return '输入命令名称、英文或拼音首字母（例如：换行 / wrap / fl）…'
    case 'quick_open':
      return workspace.roots.length > 0
        ? '输入文件名快速跳转（已打开标签与工作区全部根目录）…'
        : '输入已打开标签名称快速切换…'
    case 'goto_line':
      return '输入行号或 行:列 后回车（例如 42 或 42:8）…'
    case 'language':
      return '选择当前文档的语法高亮模式…'
    case 'file_symbols':
      return '输入当前文件函数、类型或标题名快速跳转…'
    case 'project_symbols':
      return '输入工作区任意符号名跨文件跳转…'
    case 'paste_history':
      return '筛选并选择历史剪贴板条目粘贴到当前光标…'
    default:
      return ''
  }
})

interface PaletteRow {
  key: string
  title: string
  subtitle?: string
  shortcut?: string
  run: () => unknown
}

const effectiveBindings = computed(() =>
  buildEffectiveBindings(settingsStore.settings.keymapOverrides),
)

function shortcutFor(cmdId: string): string {
  const b = effectiveBindings.value.find((x) => x.commandId === cmdId)
  return b ? formatShortcutLabel(b.steps, settingsStore.isMac) : ''
}

const rows = computed<PaletteRow[]>(() => {
  const mode = uiStore.paletteMode
  const q = query.value.trim()

  if (mode === 'commands') {
    return searchCommands(query.value, settingsStore.isMac).map((item) => ({
      key: item.command.id,
      title: `${item.command.category}：${item.command.titleZh}`,
      subtitle: item.command.titleEn,
      shortcut: shortcutFor(item.command.id) || item.shortcutLabel,
      run: () => executeCommand(item.command.id),
    }))
  }

  if (mode === 'language') {
    return SUPPORTED_LANGUAGES.map((lang) => ({
      lang,
      score: q
        ? fuzzyMatchScore(q, [lang.label, lang.id, toPinyinInitials(lang.label), ...lang.extensions])
        : 0,
    }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map(({ lang }) => ({
        key: lang.id,
        title: lang.label,
        subtitle: lang.id,
        shortcut: docsStore.activeDoc?.languageId === lang.id ? '当前' : '',
        run: () => {
          if (docsStore.activeDoc) {
            docsStore.setDocumentLanguage(docsStore.activeDoc.docId, lang.id)
          }
        },
      }))
  }

  if (mode === 'file_symbols') {
    return fileSymbols.value
      .map((sym) => ({
        sym,
        score: q ? fuzzyMatchScore(q, [sym.name, sym.detail]) : 0,
      }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map(({ sym }) => ({
        key: `fsym:${sym.lineNumber}:${sym.name}`,
        title: sym.name,
        subtitle: `${sym.detail} · 第 ${sym.lineNumber} 行`,
        shortcut: `:${sym.lineNumber}`,
        run: () => {
          if (docsStore.activeDoc) {
            recordJumpLocation({
              docId: docsStore.activeDoc.docId,
              boundPath: docsStore.activeDoc.boundPath,
              lineNumber: docsStore.activeDoc.cursorLine,
              column: docsStore.activeDoc.cursorColumn,
            })
          }
          revealLineInFocusedEditor(sym.lineNumber, sym.column)
        },
      }))
  }

  if (mode === 'project_symbols') {
    return projectSymbols.value.map((sym) => ({
      key: `psym:${sym.path}:${sym.lineNumber}:${sym.name}`,
      title: sym.name,
      subtitle: `${sym.detail} · ${sym.relativePath}:${sym.lineNumber}`,
      run: async () => {
        if (docsStore.activeDoc) {
          recordJumpLocation({
            docId: docsStore.activeDoc.docId,
            boundPath: docsStore.activeDoc.boundPath,
            lineNumber: docsStore.activeDoc.cursorLine,
            column: docsStore.activeDoc.cursorColumn,
          })
        }
        await docsStore.openFileFromPath(sym.path, {
          lineNumber: sym.lineNumber,
          column: sym.column,
        })
        void nextTick(() => revealLineInFocusedEditor(sym.lineNumber, sym.column))
      },
    }))
  }

  if (mode === 'paste_history') {
    return clipboardHistory.value
      .filter((c) => !q || c.text.toLowerCase().includes(q.toLowerCase()))
      .map((entry, idx) => ({
        key: entry.id,
        title: entry.preview,
        subtitle: `${entry.text.length} 字符`,
        shortcut: `#${idx + 1}`,
        run: () => {
          insertTextAtFocusedEditor(entry.text)
        },
      }))
  }

  if (mode === 'quick_open') {
    const openRows: PaletteRow[] = docsStore.docs
      .map((d) => ({
        doc: d,
        score: q ? fuzzyMatchScore(q, [d.title, d.boundPath ?? '']) : 100,
      }))
      .filter((x) => x.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map(({ doc }) => ({
        key: `tab:${doc.docId}`,
        title: doc.title,
        subtitle: doc.boundPath ?? '已打开标签',
        shortcut: '已打开',
        run: () => {
          docsStore.activateDocument(doc.docId)
        },
      }))

    const openPaths = new Set(docsStore.docs.map((d) => d.boundPath).filter(Boolean))
    const fileRows: PaletteRow[] = projectMatches.value
      .filter((m) => !openPaths.has(m.path))
      .map((m) => ({
        key: `file:${m.path}`,
        title: m.name,
        subtitle: m.relativePath,
        run: async () => {
          await docsStore.openFileFromPath(m.path)
        },
      }))

    return [...openRows, ...fileRows]
  }

  return []
})

let asyncQueryTimer: ReturnType<typeof setTimeout> | null = null

function refreshAsyncPaletteData(): void {
  const mode = uiStore.paletteMode
  if (asyncQueryTimer) clearTimeout(asyncQueryTimer)

  if (mode === 'quick_open') {
    if (workspace.roots.length === 0) {
      projectMatches.value = []
      return
    }
    const roots = [...workspace.roots]
    const q = query.value
    asyncQueryTimer = setTimeout(async () => {
      try {
        projectMatches.value = await ipc.fuzzyFindWorkspaceFiles(
          roots,
          q,
          80,
          settingsStore.settings.excludePatterns,
        )
      } catch {
        projectMatches.value = []
      }
    }, 70)
  } else if (mode === 'project_symbols') {
    if (workspace.roots.length === 0) {
      projectSymbols.value = []
      return
    }
    const roots = [...workspace.roots]
    const q = query.value
    asyncQueryTimer = setTimeout(async () => {
      try {
        projectSymbols.value = await ipc.indexProjectSymbols(
          roots,
          q,
          120,
          settingsStore.settings.excludePatterns,
        )
      } catch {
        projectSymbols.value = []
      }
    }, 90)
  }
}

async function loadFileSymbols(): Promise<void> {
  const doc = docsStore.activeDoc
  if (!doc) {
    fileSymbols.value = []
    return
  }
  try {
    fileSymbols.value = await ipc.extractDocumentSymbols(
      doc.content,
      doc.languageId,
      doc.boundPath ?? doc.title,
    )
  } catch {
    fileSymbols.value = []
  }
}

watch(
  () => uiStore.paletteMode,
  (mode) => {
    query.value = ''
    selectedIndex.value = 0
    projectMatches.value = []
    projectSymbols.value = []
    fileSymbols.value = []
    if (mode) {
      if (mode === 'file_symbols') void loadFileSymbols()
      if (mode === 'quick_open' || mode === 'project_symbols') refreshAsyncPaletteData()
      void nextTick(() => inputRef.value?.focus())
    }
  },
)

watch(query, () => {
  selectedIndex.value = 0
  if (uiStore.paletteMode === 'quick_open' || uiStore.paletteMode === 'project_symbols') {
    refreshAsyncPaletteData()
  }
})

function closeAndRefocus(): void {
  uiStore.closePalette()
  void nextTick(() => focusActiveEditor())
}

async function confirmCurrent(): Promise<void> {
  if (uiStore.paletteMode === 'goto_line') {
    const raw = query.value.trim()
    const match = raw.match(/^(\d+)(?::(\d+))?$/)
    if (match) {
      const line = parseInt(match[1], 10)
      const col = match[2] ? parseInt(match[2], 10) : 1
      uiStore.closePalette()
      void nextTick(() => revealLineInFocusedEditor(line, col))
    }
    return
  }

  const row = rows.value[selectedIndex.value]
  if (!row) return
  uiStore.closePalette()
  await row.run()
  void nextTick(() => focusActiveEditor())
}

function onKeydown(ev: KeyboardEvent): void {
  if (ev.isComposing || ev.keyCode === 229) return
  if (ev.key === 'Escape') {
    ev.preventDefault()
    closeAndRefocus()
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault()
    if (rows.value.length > 0) {
      selectedIndex.value = (selectedIndex.value + 1) % rows.value.length
    }
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault()
    if (rows.value.length > 0) {
      selectedIndex.value = (selectedIndex.value - 1 + rows.value.length) % rows.value.length
    }
  } else if (ev.key === 'Enter') {
    ev.preventDefault()
    void confirmCurrent()
  }
}
</script>

<template>
  <Transition name="glass-modal">
    <div v-if="uiStore.paletteMode" class="palette-backdrop" @mousedown.self="closeAndRefocus">
      <div class="palette-box glass-popover">
        <div class="palette-input-wrap">
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            class="palette-input"
            :placeholder="placeholderText"
            @keydown="onKeydown"
          />
        </div>

        <div v-if="uiStore.paletteMode === 'language'" class="palette-mode-hint">
          仅切换当前编辑器语法高亮，不修改磁盘文件后缀；更改文件类型请使用「另存为其他格式…」。
        </div>

        <div v-if="uiStore.paletteMode !== 'goto_line'" class="palette-list">
          <button
            v-for="(row, idx) in rows"
            :key="row.key"
            class="palette-row"
            :class="{ selected: idx === selectedIndex }"
            @mouseenter="selectedIndex = idx"
            @click="selectedIndex = idx; confirmCurrent()"
          >
            <div class="palette-row-main">
              <span class="palette-title">{{ row.title }}</span>
              <span v-if="row.subtitle" class="palette-sub">{{ row.subtitle }}</span>
            </div>
            <span v-if="row.shortcut" class="palette-kbd tabular-nums">{{ row.shortcut }}</span>
          </button>

          <div v-if="rows.length === 0" class="palette-empty">
            {{
              uiStore.paletteMode === 'paste_history'
                ? '暂无历史剪贴板记录（在编辑区复制或剪切后会自动记录）'
                : '未找到匹配项'
            }}
          </div>
        </div>

        <div v-else class="goto-hint">输入目标行号后按回车跳转，按 Esc 返回编辑区</div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.palette-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 66px;
  z-index: 300;
}

.palette-box {
  width: min(580px, calc(100vw - 32px));
  border-radius: var(--radius-shell, 14px);
  backdrop-filter: blur(var(--glass-blur, 22px)) saturate(var(--glass-saturate, 185%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 22px)) saturate(var(--glass-saturate, 185%));
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-dialog);
  overflow: hidden;
  transform-origin: top center;
}

.palette-input-wrap {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-hairline);
}

.palette-input {
  width: 100%;
  height: 32px;
  font-size: 13.5px;
  border: none;
  background: transparent;
  padding: 0 4px;
}

.palette-input:focus {
  box-shadow: none;
}

.palette-mode-hint {
  padding: 6px 14px;
  font-size: 11.5px;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border-bottom: 1px solid var(--border-hairline);
}

.palette-list {
  max-height: 350px;
  overflow-y: auto;
  padding: 6px;
}

.palette-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius-item, 8px);
  text-align: left;
  color: var(--text-primary);
  transition:
    background-color 110ms ease,
    color 110ms ease,
    transform 100ms cubic-bezier(0.22, 1, 0.36, 1);
}

.palette-row:active {
  transform: scale(0.99);
}

@media (prefers-reduced-motion: reduce) {
  .palette-row {
    transition: none;
  }
  .palette-row:active {
    transform: none;
  }
}

.palette-row.selected {
  background: var(--accent);
  color: var(--text-on-accent);
}

.palette-row-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.palette-title {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.palette-sub {
  font-size: 11px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.palette-row.selected .palette-sub {
  color: rgba(255, 255, 255, 0.8);
}

.palette-kbd {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--bg-badge);
  color: var(--text-secondary);
  flex-shrink: 0;
}

.palette-row.selected .palette-kbd {
  background: rgba(255, 255, 255, 0.22);
  color: #ffffff;
}

.palette-empty,
.goto-hint {
  padding: 14px 16px;
  font-size: 12px;
  color: var(--text-muted);
}
</style>
