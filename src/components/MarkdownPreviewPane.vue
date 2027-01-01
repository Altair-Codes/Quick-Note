<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { openUrl } from '@tauri-apps/plugin-opener'
import Icon from './Icon.vue'
import SpringSegmentedControl, { type SegmentedOption } from './SpringSegmentedControl.vue'
import {
  extractMarkdownRelativeImagePaths,
  renderMarkdownToSafeHtml,
} from '../editor/markdown'
import { ipc } from '../ipc/bridge'
import {
  buildAnchorPoints,
  clampNumber,
  computeSyncedScrollTop,
  mapLineToPreviewY,
  mapPreviewYToLine,
  type AnchorPoint,
  type MarkdownScrollSnapshot,
  type SourceLineAnchor,
} from '../editor/markdown-scroll-sync'

const props = defineProps<{
  docId: string
  boundPath?: string | null
  content: string
  title: string
  mode: 'split' | 'preview'
}>()

const emit = defineEmits<{
  (e: 'update:mode', mode: 'split' | 'preview'): void
  (e: 'close'): void
  (e: 'scroll-interact'): void
  (e: 'scroll-sync', snapshot: MarkdownScrollSnapshot): void
  (e: 'ready'): void
}>()

const modeOptions: SegmentedOption[] = [
  { value: 'split', label: '分栏对照' },
  { value: 'preview', label: '仅预览' },
]

const localImageUrls = ref<Record<string, string>>({})
const loadedCache = new Map<string, string>()
let imageLoadSeq = 0

function clearAllBlobUrls(): void {
  for (const url of loadedCache.values()) {
    URL.revokeObjectURL(url)
  }
  loadedCache.clear()
  localImageUrls.value = {}
}

async function syncLocalMarkdownImages(): Promise<void> {
  const seq = ++imageLoadSeq
  const boundPath = props.boundPath?.trim()
  const relPaths = extractMarkdownRelativeImagePaths(props.content)

  if (!boundPath || relPaths.length === 0) {
    if (loadedCache.size > 0) {
      clearAllBlobUrls()
    }
    return
  }

  const wantedKeys = new Set<string>()
  for (const rel of relPaths) {
    wantedKeys.add(`${boundPath}\0${rel}`)
  }

  // 释放已不再被引用的旧 Blob URL，防止内存泄漏
  for (const [cacheKey, url] of Array.from(loadedCache.entries())) {
    if (!wantedKeys.has(cacheKey)) {
      URL.revokeObjectURL(url)
      loadedCache.delete(cacheKey)
    }
  }

  const nextMap: Record<string, string> = {}
  const toFetch: string[] = []
  for (const rel of relPaths) {
    const cacheKey = `${boundPath}\0${rel}`
    const cached = loadedCache.get(cacheKey)
    if (cached) {
      nextMap[rel] = cached
    } else {
      toFetch.push(rel)
    }
  }

  if (toFetch.length === 0) {
    localImageUrls.value = nextMap
    return
  }

  await Promise.all(
    toFetch.map(async (rel) => {
      try {
        const asset = await ipc.readMarkdownRelativeImage(boundPath, rel)
        if (seq !== imageLoadSeq) return
        const bytes = new Uint8Array(asset.bytes)
        const blob = new Blob([bytes], { type: asset.mimeType })
        const url = URL.createObjectURL(blob)
        const cacheKey = `${boundPath}\0${rel}`
        const prev = loadedCache.get(cacheKey)
        if (prev) URL.revokeObjectURL(prev)
        loadedCache.set(cacheKey, url)
        nextMap[rel] = url
      } catch {
        // 不存在、超出文档目录或非合法图片时保持安全占位胶囊
      }
    }),
  )

  if (seq !== imageLoadSeq) return
  localImageUrls.value = nextMap
  invalidateAnchorCache()
}

const renderedHtml = computed(() =>
  renderMarkdownToSafeHtml(props.content, {
    includeSourceLines: true,
    resolvedLocalImages: localImageUrls.value,
  }),
)
const totalLines = computed(() => {
  if (!props.content) return 1
  return props.content.replace(/\r\n?/g, '\n').split('\n').length
})
const isEmpty = computed(() => props.content.trim().length === 0)

const scrollContainerRef = ref<HTMLElement | null>(null)
const resetTimers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>()
let cachedAnchorPoints: AnchorPoint[] | null = null
let scrollSyncRafId: number | null = null
let resizeObserver: ResizeObserver | null = null

function invalidateAnchorCache(): void {
  cachedAnchorPoints = null
}

