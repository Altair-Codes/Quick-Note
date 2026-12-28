<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ipc, parseIpcError } from '../ipc/bridge'
import type { EditorDocument, LargeFileMatch } from '../types/models'

const props = defineProps<{
  doc: EditorDocument
}>()

const emit = defineEmits<{
  (e: 'open-full-mode', path: string): void
}>()

const CHUNK_SIZE = 256 * 1024
const currentOffset = ref(0)
const endOffset = ref(0)
const totalBytes = ref(props.doc.largeFileTotalBytes)
const chunkText = ref('')
const loading = ref(false)
const error = ref<string | null>(null)

const searchQuery = ref('')
const searching = ref(false)
const matches = ref<LargeFileMatch[]>([])

const totalMb = computed(() => (totalBytes.value / (1024 * 1024)).toFixed(2))
const progressPct = computed(() =>
  totalBytes.value > 0 ? Math.min(100, Math.round((endOffset.value / totalBytes.value) * 100)) : 100,
)

async function loadChunk(offset: number): Promise<void> {
  if (!props.doc.boundPath) return
  loading.value = true
  error.value = null
  try {
    const res = await ipc.readLargeFileChunk(props.doc.boundPath, Math.max(0, offset), CHUNK_SIZE)
    currentOffset.value = res.startOffset
    endOffset.value = res.endOffset
    totalBytes.value = res.totalBytes
    chunkText.value = res.text
  } catch (err) {
    error.value = parseIpcError(err).message
  } finally {
    loading.value = false
  }
}

async function runStreamSearch(): Promise<void> {
  if (!props.doc.boundPath || !searchQuery.value.trim()) {
    matches.value = []
    return
  }
  searching.value = true
  try {
    matches.value = await ipc.searchLargeFile(props.doc.boundPath, searchQuery.value, false, 100)
  } catch (err) {
    error.value = parseIpcError(err).message
  } finally {
    searching.value = false
  }
}

function prevChunk(): void {
  void loadChunk(Math.max(0, currentOffset.value - CHUNK_SIZE))
}

function nextChunk(): void {
  if (endOffset.value < totalBytes.value) {
    void loadChunk(endOffset.value)
  }
}

onMounted(() => void loadChunk(0))
watch(
  () => props.doc.boundPath,
  () => {
    matches.value = []
    void loadChunk(0)
  },
)
</script>

<template>
  <div class="large-viewer">
    <div class="large-banner">
      <div class="large-info">
        <strong>分块只读预览模式</strong>
        <span>
          {{ doc.largeFileReason || `文件大小 ${totalMb} MB` }}（当前进度 {{ progressPct }}%，严禁截断保存）
        </span>
      </div>
      <div class="large-actions">
        <button class="btn-quiet" :disabled="currentOffset === 0 || loading" @click="prevChunk">
          上一块
        </button>
        <button class="btn-quiet" :disabled="endOffset >= totalBytes || loading" @click="nextChunk">
          下一块
        </button>
        <button
          v-if="doc.boundPath"
          class="btn-primary"
          @click="emit('open-full-mode', doc.boundPath)"
        >
          以完整编辑模式打开
        </button>
      </div>
    </div>

    <div class="large-search-bar">
      <input
        v-model="searchQuery"
        type="search"
        placeholder="流式检索整份大文件（按回车）…"
        @keydown.enter.prevent="runStreamSearch"
      />
      <button class="btn-quiet" :disabled="searching" @click="runStreamSearch">
        {{ searching ? '检索中…' : '查找' }}
      </button>
      <span v-if="matches.length" class="match-count">命中 {{ matches.length }} 处（点击跳转）</span>
    </div>

    <div v-if="matches.length" class="large-matches">
      <button
        v-for="m in matches"
        :key="m.byteOffset"
        class="large-match-row"
        @click="loadChunk(Math.max(0, m.byteOffset - 512))"
      >
        <span class="offset-tag">@{{ m.byteOffset }}</span>
        <span class="preview-snippet">{{ m.preview }}</span>
      </button>
    </div>

    <div v-if="error" class="large-error">{{ error }}</div>
    <pre v-else class="large-pre">{{ chunkText }}</pre>
  </div>
</template>

<style scoped>
.large-viewer {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg-canvas);
}

.large-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 9px 16px;
  background: var(--warning-soft);
  border-bottom: 1px solid var(--border-hairline);
}

.large-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--warning);
}

.large-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.large-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border-hairline);
  background: var(--bg-statusbar);
}

.large-search-bar input {
  width: 280px;
}

.match-count {
  font-size: 11.5px;
  color: var(--text-muted);
}

.large-matches {
  max-height: 130px;
  overflow-y: auto;
  border-bottom: 1px solid var(--border-hairline);
  background: var(--bg-sidebar);
}

.large-match-row {
  display: flex;
  gap: 10px;
  width: 100%;
  padding: 4px 16px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-align: left;
}

.large-match-row:hover {
  background: var(--bg-hover);
}

.offset-tag {
  color: var(--accent);
  flex-shrink: 0;
}

.preview-snippet {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.large-error {
  padding: 16px;
  color: var(--danger);
}

.large-pre {
  flex: 1;
  margin: 0;
  padding: 16px 20px;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
}
</style>
