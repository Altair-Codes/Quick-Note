<script setup lang="ts">
import { useUiStore } from '../stores/ui'
import { useDocumentsStore } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { ipc, parseIpcError } from '../ipc/bridge'
import type { ConflictMigrationAction } from '../types/models'

const uiStore = useUiStore()
const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()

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

  // 走统一人工保存面板流程；仅当保存成功且保存期间没有新改动时关闭标签
  const docBefore = docsStore.docs.find((d) => d.docId === prompt.docId)
  if (!docBefore) return
  const result = await docsStore.requestManualSave(prompt.docId, 'save')
  if (result !== 'saved') {
    return
  }
  const docAfter = docsStore.docs.find((d) => d.docId === prompt.docId)
  if (docAfter && !docsStore.isDirty(docAfter)) {
    await docsStore.finalizeCloseTab(prompt.docId, 'clean')
  } else {
    docsStore.showToast('保存期间文档又有新修改，已留在当前标签防止丢稿')
  }
}

// 2. 原地保存失败恢复对话框（目录失效 / 权限拒绝 / 编码不可表示）
async function retrySave(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  const doc = docsStore.docs.find((d) => d.docId === prompt.docId)
  if (doc?.boundPath) {
    const res = await docsStore.saveBoundDocumentInPlace(prompt.docId)
    if (!res.ok && res.errorCode !== 'external_conflict' && res.errorMessage) {
      uiStore.saveErrorPrompt = {
        docId: prompt.docId,
        code: res.errorCode ?? 'io_error',
        message: res.errorMessage,
      }
    }
    return
  }
  await docsStore.requestManualSave(prompt.docId, 'save')
}

async function convertToUtf8AndSave(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  await docsStore.convertEncodingOrLineEnding(prompt.docId, { encoding: 'utf8' })
  const doc = docsStore.docs.find((d) => d.docId === prompt.docId)
  if (doc?.boundPath) {
    const res = await docsStore.saveBoundDocumentInPlace(prompt.docId)
    if (!res.ok && res.errorCode !== 'external_conflict' && res.errorMessage) {
      uiStore.saveErrorPrompt = {
        docId: prompt.docId,
        code: res.errorCode ?? 'io_error',
        message: res.errorMessage,
      }
    }
    return
  }
  await docsStore.requestManualSave(prompt.docId, 'save')
}

async function saveToOtherLocation(): Promise<void> {
  const prompt = uiStore.saveErrorPrompt
  if (!prompt) return
  uiStore.saveErrorPrompt = null
  await docsStore.requestManualSave(prompt.docId, 'save_as')
}

// 3. 办公/二进制格式暂不支持直接编辑弹窗
async function openUnsupportedWithSystem(): Promise<void> {
  const prompt = uiStore.unsupportedFilePrompt
  if (!prompt) return
  uiStore.unsupportedFilePrompt = null
  try {
    await ipc.openWithSystemApp(prompt.path)
  } catch (err) {
    docsStore.showToast(parseIpcError(err).message, true)
  }
}

// 4. 关闭草稿保留时的退出未保存拦截
async function handleExitUnsavedChoice(action: 'save' | 'discard_exit' | 'cancel'): Promise<void> {
  uiStore.exitUnsavedPrompt = null
  if (action === 'cancel') return
  if (action === 'discard_exit') {
    await ipc.confirmAppExit()
    return
  }
  const summary = await docsStore.saveAllDocuments()
  if (summary.stoppedBy === 'completed') {
    const stillDirty = docsStore.docs.some((d) => !d.isLargeFilePreview && docsStore.isDirty(d))
    if (!stillDirty) {
      await ipc.confirmAppExit()
    }
  }
}

// 5. 退出前草稿刷新失败拦截
async function manualSaveOnExitFailure(): Promise<void> {
  uiStore.exitFlushFailedPrompt = false
  if (docsStore.activeDoc) {
    await docsStore.requestManualSave(docsStore.activeDoc.docId, 'save_as')
  }
}

async function forceExitAnyway(): Promise<void> {
  uiStore.exitFlushFailedPrompt = false
  await ipc.confirmAppExit()
}

// 6. 新旧 Bundle ID 双目录并存数据迁移冲突决策
async function resolveMigrationConflict(action: ConflictMigrationAction): Promise<void> {
  try {
    const res = await ipc.resolveLegacyMigration(action)
    uiStore.migrationConflict = null
    if (res.report.message) {
      docsStore.showToast(res.report.message)
    }
    await docsStore.refreshDraftSummaries()
  } catch (err) {
    docsStore.showToast(`处理旧版数据失败：${parseIpcError(err).message}`, true)
  }
}
</script>

