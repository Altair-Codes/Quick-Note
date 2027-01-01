<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon, { type IconName } from './Icon.vue'
import {
  SPRING_PRESETS,
  isSpringSettled,
  prefersReducedMotion,
  stepSpring,
  type SpringState,
} from '../utils/spring'

export interface SegmentedOption {
  value: string
  label: string
  icon?: string
  count?: number
  title?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: SegmentedOption[]
    size?: 'sm' | 'md'
    block?: boolean
  }>(),
  {
    size: 'md',
    block: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

// 统一引用单源三档弹簧预设（gentle：分段胶囊滑块）
const SEGMENT_SPRING = SPRING_PRESETS.gentle

const trackRef = ref<HTMLElement | null>(null)
const buttonRefs = new Map<string, HTMLButtonElement>()

const thumbX = ref(0)
const thumbW = ref(0)
const thumbReady = ref(false)

let springX: SpringState = { value: 0, velocity: 0 }
let springW: SpringState = { value: 0, velocity: 0 }
let targetX = 0
let targetW = 0
let rafId: number | null = null
let lastTs: number | null = null
let resizeObserver: ResizeObserver | null = null

function setButtonRef(value: string, el: unknown): void {
  if (el instanceof HTMLButtonElement) {
    buttonRefs.set(value, el)
  } else {
    buttonRefs.delete(value)
  }
}

function stopAnimation(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  lastTs = null
}

function measureActiveTarget(): { x: number; w: number } | null {
  const btn = buttonRefs.get(props.modelValue)
  if (!btn) return null
  return {
    x: btn.offsetLeft,
    w: btn.offsetWidth,
  }
}

function snapThumb(x: number, w: number): void {
  stopAnimation()
  targetX = x
  targetW = w
  springX = { value: x, velocity: 0 }
  springW = { value: w, velocity: 0 }
  thumbX.value = x
  thumbW.value = w
  thumbReady.value = w > 0
}

function tickSpring(ts: number): void {
  if (lastTs === null) {
    lastTs = ts
    rafId = requestAnimationFrame(tickSpring)
    return
  }

  const dt = Math.max(0.001, (ts - lastTs) / 1000)
  lastTs = ts

  springX = stepSpring(springX, targetX, dt, SEGMENT_SPRING)
  springW = stepSpring(springW, targetW, dt, SEGMENT_SPRING)

  const settledX = isSpringSettled(springX, targetX, 0.25)
  const settledW = isSpringSettled(springW, targetW, 0.25)

  if (settledX && settledW) {
    springX = { value: targetX, velocity: 0 }
    springW = { value: targetW, velocity: 0 }
    thumbX.value = targetX
    thumbW.value = targetW
    rafId = null
    lastTs = null
    return
  }

  thumbX.value = springX.value
  thumbW.value = Math.max(0, springW.value)
  rafId = requestAnimationFrame(tickSpring)
}

function syncThumb(immediate: boolean): void {
  const rect = measureActiveTarget()
  if (!rect || rect.w <= 0) return

  if (immediate || !thumbReady.value || prefersReducedMotion()) {
    snapThumb(rect.x, rect.w)
    return
  }

  // 不重置当前速度，保证连续点击时滑块半路平滑掉头
  targetX = rect.x
  targetW = rect.w
  if (rafId === null) {
    lastTs = null
    rafId = requestAnimationFrame(tickSpring)
  }
}

function selectOption(value: string): void {
  if (value !== props.modelValue) {
    emit('update:modelValue', value)
  }
}

function handleKeydown(ev: KeyboardEvent, idx: number): void {
  const len = props.options.length
  if (len <= 1) return

  let nextIdx = -1
  if (ev.key === 'ArrowRight') {
    nextIdx = (idx + 1) % len
  } else if (ev.key === 'ArrowLeft') {
    nextIdx = (idx - 1 + len) % len
  } else if (ev.key === 'Home') {
    nextIdx = 0
  } else if (ev.key === 'End') {
    nextIdx = len - 1
  }

  if (nextIdx >= 0) {
    ev.preventDefault()
    const nextOpt = props.options[nextIdx]
    if (nextOpt) {
      selectOption(nextOpt.value)
      buttonRefs.get(nextOpt.value)?.focus()
    }
  }
}

watch(
  () => props.modelValue,
  () => {
    void nextTick(() => syncThumb(false))
  },
)

watch(
  () => props.options.map((o) => `${o.value}:${o.label}:${o.count ?? ''}`).join('|'),
  () => {
    void nextTick(() => syncThumb(!thumbReady.value))
  },
)

onMounted(() => {
  void nextTick(() => syncThumb(true))
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncThumb(true)
    })
    resizeObserver.observe(trackRef.value)
  }
})