function ensureAnchorPoints(): AnchorPoint[] {
  if (cachedAnchorPoints) return cachedAnchorPoints
  const scrollEl = scrollContainerRef.value
  if (!scrollEl) return [{ line: 1, y: 0 }]

  const containerRect = scrollEl.getBoundingClientRect()
  const baseOffset = scrollEl.scrollTop - containerRect.top
  const nodes = scrollEl.querySelectorAll<HTMLElement>('[data-source-line]')
  const anchors: SourceLineAnchor[] = []

  for (const el of nodes) {
    // 跳过包含更细粒度行号子元素的容器（如 ul / ol / .md-table-wrap / blockquote）
    if (el.querySelector('[data-source-line]')) continue
    const startLine = Number(el.dataset.sourceLine)
    if (!Number.isFinite(startLine) || startLine < 1) continue
    const endLineRaw = Number(el.dataset.sourceLineEnd)
    const endLine =
      Number.isFinite(endLineRaw) && endLineRaw >= startLine ? endLineRaw : startLine
    const rect = el.getBoundingClientRect()
    anchors.push({
      startLine,
      endLine,
      top: rect.top + baseOffset,
      bottom: rect.bottom + baseOffset,
    })
  }

  cachedAnchorPoints = buildAnchorPoints(anchors, totalLines.value, scrollEl.scrollHeight)
  return cachedAnchorPoints
}

function onUserInteract(): void {
  emit('scroll-interact')
}

function onPreviewScroll(): void {
  if (props.mode !== 'split') return
  if (scrollSyncRafId !== null) return
  scrollSyncRafId = requestAnimationFrame(() => {
    scrollSyncRafId = null
    const scrollEl = scrollContainerRef.value
    if (!scrollEl || props.mode !== 'split') return
    const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight)
    const atTop = scrollEl.scrollTop <= 1
    const atBottom = maxScroll > 0 && scrollEl.scrollTop >= maxScroll - 1
    const progress = maxScroll > 0 ? clampNumber(scrollEl.scrollTop / maxScroll, 0, 1) : 0
    const focalDocY = scrollEl.scrollTop + progress * scrollEl.clientHeight
    const focalLine = mapPreviewYToLine(focalDocY, ensureAnchorPoints())
    emit('scroll-sync', {
      docId: props.docId,
      focalLine,
      progress,
      atTop,
      atBottom,
      totalLines: totalLines.value,
    })
  })
}

function syncToSnapshot(snapshot: MarkdownScrollSnapshot): void {
  if (snapshot.docId !== props.docId) return
  const scrollEl = scrollContainerRef.value
  if (!scrollEl) return
  const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight)
  const targetDocY = mapLineToPreviewY(snapshot.focalLine, ensureAnchorPoints())
  const targetTop = computeSyncedScrollTop({
    atTop: snapshot.atTop,
    atBottom: snapshot.atBottom,
    progress: snapshot.progress,
    targetDocY,
    targetViewportHeight: scrollEl.clientHeight,
    targetMaxScroll: maxScroll,
  })
  if (Math.abs(scrollEl.scrollTop - targetTop) >= 0.5) {
    scrollEl.scrollTop = targetTop
  }
}

watch(
  [() => props.boundPath, () => props.content],
  () => {
    void syncLocalMarkdownImages()
  },
  { immediate: true },
)

watch(
  [renderedHtml, () => props.docId, () => props.mode],
  async ([, nextDocId, nextMode], [, prevDocId, prevMode]) => {
    invalidateAnchorCache()
    if (nextMode === 'split' && (nextDocId !== prevDocId || prevMode !== 'split')) {
      await nextTick()
      requestAnimationFrame(() => {
        invalidateAnchorCache()
        emit('ready')
      })
    }
  },
)

onMounted(async () => {
  if (typeof ResizeObserver !== 'undefined' && scrollContainerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      invalidateAnchorCache()
    })
    resizeObserver.observe(scrollContainerRef.value)
  }
  await nextTick()
  if (props.mode === 'split') {
    requestAnimationFrame(() => {
      invalidateAnchorCache()
      emit('ready')
    })
  }
})

