<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { useDocumentsStore, dirnameOf } from '../stores/documents'
import { useSettingsStore } from '../stores/settings'
import { useUiStore } from '../stores/ui'
import { useCompanionStore } from '../stores/companion'
import { ipc, parseIpcError } from '../ipc/bridge'

const docsStore = useDocumentsStore()
const settingsStore = useSettingsStore()
const uiStore = useUiStore()
const companionStore = useCompanionStore()

const doc = computed(() => docsStore.activeDoc)
const defaultDirPath = computed(() => settingsStore.effectiveDefaultSaveDir)
const defaultDirName = computed(() => settingsStore.effectiveDefaultSaveDirName)

const currentTargetDir = computed(() => {
  if (!doc.value) return defaultDirPath.value
  if (doc.value.boundPath) return dirnameOf(doc.value.boundPath)
  return doc.value.overrideSaveDir ?? doc.value.treeTargetDir ?? defaultDirPath.value
})

const showQuickExtGroup = computed(
  () =>
    settingsStore.settings.quickExtensions.showFavoriteFolders &&
    settingsStore.settings.quickExtensions.importedFavorites.length > 0,
)

const localFavorites = computed(() => settingsStore.settings.quickExtensions.localFavorites)

function selectDirForDoc(path: string | null): void {
  if (!doc.value || doc.value.boundPath) return
  docsStore.setDocumentOverrideDir(doc.value.docId, path)
  uiStore.folderPopoverOpen = false
}

async function pickCustomDirForDoc(): Promise<void> {
  if (!doc.value || doc.value.boundPath) return
  uiStore.folderPopoverOpen = false
  const chosen = await ipc.pickFolder('选择本篇保存目录', currentTargetDir.value || undefined)
  if (chosen) {
    docsStore.setDocumentOverrideDir(doc.value.docId, chosen)
  }
}

async function openDefaultDirSettings(): Promise<void> {
  uiStore.folderPopoverOpen = false
  await ipc.openSettingsWindow('save')
}

async function quickSyncQuickExtFavorites(): Promise<void> {
  uiStore.folderPopoverOpen = false
  try {
    const preview = await ipc.previewInstalledQuickExtFavorites()
    const folders = preview.items.map((x) => x.folder)
    if (folders.length === 0) {
      docsStore.showToast('快捷扩展中暂无常用目录可同步')
      return
    }
    await settingsStore.updateSettings((d) => {
      d.quickExtensions.importedFavorites = folders
      d.quickExtensions.showFavoriteFolders = true
      d.quickExtensions.lastImportedAt = new Date().toLocaleString('zh-CN')
    })
    docsStore.showToast(`已从快捷扩展同步 ${folders.length} 个常用目录`)
  } catch (err) {
    docsStore.showToast(parseIpcError(err).message, true)
  }
}

async function revealCurrent(): Promise<void> {
  uiStore.folderPopoverOpen = false
  if (!doc.value) return
  const target = doc.value.boundPath ?? currentTargetDir.value
  if (!target) return
  try {
    await ipc.revealInFileManager(target)
  } catch (err) {
    docsStore.showToast(parseIpcError(err).message, true)
  }
}

async function triggerSaveAs(): Promise<void> {
  uiStore.folderPopoverOpen = false
  if (!doc.value) return
  await docsStore.requestManualSave(doc.value.docId, 'save_as')
}

async function triggerSaveCopy(): Promise<void> {
  uiStore.folderPopoverOpen = false
  if (!doc.value) return
  await docsStore.requestManualSave(doc.value.docId, 'save_copy')
}

async function copyBoundPath(): Promise<void> {
  uiStore.folderPopoverOpen = false
  if (!doc.value?.boundPath) return
  await navigator.clipboard.writeText(doc.value.boundPath)
  docsStore.showToast('已复制文件路径')
}
</script>