<template>
  <!-- 关标签四选一 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.closePrompt" class="modal-backdrop">
      <div class="modal-card glass-popover">
        <h3 class="modal-title">关闭“{{ uiStore.closePrompt.title }}”前如何处理改动？</h3>
        <p class="modal-desc">
          {{
            settingsStore.settings.keepDrafts
              ? '选择“保留草稿”可在应用私有目录保留当前修改以便后续恢复；选择“放弃”将清除对应恢复记录。'
              : '当前已关闭本地草稿保留，关闭前请选择正式保存或放弃本次修改。'
          }}
        </p>
        <div class="modal-actions">
          <button class="btn-danger" @click="handleCloseChoice('discard')">放弃</button>
          <div class="spacer" />
          <button class="btn-quiet" @click="handleCloseChoice('cancel')">取消</button>
          <button
            v-if="settingsStore.settings.keepDrafts"
            class="btn-quiet"
            @click="handleCloseChoice('keep_draft')"
          >
            保留草稿
          </button>
          <button class="btn-primary" @click="handleCloseChoice('save')">保存</button>
        </div>
      </div>
    </div>
  </Transition>

  <!-- 保存失败恢复对话框 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.saveErrorPrompt" class="modal-backdrop">
      <div class="modal-card glass-popover">
        <h3 class="modal-title">保存未完成</h3>
        <p class="modal-desc">{{ uiStore.saveErrorPrompt.message }}</p>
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
  </Transition>

  <!-- 办公文档 / 二进制 PLIST / 二进制文件拦截弹窗 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.unsupportedFilePrompt" class="modal-backdrop">
      <div class="modal-card glass-popover">
        <h3 class="modal-title">此格式暂不支持直接编辑</h3>
        <p class="modal-desc">{{ uiStore.unsupportedFilePrompt.reason }}</p>
        <p class="modal-note">目标文件：{{ uiStore.unsupportedFilePrompt.path }}</p>
        <div class="modal-actions">
          <button class="btn-quiet" @click="uiStore.unsupportedFilePrompt = null">取消</button>
          <button class="btn-primary" @click="openUnsupportedWithSystem">使用系统应用打开</button>
        </div>
      </div>
    </div>
  </Transition>

  <!-- 关闭草稿保留后的退出未保存拦截 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.exitUnsavedPrompt" class="modal-backdrop">
      <div class="modal-card glass-popover">
        <h3 class="modal-title tabular-nums">
          仍有 {{ uiStore.exitUnsavedPrompt.unsavedCount }} 篇未保存文档
        </h3>
        <p class="modal-desc">
          当前已关闭本地草稿自动保留，直接退出将丢失尚未保存的修改。是否先保存后再退出？
        </p>
        <div class="modal-actions">
          <button class="btn-danger" @click="handleExitUnsavedChoice('discard_exit')">放弃并退出</button>
          <div class="spacer" />
          <button class="btn-quiet" @click="handleExitUnsavedChoice('cancel')">取消</button>
          <button class="btn-primary" @click="handleExitUnsavedChoice('save')">逐篇保存…</button>
        </div>
      </div>
    </div>
  </Transition>

  <!-- 退出前草稿刷新失败 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.exitFlushFailedPrompt" class="modal-backdrop">
      <div class="modal-card glass-popover">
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
  </Transition>

  <!-- 新旧 Bundle ID 双目录并存时的受控数据导入提示 -->
  <Transition name="glass-modal">
    <div v-if="uiStore.migrationConflict" class="modal-backdrop">
      <div class="modal-card wide glass-popover">
        <h3 class="modal-title">检测到旧版本数据目录</h3>
        <p class="modal-desc">
          {{ uiStore.migrationConflict.message }}
        </p>
        <p v-if="uiStore.migrationConflict.conflictSource" class="modal-note tabular-nums">
          来源：{{ uiStore.migrationConflict.conflictSource.bundleId }}（含
          {{ uiStore.migrationConflict.conflictSource.draftCount }} 份草稿
          {{ uiStore.migrationConflict.conflictSource.hasSettings ? '、旧设置' : '' }}
          {{ uiStore.migrationConflict.conflictSource.hasSession ? '、会话记录' : '' }}）
        </p>
        <div class="modal-actions">
          <button class="btn-quiet" @click="resolveMigrationConflict('keep_new')">
            保留当前新数据
          </button>
          <button class="btn-quiet" @click="resolveMigrationConflict('import_drafts_only')">
            仅补入缺失草稿
          </button>
          <button class="btn-primary" @click="resolveMigrationConflict('import_overwrite')">
            备份并导入旧配置与草稿
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.24);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 440;
}

.modal-card {
  width: min(440px, calc(100vw - 32px));
  padding: 18px 20px;
  border-radius: var(--radius-shell, 14px);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    var(--shadow-dialog);
  transform-origin: center center;
}

.modal-card.wide {
  width: min(500px, calc(100vw - 32px));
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
  word-break: break-all;
}

.modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.spacer {
  flex: 1;
}
</style>
