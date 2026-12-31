<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useUiStore, type PeekLocationItem } from '../stores/ui'
import { useDocumentsStore } from '../stores/documents'
import {
  focusActiveEditor,
  incrementalFindInFocusedEditor,
  revealLineInFocusedEditor,
} from '../editor/monaco-adapter'
import { macroRecording, recordJumpLocation, toggleMacroRecording } from '../editor/pro-editing'

const uiStore = useUiStore()
const docsStore = useDocumentsStore()

const incQuery = ref('')
const incInputRef = ref<HTMLInputElement | null>(null)
const incNotFound = ref(false)

watch(
  () => uiStore.incrementalFindOpen,
  (open) => {
    if (open) {
      incQuery.value = ''
      incNotFound.value = false
      void nextTick(() => incInputRef.value?.focus())
    }
  },
)

function onIncInput(): void {
  if (!incQuery.value) {
    incNotFound.value = false
    return
  }
  incNotFound.value = !incrementalFindInFocusedEditor(incQuery.value, false)
}

function onIncKeydown(ev: KeyboardEvent): void {
  if (ev.isComposing || ev.keyCode === 229) return
  if (ev.key === 'Escape') {
    ev.preventDefault()
    uiStore.incrementalFindOpen = false
    focusActiveEditor()
  } else if (ev.key === 'Enter') {
    ev.preventDefault()
    incNotFound.value = !incrementalFindInFocusedEditor(incQuery.value, ev.shiftKey)
  }
}

async function jumpToPeekItem(item: PeekLocationItem): Promise<void> {
  if (docsStore.activeDoc) {
    recordJumpLocation({
      docId: docsStore.activeDoc.docId,
      boundPath: docsStore.activeDoc.boundPath,
      lineNumber: docsStore.activeDoc.cursorLine,
      column: docsStore.activeDoc.cursorColumn,
    })
  }
  uiStore.peekPanel = null
  if (item.path && item.path !== docsStore.activeDoc?.boundPath) {
    await docsStore.openFileFromPath(item.path, {
      lineNumber: item.lineNumber,
      column: item.column,
    })
  }
  void nextTick(() => revealLineInFocusedEditor(item.lineNumber, item.column))
}
</script>

<template>
  <!-- 增量查找悬浮条 (⌘I / Ctrl+I) -->
  <Transition name="glass-pop-up">
    <div v-if="uiStore.incrementalFindOpen" class="inc-find-bar glass-popover">
      <span class="inc-label">增量查找</span>
      <input
        ref="incInputRef"
        v-model="incQuery"
        type="text"
        class="inc-input"
        :class="{ miss: incNotFound }"
        placeholder="输入即刻定位（Enter 下一个 / Shift+Enter 上一个 / Esc 退出）"
        @input="onIncInput"
        @keydown="onIncKeydown"
      />
      <button class="btn-quiet" @click="uiStore.incrementalFindOpen = false; focusActiveEditor()">
        关闭
      </button>
    </div>
  </Transition>

  <!-- 定义侧览与项目引用浮窗 (F12 / ⇧F12) -->
  <Transition name="glass-pop-up">
    <div v-if="uiStore.peekPanel" class="peek-drawer glass-popover">
      <div class="peek-header">
        <span class="peek-title tabular-nums">
          {{ uiStore.peekPanel.title }}（{{ uiStore.peekPanel.items.length }} 处）
        </span>
        <button class="btn-quiet" @click="uiStore.peekPanel = null; focusActiveEditor()">关闭</button>
      </div>
      <div class="peek-list">
        <button
          v-for="(item, idx) in uiStore.peekPanel.items"
          :key="item.path + ':' + item.lineNumber + ':' + idx"
          class="peek-row"
          @click="jumpToPeekItem(item)"
        >
          <div class="peek-loc">
            <span v-if="item.isDefinition" class="def-pill">定义</span>
            <strong>{{ item.relativePath }}</strong>
            <span class="peek-ln tabular-nums">:{{ item.lineNumber }}</span>
            <span class="peek-detail">{{ item.detail }}</span>
          </div>
          <div v-if="item.lineText" class="peek-code">{{ item.lineText }}</div>
        </button>
      </div>
    </div>
  </Transition>

  <!-- 宏录制状态徽标 -->
  <Transition name="glass-pop-up">
    <button
      v-if="macroRecording"
      class="macro-rec-pill glass-capsule"
      title="点击或按 Ctrl+Q 结束宏录制"
      @click="toggleMacroRecording(); docsStore.showToast('宏录制已结束')"
    >
      <span class="rec-dot" />
      正在录制宏（点击结束）
    </button>
  </Transition>
</template>

<style scoped>
.inc-find-bar {
  position: fixed;
  left: 0;
  right: 0;
  margin: 0 auto;
  bottom: calc(var(--statusbar-height, 26px) + 14px);
  width: fit-content;
  max-width: calc(100vw - 32px);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  border-radius: var(--radius-panel, 12px);
  transform-origin: bottom center;
  z-index: 260;
}

.inc-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
  white-space: nowrap;
}

.inc-input {
  width: min(310px, calc(100vw - 180px));
  height: 26px;
  border-radius: 7px;
}

.inc-input.miss {
  border-color: var(--danger);
}

.peek-drawer {
  position: fixed;
  right: 16px;
  bottom: calc(var(--statusbar-height, 26px) + 14px);
  width: min(560px, calc(100vw - 32px));
  max-height: 300px;
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-shell, 14px);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-dialog);
  transform-origin: bottom right;
  z-index: 280;
  overflow: hidden;
}

.peek-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-hairline);
}

.peek-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.peek-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
}

.peek-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 6px 9px;
  border-radius: var(--radius-item, 8px);
  text-align: left;
  color: var(--text-primary);
  transition:
    background-color 110ms ease,
    transform 100ms cubic-bezier(0.22, 1, 0.36, 1);
}

.peek-row:hover {
  background: var(--bg-hover);
}

.peek-row:active {
  transform: scale(0.99);
}

.peek-loc {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.def-pill {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
}

.peek-ln,
.peek-detail {
  color: var(--text-muted);
  font-size: 11px;
}

.peek-code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.macro-rec-pill {
  position: fixed;
  left: 16px;
  bottom: calc(var(--statusbar-height, 26px) + 14px);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 12px;
  border-radius: var(--radius-pill, 999px);
  border-color: var(--danger);
  color: var(--danger);
  font-size: 11.5px;
  font-weight: 600;
  transform-origin: bottom left;
  transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease;
  z-index: 290;
}

.macro-rec-pill:active {
  transform: scale(0.96);
}

.rec-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
  animation: rec-pulse 1.5s ease-in-out infinite;
}

@keyframes rec-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.86);
  }
}

@media (prefers-reduced-motion: reduce) {
  .peek-row,
  .macro-rec-pill {
    transition: none;
  }
  .peek-row:active,
  .macro-rec-pill:active {
    transform: none;
  }
  .rec-dot {
    animation: none;
  }
}
</style>