<template>
  <div v-if="doc" class="folder-popover glass-popover" @click.stop>
    <!-- 未绑定路径的新稿：允许为本篇临时更换目录，不改动全局默认目录 -->
    <template v-if="!doc.boundPath">
      <div class="popover-header">本次保存到</div>

      <button
        class="popover-row"
        :class="{ active: !doc.overrideSaveDir && !doc.treeTargetDir }"
        :title="defaultDirPath"
        @click="selectDirForDoc(null)"
      >
        <Icon name="folder" :size="15" class="folder-glyph" />
        <span class="row-label">{{ defaultDirName }}</span>
        <span class="default-tag">默认</span>
        <Icon
          v-if="!doc.overrideSaveDir && !doc.treeTargetDir"
          name="check"
          :size="14"
          class="check-glyph"
        />
      </button>

      <template v-if="showQuickExtGroup">
        <div class="popover-divider" />
        <div class="popover-section-title">来自快捷扩展</div>
        <button
          v-for="fav in settingsStore.settings.quickExtensions.importedFavorites"
          :key="fav.id"
          class="popover-row"
          :class="{ active: doc.overrideSaveDir === fav.path }"
          :title="fav.path"
          @click="selectDirForDoc(fav.path)"
        >
          <Icon name="folder" :size="15" class="folder-glyph" />
          <span class="row-label">{{ fav.displayName }}</span>
          <Icon v-if="doc.overrideSaveDir === fav.path" name="check" :size="14" class="check-glyph" />
        </button>
      </template>

      <template v-if="localFavorites.length > 0">
        <div class="popover-divider" />
        <div class="popover-section-title">常用目录</div>
        <button
          v-for="fav in localFavorites"
          :key="fav.id"
          class="popover-row"
          :class="{ active: doc.overrideSaveDir === fav.path }"
          :title="fav.path"
          @click="selectDirForDoc(fav.path)"
        >
          <Icon name="folder" :size="15" class="folder-glyph" />
          <span class="row-label">{{ fav.displayName }}</span>
          <Icon v-if="doc.overrideSaveDir === fav.path" name="check" :size="14" class="check-glyph" />
        </button>
      </template>

      <div class="popover-divider" />

      <button class="popover-row subtle" @click="pickCustomDirForDoc">
        <Icon name="folder-plus" :size="15" class="mono-glyph" />
        <span class="row-label">其他位置…</span>
      </button>
      <button
        v-if="companionStore.quickExt.installed && companionStore.quickExt.favoriteCount > 0"
        class="popover-row subtle"
        @click="quickSyncQuickExtFavorites"
      >
        <Icon name="sparkles" :size="15" class="mono-glyph" />
        <span class="row-label">同步快捷扩展常用目录…</span>
      </button>
      <button class="popover-row subtle" @click="openDefaultDirSettings">
        <Icon name="settings" :size="15" class="mono-glyph" />
        <span class="row-label">设置默认目录…</span>
      </button>
    </template>

    <!-- 已绑定磁盘路径的文件：显示实际位置，禁止静默移动 -->
    <template v-else>
      <div class="popover-header">当前文件位置</div>
      <div class="bound-path-box" :title="doc.boundPath">{{ doc.boundPath }}</div>
      <div class="popover-divider" />
      <button class="popover-row subtle" @click="revealCurrent">
        <Icon name="folder" :size="15" class="folder-glyph" />
        <span class="row-label">在 {{ settingsStore.env.fileManagerName }} 中显示</span>
      </button>
      <button class="popover-row subtle" @click="triggerSaveAs">
        <Icon name="folder-plus" :size="15" class="mono-glyph" />
        <span class="row-label">另存为其他格式 / 位置…</span>
      </button>
      <button class="popover-row subtle" @click="triggerSaveCopy">
        <Icon name="file" :size="15" class="mono-glyph" />
        <span class="row-label">保存副本…</span>
      </button>
      <button class="popover-row subtle" @click="copyBoundPath">
        <Icon name="file" :size="15" class="mono-glyph" />
        <span class="row-label">复制文件路径</span>
      </button>
    </template>

    <div class="popover-arrow" />
  </div>
</template>

<style scoped>
.folder-popover {
  position: absolute;
  left: 12px;
  bottom: calc(var(--statusbar-height) + 8px);
  width: 286px;
  padding: 8px 5px 7px;
  border-radius: var(--radius-panel, 12px);
  transform-origin: bottom left;
  z-index: 160;
}

.popover-arrow {
  position: absolute;
  left: 58px;
  bottom: -5.5px;
  width: 11px;
  height: 11px;
  background: var(--glass-popover-bg, var(--bg-popover));
  border-right: 1px solid var(--glass-popover-border, var(--border-popover));
  border-bottom: 1px solid var(--glass-popover-border, var(--border-popover));
  transform: rotate(45deg);
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
  pointer-events: none;
}

.popover-header {
  padding: 2px 10px 7px;
  font-size: var(--font-size-body, 13px);
  font-weight: 600;
  color: var(--text-primary);
}

.popover-section-title {
  padding: 4px 10px 4px;
  font-size: var(--font-size-caption, 11px);
  font-weight: 500;
  color: var(--text-muted);
}

.popover-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  color: var(--text-primary);
  text-align: left;
  transition:
    background-color 110ms ease,
    color 110ms ease,
    transform 110ms var(--ease-apple-out);
}

.popover-row:active {
  transform: scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .popover-row {
    transition: none;
  }
  .popover-row:active {
    transform: none;
  }
}

.popover-row:hover {
  background: var(--accent);
  color: var(--text-on-accent);
}

.popover-row:hover .folder-glyph,
.popover-row:hover .mono-glyph,
.popover-row:hover .check-glyph {
  color: var(--text-on-accent);
}

.popover-row:hover .default-tag {
  background: rgba(255, 255, 255, 0.24);
  color: #ffffff;
}

.folder-glyph {
  color: var(--accent);
  flex-shrink: 0;
}

.mono-glyph {
  color: var(--text-secondary);
  flex-shrink: 0;
}

.check-glyph {
  color: var(--accent);
  margin-left: auto;
  flex-shrink: 0;
}

.row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.default-tag {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--bg-badge);
  color: var(--text-secondary);
  flex-shrink: 0;
}

.popover-divider {
  height: 1px;
  margin: 6px 8px;
  background: var(--border-hairline);
}

.bound-path-box {
  margin: 0 10px 4px;
  font-size: 11.5px;
  color: var(--text-secondary);
  word-break: break-all;
  line-height: 1.45;
  user-select: text;
}
</style>
