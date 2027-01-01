<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '../Icon.vue'
import RenameInput from './RenameInput.vue'
import { fileBadgeSpec } from '../../editor/languages'
import { formatMiddleEllipsisFilename } from '../../editor/formats'
import {
  SPRING_PRESETS,
  isSpringSettled,
  prefersReducedMotion,
  stepSpring,
  type SpringState,
} from '../../utils/spring'
import type { EditorDocument } from '../../types/models'

const props = defineProps<{
  docs: EditorDocument[]
  activeDocId: string | null
  selectedTabIds: string[]
  renamingDocId: string | null
  renameDraft: string
  isMac: boolean
  newDocShortcut: string
  dirtyMap: Record<string, boolean>
}>()

const emit = defineEmits<{
  (e: 'tab-click', ev: MouseEvent, docId: string): void
  (e: 'start-rename', doc: EditorDocument): void
  (e: 'update:renameDraft', value: string): void
  (e: 'commit-rename'): void
  (e: 'cancel-rename'): void
  (e: 'open-menu', ev: MouseEvent, docId: string): void
  (e: 'close-tab', docId: string): void
  (e: 'new-doc'): void
  (e: 'reorder-tabs', fromIndex: number, toIndex: number): void
  (e: 'split-selected'): void
  (e: 'close-selected'): void
  (e: 'clear-selection'): void
}>()

const hasMultiSelection = computed(() => props.selectedTabIds.length > 1)

// 拖拽重排状态（支持邻近标签弹簧让位与落点指示）
const dragFromIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)

// 激活标签 FLIP / 物理弹簧滑动指示器
const trackRef = ref<HTMLElement | null>(null)
const tabRefs = new Map<string, HTMLElement>()
const indicatorX = ref(0)
const indicatorW = ref(0)
const indicatorReady = ref(false)

let springX: SpringState = { value: 0, velocity: 0 }
let springW: SpringState = { value: 0, velocity: 0 }
let targetX = 0
let targetW = 0
let rafId: number | null = null
let lastTs: number | null = null
let resizeObserver: ResizeObserver | null = null

function setTabRef(docId: string, el: unknown): void {
  if (el instanceof HTMLElement) {
    tabRefs.set(docId, el)
  } else {
    tabRefs.delete(docId)
  }
}

function stopIndicatorSpring(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  lastTs = null
}

function measureActiveTab(): { x: number; w: number } | null {
  if (!props.activeDocId) return null
  const el = tabRefs.get(props.activeDocId)
  if (!el || el.offsetWidth <= 0) return null
  return {
    x: el.offsetLeft,
    w: el.offsetWidth,
  }
}

function snapIndicator(x: number, w: number): void {
  stopIndicatorSpring()
  targetX = x
  targetW = w
  springX = { value: x, velocity: 0 }
  springW = { value: w, velocity: 0 }
  indicatorX.value = x
  indicatorW.value = w
  indicatorReady.value = w > 0
}

function tickIndicator(ts: number): void {
  if (lastTs === null) {
    lastTs = ts
    rafId = requestAnimationFrame(tickIndicator)
    return
  }

  const dt = Math.max(0.001, (ts - lastTs) / 1000)
  lastTs = ts

  const params = SPRING_PRESETS.gentle
  springX = stepSpring(springX, targetX, dt, params)
  springW = stepSpring(springW, targetW, dt, params)

  const settledX = isSpringSettled(springX, targetX, 0.25)
  const settledW = isSpringSettled(springW, targetW, 0.25)

  if (settledX && settledW) {
    springX = { value: targetX, velocity: 0 }
    springW = { value: targetW, velocity: 0 }
    indicatorX.value = targetX
    indicatorW.value = targetW
    rafId = null
    lastTs = null
    return
  }

  indicatorX.value = springX.value
  indicatorW.value = Math.max(0, springW.value)
  rafId = requestAnimationFrame(tickIndicator)
}