function onModeChange(next: string): void {
  if (next === 'split' || next === 'preview') {
    emit('update:mode', next)
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  return false
}

async function handleBodyClick(ev: MouseEvent): Promise<void> {
  const target = ev.target as HTMLElement | null
  if (!target) return

  // 1. 代码块一键复制
  const copyBtn = target.closest<HTMLButtonElement>('.md-code-copy')
  if (copyBtn) {
    ev.preventDefault()
    const codeText =
      copyBtn.dataset.code ??
      copyBtn.closest('.md-code-block')?.querySelector('code')?.textContent ??
      ''
    const ok = await copyTextSafe(codeText)
    if (ok) {
      copyBtn.textContent = '已复制'
      copyBtn.classList.add('is-copied')
      const prevTimer = resetTimers.get(copyBtn)
      if (prevTimer) clearTimeout(prevTimer)
      const timer = setTimeout(() => {
        copyBtn.textContent = '复制'
        copyBtn.classList.remove('is-copied')
        resetTimers.delete(copyBtn)
      }, 1500)
      resetTimers.set(copyBtn, timer)
    }
    return
  }

  // 2. 安全外链处理（优先 Tauri opener，非桌面预览环境降级复制链接）
  const link = target.closest<HTMLAnchorElement>('a.md-link')
  if (link) {
    ev.preventDefault()
    const href = link.getAttribute('data-href') ?? link.getAttribute('href') ?? ''
    if (!href) return
    if (/^(https?:\/\/|mailto:)/i.test(href)) {
      try {
        await openUrl(href)
      } catch {
        await copyTextSafe(href)
      }
    }
  }
}

onBeforeUnmount(() => {
  if (scrollSyncRafId !== null) {
    cancelAnimationFrame(scrollSyncRafId)
    scrollSyncRafId = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  for (const timer of resetTimers.values()) {
    clearTimeout(timer)
  }
  resetTimers.clear()
  clearAllBlobUrls()
})

defineExpose({
  syncToSnapshot,
  invalidateAnchorCache,
})
</script>

<template>
  <section class="md-preview-pane" aria-label="Markdown 实时预览">
    <header class="md-preview-toolbar">
      <div class="md-preview-meta">
        <Icon name="preview" :size="14" class="md-preview-icon" />
        <span class="md-preview-badge">预览</span>
        <span class="md-preview-title" :title="title">{{ title }}</span>
      </div>

      <div class="md-preview-actions">
        <SpringSegmentedControl
          :model-value="mode"
          :options="modeOptions"
          size="sm"
          @update:model-value="onModeChange"
        />
        <button
          type="button"
          class="icon-btn md-close-btn"
          title="关闭 Markdown 预览"
          aria-label="关闭 Markdown 预览"
          @click="emit('close')"
        >
          <Icon name="close" :size="14" />
        </button>
      </div>
    </header>

    <div
      ref="scrollContainerRef"
      class="md-preview-scroll"
      tabindex="-1"
      @click="handleBodyClick"
      @wheel.passive="onUserInteract"
      @pointerdown.passive="onUserInteract"
      @touchstart.passive="onUserInteract"
      @keydown.passive="onUserInteract"
      @scroll.passive="onPreviewScroll"
    >
      <div v-if="isEmpty" class="md-preview-empty">
        <Icon name="preview" :size="22" class="md-empty-icon" />
        <p class="md-empty-title">暂无预览内容</p>
        <p class="md-empty-hint">输入 Markdown 标题、列表、表格或代码块，此处将实时离线渲染。</p>
      </div>

      <article v-else class="md-preview-body" v-html="renderedHtml" />
    </div>
  </section>
</template>

<style scoped>
.md-preview-pane {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
  border-left: 1px solid var(--border-hairline);
  overflow: hidden;
}

.md-preview-toolbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 38px;
  padding: 0 10px 0 14px;
  background-color: var(--glass-capsule-bg);
  background-image: var(--glass-capsule-sheen);
  backdrop-filter: var(--glass-capsule-filter);
  -webkit-backdrop-filter: var(--glass-capsule-filter);
  border-bottom: 1px solid var(--border-hairline);
}

.md-preview-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.md-preview-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.md-preview-badge {
  font-size: var(--font-size-caption, 11px);
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.02em;
  flex-shrink: 0;
}

.md-preview-title {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.md-preview-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.md-close-btn {
  width: 26px;
  height: 26px;
}

.md-preview-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-top: 38px;
  user-select: text;
  -webkit-user-select: text;
  outline: none;
}

.md-preview-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  text-align: center;
  color: var(--text-muted);
}

.md-empty-icon {
  opacity: 0.45;
  margin-bottom: 2px;
}

.md-empty-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.md-empty-hint {
  margin: 0;
  font-size: 12px;
  max-width: 300px;
  line-height: 1.55;
}

.md-preview-body {
  max-width: 72ch;
  margin: 0 auto;
  padding: 26px 32px 68px;
  color: var(--text-primary);
  font-size: 15px;
  line-height: 1.75;
  word-wrap: break-word;
}

.md-preview-body :deep(h1),
.md-preview-body :deep(h2),
.md-preview-body :deep(h3),
.md-preview-body :deep(h4),
.md-preview-body :deep(h5),
.md-preview-body :deep(h6) {
  margin: 1.45em 0 0.6em;
  font-weight: 650;
  line-height: 1.32;
  color: var(--text-primary);
  letter-spacing: -0.015em;
}

.md-preview-body :deep(h1:first-child),
.md-preview-body :deep(h2:first-child),
.md-preview-body :deep(h3:first-child) {
  margin-top: 0;
}

.md-preview-body :deep(h1) {
  font-size: 1.75em;
  padding-bottom: 0.3em;
  border-bottom: 1px solid var(--border-hairline);
}

