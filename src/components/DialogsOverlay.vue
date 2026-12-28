<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useUiStore } from '../stores/ui'
import { useDocumentsStore } from '../stores/documents'
import { ipc } from '../ipc/bridge'

const uiStore = useUiStore()
const docsStore = useDocumentsStore()

const filenameInput = ref('')
const filenameInputRef = ref<HTMLInputElement | null>(null)

watch(
  () => uiStore.filenamePrompt,
  (prompt) => {
    if (prompt) {
      filenameInput.value = prompt.initialName
      void nextTick(() => {
        filenameInputRef.value?.focus()
        filenameInputRef.value?.select()
      })
    }
  },
)

// 1. 主动关标签四选一：保存 / 保留草稿 / 放弃 / 取消
async function handleCloseChoice(action: 'save' | 'keep_draft' | 'discard' | 'cancel'): Promise<void> {
  const prompt = uiStore.closePrompt
  if (!prompt) return
  uiStore.closePrompt = null

  if (action === 'cancel') return
  if (action === 'discard') {
    await docsStore.finalizeCloseTab(prompt.docId, 'discard')
    return
  }
  if (action === 'keep_draft') {
    await docsStore.finalizeCloseTab(prompt.docId, 'keep_draft')
    return
  }

  const res = await docsStore.saveDocumentById(prompt.docId)
  if (res.ok) {
    await docsStore.finalizeCloseTab(prompt.docId, 'clean')
  } else if (res.needsSystemDialog) {
    const saved = await docsStore.saveDocumentAs(prompt.docId)
    if (saved) await docsStore.finalizeCloseTab(prompt.docId, 'clean')
  } else if (res.errorMessage) {
    uiStore.saveErrorPrompt = {
      docId: prompt.docId,
      code: res.errorCode ?? 'io_error',
      message: res.errorMessage,
    }
  }
}

// 2. 首次保存输入文件名（含重名确认）
async function submitExplicitFilename(overwrite: boolean): Promise<void> {
  const prompt = uiStore.filenamePrompt
  if (!prompt) return
  const name = filenameInput.value.trim()
  if (!name) return

  const res = await docsStore.saveDocumentById(prompt.docId, {
    explicitFilename: name,
    overwriteExplicit: overwrite,
  })
  if (res.ok) {
    uiStore.filenamePrompt = null
  } else if (res.errorCode === 'already_exists') {
    prompt.conflictMessage = `目录中已存在同名文件“${name}”，请选择替换或修改名称。`
    prompt.allowOverwritePrompt = true
  } else {
    prompt.conflictMessage = res.errorMessage ?? '保存失败'
    prompt.allowOverwritePrompt = false
  }
}

// 3. 保存失败恢复弹窗（目录失效 / 权限拒绝 / 编码不可表示）
async function retrySave(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  const res = await docsStore.saveDocumentById(prompt.docId)
  if (!res.ok && res.errorMessage) {
    uiStore.saveErrorPrompt = {
      docId: prompt.docId,
      code: res.errorCode ?? 'io_error',
      message: res.errorMessage,
    }
  }
}

async function convertToUtf8AndSave(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  await docsStore.convertEncodingOrLineEnding(prompt.docId, { encoding: 'utf8' })
  await docsStore.saveDocumentById(prompt.docId)
}

async function saveToOtherLocation(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  await docsStore.saveDocumentAs(prompt.docId)
}

// 4. 退出前草稿刷新失败拦截
async function manualSaveOnExitFailure(): Promise<void> {
  uiStore.exitFlushFailedPrompt = false
  if (docsStore.activeDoc) {
    await docsStore.saveDocumentAs(docsStore.activeDoc.docId)
  }
}

async function forceExitAnyway(): Promise<void> {
  uiStore.exitFlushFailedPrompt = false
  await ipc.confirmAppExit()
}
</script>