function syncIndicator(immediate: boolean): void {
  const rect = measureActiveTab()
  if (!rect) {
    indicatorReady.value = false
    return
  }

  if (immediate || !indicatorReady.value || prefersReducedMotion()) {
    snapIndicator(rect.x, rect.w)
    return
  }

  // 继承当前速度实现快速连切标签半路自然掉头
  targetX = rect.x
  targetW = rect.w
  if (rafId === null) {
    lastTs = null
    rafId = requestAnimationFrame(tickIndicator)
  }
}

function scrollActiveIntoView(): void {
  if (!props.activeDocId) return
  const el = tabRefs.get(props.activeDocId)
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }
}

function tabDisplayLabel(title: string): string {
  return formatMiddleEllipsisFilename(title, 22)
}

function onDragStart(ev: DragEvent, idx: number): void {
  dragFromIndex.value = idx
  dragOverIndex.value = idx
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('text/plain', String(idx))
  }
}

function onDragEnter(idx: number): void {
  if (dragFromIndex.value !== null && dragOverIndex.value !== idx) {
    dragOverIndex.value = idx
  }
}

function onDragOver(ev: DragEvent, idx: number): void {
  ev.preventDefault()
  if (ev.dataTransfer) {
    ev.dataTransfer.dropEffect = 'move'
  }
  if (dragFromIndex.value !== null && dragOverIndex.value !== idx) {
    dragOverIndex.value = idx
  }
}

function onDropTab(targetIdx: number): void {
  const from = dragFromIndex.value
  dragFromIndex.value = null
  dragOverIndex.value = null
  if (from !== null && from !== targetIdx) {
    emit('reorder-tabs', from, targetIdx)
    void nextTick(() => syncIndicator(false))
  }
}

function onDragEnd(): void {
  dragFromIndex.value = null
  dragOverIndex.value = null
}

function dragYieldDirection(idx: number): 'left' | 'right' | null {
  const from = dragFromIndex.value
  const over = dragOverIndex.value
  if (from === null || over === null || from === over) return null
  if (from < over && idx > from && idx <= over) return 'left'
  if (from > over && idx >= over && idx < from) return 'right'
  return null
}

function dropEdgeSide(idx: number): 'before' | 'after' | null {
  const from = dragFromIndex.value
  const over = dragOverIndex.value
  if (from === null || over === null || from === over || idx !== over) return null
  return from > over ? 'before' : 'after'
}

watch(
  () => props.activeDocId,
  () => {
    void nextTick(() => {
      syncIndicator(false)
      scrollActiveIntoView()
    })
  },
)

watch(
  () =>
    props.docs
      .map((d) => `${d.docId}:${d.title}:${d.pinned ? 1 : 0}:${props.dirtyMap[d.docId] ? 1 : 0}`)
      .join('|'),
  () => {
    void nextTick(() => syncIndicator(!indicatorReady.value))
  },
)

watch(
  () => props.renamingDocId,
  () => {
    void nextTick(() => syncIndicator(false))
  },
)

onMounted(() => {
  void nextTick(() => syncIndicator(true))
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncIndicator(true)
    })
    resizeObserver.observe(trackRef.value)
  }
})

onBeforeUnmount(() => {
  stopIndicatorSpring()
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
})
</script>