.md-preview-body :deep(h2) {
  font-size: 1.38em;
  padding-bottom: 0.24em;
  border-bottom: 1px solid var(--border-hairline);
}

.md-preview-body :deep(h3) {
  font-size: 1.16em;
}

.md-preview-body :deep(h4) {
  font-size: 1.04em;
}

.md-preview-body :deep(h5),
.md-preview-body :deep(h6) {
  font-size: 0.94em;
  color: var(--text-secondary);
}

.md-preview-body :deep(p) {
  margin: 0.78em 0;
}

.md-preview-body :deep(a.md-link) {
  color: var(--accent);
  text-decoration: underline;
  text-decoration-color: var(--accent-soft);
  text-underline-offset: 3px;
  cursor: pointer;
  transition: text-decoration-color 140ms ease;
}

.md-preview-body :deep(a.md-link:hover) {
  text-decoration-color: var(--accent);
}

.md-preview-body :deep(.md-blocked-link) {
  color: var(--text-muted);
  text-decoration: line-through;
}

.md-preview-body :deep(.md-image-figure) {
  margin: 0.9em 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.md-preview-body :deep(.md-local-image) {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: var(--radius-item, 8px);
  border: 1px solid var(--border-hairline);
  background: var(--bg-surface);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
}

.md-preview-body :deep(.md-image-caption) {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
}

.md-preview-body :deep(.md-image-placeholder) {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-badge);
  color: var(--text-secondary);
  font-size: 12.5px;
  border: 1px solid var(--border-hairline);
}

.md-preview-body :deep(.md-inline-code) {
  font-family: var(--font-mono);
  font-size: 0.88em;
  padding: 0.14em 0.42em;
  border-radius: 5px;
  background: var(--bg-badge);
  color: var(--text-primary);
}

.md-preview-body :deep(.md-code-block) {
  margin: 1.15em 0;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-hairline);
  background: var(--bg-surface, var(--bg-sidebar));
  overflow: hidden;
}

.md-preview-body :deep(.md-code-header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-hairline);
  background: var(--bg-hover);
}

.md-preview-body :deep(.md-code-lang) {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: lowercase;
}

.md-preview-body :deep(.md-code-copy) {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  background: var(--bg-control);
  border: 1px solid var(--border-control);
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease,
    transform 120ms var(--ease-apple-out);
}

.md-preview-body :deep(.md-code-copy:hover) {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.md-preview-body :deep(.md-code-copy:active) {
  transform: scale(0.96);
}

.md-preview-body :deep(.md-code-copy.is-copied) {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-soft);
}

.md-preview-body :deep(.md-code-block pre) {
  margin: 0;
  padding: 13px 15px;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.62;
  color: var(--text-primary);
}

.md-preview-body :deep(blockquote) {
  margin: 1em 0;
  padding: 8px 16px;
  border-left: 3px solid var(--accent);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--accent-soft);
  color: var(--text-secondary);
}

.md-preview-body :deep(blockquote > p:first-child) {
  margin-top: 0;
}

.md-preview-body :deep(blockquote > p:last-child) {
  margin-bottom: 0;
}

.md-preview-body :deep(ul),
.md-preview-body :deep(ol) {
  margin: 0.75em 0;
  padding-left: 1.6em;
}

.md-preview-body :deep(li) {
  margin: 0.28em 0;
}

.md-preview-body :deep(ul.md-task-list) {
  list-style: none;
  padding-left: 0.35em;
}

.md-preview-body :deep(.md-task-item) {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.md-preview-body :deep(.md-task-item input[type="checkbox"]) {
  margin-top: 5px;
  accent-color: var(--accent);
  flex-shrink: 0;
}

.md-preview-body :deep(.md-task-item.is-checked > span) {
  color: var(--text-muted);
  text-decoration: line-through;
}

.md-preview-body :deep(hr) {
  border: none;
  border-top: 1px solid var(--border-hairline);
  margin: 1.6em 0;
}

.md-preview-body :deep(.md-table-wrap) {
  margin: 1.15em 0;
  overflow-x: auto;
  border-radius: var(--radius-item);
  border: 1px solid var(--border-hairline);
}

.md-preview-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 13.5px;
}

.md-preview-body :deep(th),
.md-preview-body :deep(td) {
  padding: 8px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border-hairline);
}

.md-preview-body :deep(th) {
  font-weight: 600;
  white-space: nowrap;
  background: var(--bg-hover);
  color: var(--text-primary);
}

.md-preview-body :deep(tr:last-child td) {
  border-bottom: none;
}

.md-preview-body :deep(tbody tr:nth-child(even)) {
  background: rgba(128, 138, 152, 0.04);
}

@media (prefers-reduced-transparency: reduce) {
  .md-preview-toolbar {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-image: none;
    background-color: var(--glass-capsule-solid, var(--bg-elevated));
  }
}
</style>