<template>
  <!-- 关标签四选一 -->
  <div v-if="uiStore.closePrompt" class="modal-backdrop">
    <div class="modal-card">
      <h3 class="modal-title">关闭“{{ uiStore.closePrompt.title }}”前如何处理改动？</h3>
      <p class="modal-desc">
        选择“保留草稿”可在应用私有目录保留当前修改以便后续恢复；选择“放弃”将清除对应恢复记录。
      </p>
      <div class="modal-actions">
        <button class="btn-danger" @click="handleCloseChoice('discard')">放弃</button>
        <div class="spacer" />
        <button class="btn-quiet" @click="handleCloseChoice('cancel')">取消</button>
        <button class="btn-quiet" @click="handleCloseChoice('keep_draft')">保留草稿</button>
        <button class="btn-primary" @click="handleCloseChoice('save')">保存</button>
      </div>
    </div>
  </div>

  <!-- 首次保存输入文件名 -->
  <div v-if="uiStore.filenamePrompt" class="modal-backdrop">
    <div class="modal-card">
      <h3 class="modal-title">输入保存文件名</h3>
      <p class="modal-desc">目标目录：{{ uiStore.filenamePrompt.targetDir }}</p>
      <input
        ref="filenameInputRef"
        v-model="filenameInput"
        type="text"
        class="modal-input"
        placeholder="例如：周会纪要.txt 或 .env"
        @keydown.enter.prevent="submitExplicitFilename(false)"
        @keydown.escape.prevent="uiStore.filenamePrompt = null"
      />
      <p v-if="uiStore.filenamePrompt.conflictMessage" class="modal-error">
        {{ uiStore.filenamePrompt.conflictMessage }}
      </p>
      <div class="modal-actions">
        <button class="btn-quiet" @click="uiStore.filenamePrompt = null">取消</button>
        <button
          v-if="uiStore.filenamePrompt.allowOverwritePrompt"
          class="btn-danger"
          @click="submitExplicitFilename(true)"
        >
          替换原文件
        </button>
        <button class="btn-primary" @click="submitExplicitFilename(false)">保存</button>
      </div>
    </div>
  </div>

  <!-- 保存失败恢复对话框 -->
  <div v-if="uiStore.saveErrorPrompt" class="modal-backdrop">
    <div class="modal-card">
      <h3 class="modal-title">保存未完成</h3>
      <p class="modal-desc">
        {{ uiStore.saveErrorPrompt.message }}
      </p>
      <p class="modal-note">原文件内容未被破坏，当前编辑内容已保留在编辑区与草稿中。</p>
      <div class="modal-actions">
        <button class="btn-quiet" @click="uiStore.saveErrorPrompt = null">取消</button>
        <button
          v-if="uiStore.saveErrorPrompt.code === 'encoding_unrepresentable'"
          class="btn-primary"
          @click="convertToUtf8AndSave"
        >
          转为 UTF-8 并保存
        </button>
        <button v-else class="btn-quiet" @click="retrySave">重试</button>
        <button class="btn-primary" @click="saveToOtherLocation">另选位置…</button>
      </div>
    </div>
  </div>

  <!-- 退出前草稿刷新失败 -->
  <div v-if="uiStore.exitFlushFailedPrompt" class="modal-backdrop">
    <div class="modal-card">
      <h3 class="modal-title">退出前保存恢复草稿失败</h3>
      <p class="modal-desc">
        无法将部分未保存文档写入本地恢复快照，直接退出可能会导致未保存改动丢失。
      </p>
      <div class="modal-actions">
        <button class="btn-danger" @click="forceExitAnyway">仍然退出</button>
        <div class="spacer" />
        <button class="btn-quiet" @click="uiStore.exitFlushFailedPrompt = false">取消退出</button>
        <button class="btn-primary" @click="manualSaveOnExitFailure">手动另存…</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.24);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 400;
}

.modal-card {
  width: min(440px, calc(100vw - 32px));
  padding: 18px 20px;
  border-radius: 14px;
  background: var(--bg-card);
  border: 1px solid var(--border-popover);
  box-shadow: var(--shadow-dialog);
}

.modal-title {
  margin: 0 0 8px;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.modal-desc {
  margin: 0 0 10px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-secondary);
  word-break: break-word;
}

.modal-note {
  margin: 0 0 14px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.modal-input {
  width: 100%;
  height: 32px;
  margin-bottom: 10px;
}

.modal-error {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--danger);
}

.modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

.spacer {
  flex: 1;
}
</style>