<template>
  <div class="tabs-strip" role="tablist">
    <div ref="trackRef" class="tabs-track">
      <!-- 激活标签 FLIP 物理弹簧滑动胶囊指示器 -->
      <div
        v-show="indicatorReady"
        class="tab-active-indicator"
        aria-hidden="true"
        :style="{
          width: `${indicatorW}px`,
          transform: `translate3d(${indicatorX}px, 0, 0)`,
        }"
      />

      <TransitionGroup
        name="tab-collapse"
        @after-enter="syncIndicator(false)"
        @after-leave="syncIndicator(false)"
      >
        <div
          v-for="(doc, idx) in docs"
          :key="doc.docId"
          :ref="(el) => setTabRef(doc.docId, el)"
          role="tab"
          :aria-selected="doc.docId === activeDocId"
          class="tab-item"
          :class="{
            active: doc.docId === activeDocId,
            multiSelected: selectedTabIds.includes(doc.docId),
            pinned: doc.pinned,
            'is-dragging': dragFromIndex === idx,
            'yield-left': dragYieldDirection(idx) === 'left',
            'yield-right': dragYieldDirection(idx) === 'right',
            'drop-before': dropEdgeSide(idx) === 'before',
            'drop-after': dropEdgeSide(idx) === 'after',
          }"
          :title="`${doc.boundPath || doc.title}（${isMac ? '⌘' : 'Ctrl'}+点击可多选标签）`"
          draggable="true"
          @click.stop="emit('tab-click', $event, doc.docId)"
          @dblclick.stop="emit('start-rename', doc)"
          @contextmenu="emit('open-menu', $event, doc.docId)"
          @dragstart="onDragStart($event, idx)"
          @dragenter.prevent="onDragEnter(idx)"
          @dragover="onDragOver($event, idx)"
          @drop.prevent="onDropTab(idx)"
          @dragend="onDragEnd"
        >
          <span
            v-if="fileBadgeSpec(doc.title).text"
            class="file-badge"
            :style="{ color: fileBadgeSpec(doc.title).color }"
          >
            {{ fileBadgeSpec(doc.title).text }}
          </span>
          <Icon v-else name="file" :size="13" class="tab-file-icon" />

          <RenameInput
            v-if="renamingDocId === doc.docId"
            :model-value="renameDraft"
            variant="tab"
            @update:model-value="emit('update:renameDraft', $event)"
            @commit="emit('commit-rename')"
            @cancel="emit('cancel-rename')"
          />
          <span v-else class="tab-label">{{ tabDisplayLabel(doc.title) }}</span>

          <span v-if="doc.pinned" class="pin-mark" title="已固定">
            <Icon name="pin" :size="11" />
          </span>
          <span v-if="dirtyMap[doc.docId]" class="dirty-dot" title="未保存改动" />
          <button
            class="tab-close-btn"
            title="关闭标签"
            aria-label="关闭标签"
            @click.stop="emit('close-tab', doc.docId)"
          >
            <Icon name="close" :size="11" />
          </button>
        </div>
      </TransitionGroup>
    </div>

    <button
      class="icon-btn capsule-btn tab-add-btn glass-capsule"
      :title="newDocShortcut ? `新建文档 (${newDocShortcut})` : '新建文档'"
      aria-label="新建文档"
      @click.stop="emit('new-doc')"
    >
      <Icon name="plus" :size="14" />
    </button>

    <!-- 标签多选批处理工具条 -->
    <Transition name="glass-pop">
      <div v-if="hasMultiSelection" class="multi-tab-bar glass-capsule" @click.stop>
        <span class="multi-count tabular-nums">已选 {{ selectedTabIds.length }}</span>
        <button class="multi-pill" @click="emit('split-selected')">分栏对照</button>
        <button class="multi-pill danger" @click="emit('close-selected')">关闭所选</button>
        <button class="multi-pill" @click="emit('clear-selection')">取消</button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.tabs-strip {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  max-width: 100%;
  height: 100%;
  overflow-x: auto;
  padding: 0 4px;
  scrollbar-width: none;
}

.tabs-strip::-webkit-scrollbar {
  display: none;
}

.tabs-track {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  flex-shrink: 0;
}

/* 激活标签滑动胶囊：由 SPRING_PRESETS.gentle 物理弹簧驱动 */
.tab-active-indicator {
  position: absolute;
  top: 1px;
  bottom: 1px;
  left: 0;
  border-radius: var(--radius-pill, 999px);
  background-color: var(--glass-capsule-bg);
  background-image: var(--glass-capsule-sheen);
  border: var(--glass-capsule-border-width, 1px) solid var(--glass-capsule-border);
  box-shadow:
    inset 0 0 0 var(--glass-capsule-border-width, 1px) var(--glass-capsule-rim),
    inset 0 1px 0 var(--glass-capsule-highlight),
    var(--glass-capsule-shadow);
  backdrop-filter: var(--glass-capsule-filter);
  -webkit-backdrop-filter: var(--glass-capsule-filter);
  pointer-events: none;
  z-index: 0;
  will-change: transform, width;
}