onBeforeUnmount(() => {
  stopAnimation()
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
})
</script>

<template>
  <div
    ref="trackRef"
    class="spring-seg"
    :class="[`is-${size}`, { 'is-block': block }]"
    role="tablist"
  >
    <div
      v-show="thumbReady"
      class="spring-seg-thumb"
      aria-hidden="true"
      :style="{
        width: `${thumbW}px`,
        transform: `translate3d(${thumbX}px, 0, 0)`,
      }"
    />

    <button
      v-for="(opt, idx) in options"
      :key="opt.value"
      :ref="(el) => setButtonRef(opt.value, el)"
      type="button"
      role="tab"
      class="spring-seg-item"
      :class="{ 'is-active': opt.value === modelValue }"
      :aria-selected="opt.value === modelValue"
      :tabindex="opt.value === modelValue ? 0 : -1"
      :title="opt.title ?? opt.label"
      @click="selectOption(opt.value)"
      @keydown="handleKeydown($event, idx)"
    >
      <Icon
        v-if="opt.icon"
        :name="opt.icon as IconName"
        :size="size === 'sm' ? 13 : 14"
        class="spring-seg-icon"
      />
      <span class="spring-seg-label">{{ opt.label }}</span>
      <span
        v-if="typeof opt.count === 'number' && opt.count > 0"
        class="spring-seg-count tabular-nums"
      >
        {{ opt.count }}
      </span>
    </button>
  </div>
</template>

<style scoped>
.spring-seg {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 2.5px;
  border-radius: var(--radius-pill);
  background: var(--bg-hover);
  border: 1px solid var(--border-hairline);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.045);
  max-width: 100%;
  min-width: 0;
}

.spring-seg.is-block {
  display: flex;
  width: 100%;
}

.spring-seg-thumb {
  position: absolute;
  top: 2.5px;
  bottom: 2.5px;
  left: 0;
  border-radius: var(--radius-pill);
  background-color: var(--glass-capsule-bg);
  background-image: var(--glass-capsule-sheen);
  border: var(--glass-capsule-border-width, 1px) solid var(--glass-capsule-border);
  box-shadow:
    inset 0 0 0 var(--glass-capsule-border-width, 1px) var(--glass-capsule-rim),
    inset 0 1px 0 var(--glass-capsule-highlight),
    0 2px 6px rgba(0, 0, 0, 0.09);
  pointer-events: none;
  will-change: transform, width;
}

@media (prefers-reduced-transparency: reduce) {
  .spring-seg-thumb {
    background-image: none;
    background-color: var(--glass-capsule-solid, var(--bg-elevated));
    border-color: var(--border-control);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.09);
  }
}

.spring-seg-item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  font-size: var(--font-size-body, 13px);
  font-weight: 500;
  color: var(--text-secondary);
  white-space: nowrap;
  min-width: 0;
  transition: color 150ms ease;
}

.spring-seg.is-sm .spring-seg-item {
  height: 23px;
  padding: 0 8px;
  font-size: var(--font-size-caption, 11px);
  gap: 3px;
}

.spring-seg.is-block .spring-seg-item {
  flex: 1 1 0;
  padding: 0 6px;
}

.spring-seg-item:hover {
  color: var(--text-primary);
}

.spring-seg-item.is-active {
  color: var(--text-primary);
}

.spring-seg-item:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--accent-soft);
}

.spring-seg-icon {
  flex-shrink: 0;
  opacity: 0.86;
}

.spring-seg-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.spring-seg-count {
  color: var(--text-muted);
  font-size: var(--font-size-caption, 11px);
  line-height: 1;
  font-weight: 600;
}

.spring-seg-item.is-active .spring-seg-count {
  color: var(--accent);
}
</style>