.tab-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px 0 11px;
  border-radius: var(--radius-pill, 999px);
  font-size: var(--font-size-body, 13px);
  color: var(--text-secondary);
  cursor: pointer;
  max-width: 204px;
  min-width: 82px;
  flex-shrink: 0;
  border: 1px solid transparent;
  transition:
    background-color 150ms var(--ease-apple-out),
    color 150ms var(--ease-apple-out),
    border-color 150ms var(--ease-apple-out),
    opacity 150ms ease,
    transform 260ms cubic-bezier(0.22, 1.24, 0.36, 1);
}

.tab-item:hover:not(.active) {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.tab-item.active {
  color: var(--text-primary);
  font-weight: 500;
}

.tab-item.multiSelected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

/* 拖拽重排：原标签轻浮半透 + 邻近标签弹簧让位 + 插入落点指示线 */
.tab-item.is-dragging {
  opacity: 0.48;
  transform: scale(0.95);
}

.tab-item.yield-left {
  transform: translate3d(-8px, 0, 0);
}

.tab-item.yield-right {
  transform: translate3d(8px, 0, 0);
}

.tab-item.drop-before::before,
.tab-item.drop-after::after {
  content: '';
  position: absolute;
  top: 5px;
  bottom: 5px;
  width: 2.5px;
  border-radius: var(--radius-pill, 999px);
  background: var(--accent);
  pointer-events: none;
}

.tab-item.drop-before::before {
  left: -3px;
}

.tab-item.drop-after::after {
  right: -3px;
}

/* 标签新建与关闭平滑宽度收缩 + FLIP 位移 */
.tab-collapse-enter-active {
  transition:
    opacity 180ms var(--ease-apple-out),
    max-width 220ms var(--ease-apple-out),
    min-width 220ms var(--ease-apple-out),
    padding 220ms var(--ease-apple-out),
    transform 220ms var(--ease-apple-out);
  overflow: hidden;
}

.tab-collapse-leave-active {
  transition:
    opacity 140ms ease-in,
    max-width 190ms var(--ease-apple-out),
    min-width 190ms var(--ease-apple-out),
    padding 190ms var(--ease-apple-out),
    transform 180ms var(--ease-apple-out);
  overflow: hidden;
  pointer-events: none;
}

.tab-collapse-enter-from,
.tab-collapse-leave-to {
  opacity: 0;
  max-width: 0;
  min-width: 0;
  padding-left: 0;
  padding-right: 0;
  transform: scale(0.92);
}

.tab-collapse-move {
  transition: transform 240ms cubic-bezier(0.22, 1.18, 0.36, 1);
}

.capsule-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-pill, 999px);
  flex-shrink: 0;
}

.tab-add-btn {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
}

.multi-tab-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  margin-left: 4px;
  padding: 0 8px;
  border-radius: var(--radius-pill, 999px);
  flex-shrink: 0;
}

.multi-count {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
  padding: 0 3px;
}

.multi-pill {
  padding: 2px 8px;
  border-radius: var(--radius-pill, 999px);
  font-size: var(--font-size-caption, 11px);
  color: var(--text-primary);
  transition: background-color 120ms ease;
}

.multi-pill:hover {
  background: var(--bg-hover);
}

.multi-pill.danger {
  color: var(--danger);
}

.file-badge {
  font-size: var(--font-size-caption, 11px);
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
  border-radius: var(--radius-pill, 999px);
  color: var(--text-muted);
  opacity: 0;
  transition: opacity 120ms ease, background-color 120ms ease, color 120ms ease;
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

@media (prefers-reduced-motion: reduce) {
  .tab-item,
  .tab-collapse-enter-active,
  .tab-collapse-leave-active,
  .tab-collapse-move {
    transition: none;
  }

  .tab-item.yield-left,
  .tab-item.yield-right,
  .tab-item.is-dragging {
    transform: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .tab-active-indicator {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-image: none;
    background-color: var(--glass-capsule-solid, var(--bg-card));
    border-color: var(--border-control);
    box-shadow: var(--glass-capsule-shadow);
  }
}
</style>
