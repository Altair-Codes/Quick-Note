<script setup lang="ts">
import type { EditorDocument } from '../../types/models'

defineProps<{
  doc: EditorDocument | null
  x: number
  y: number
  multiTab: boolean
  fileManagerName: string
}>()

const emit = defineEmits<{
  (e: 'rename', doc: EditorDocument): void
  (e: 'save-as', doc: EditorDocument): void
  (e: 'save-copy', doc: EditorDocument): void
  (e: 'copy-path', doc: EditorDocument): void
  (e: 'reveal', doc: EditorDocument): void
  (e: 'open-split', doc: EditorDocument): void
  (e: 'toggle-pin', doc: EditorDocument): void
  (e: 'close-others', docId: string): void
  (e: 'close-to-right', docId: string): void
  (e: 'close-tab', docId: string): void
}>()
</script>

<template>
  <Transition name="glass-pop">
    <div
      v-if="doc"
      class="glass-popover floating-menu context-menu"
      :style="{ left: x + 'px', top: y + 'px' }"
      @click.stop
    >
      <button class="menu-row" @click="emit('rename', doc)">重命名…</button>
      <button class="menu-row" @click="emit('save-as', doc)">另存为…</button>
      <button class="menu-row" @click="emit('save-copy', doc)">保存副本…</button>
      <button v-if="doc.boundPath" class="menu-row" @click="emit('copy-path', doc)">
        复制文件路径
      </button>
      <button v-if="doc.boundPath" class="menu-row" @click="emit('reveal', doc)">
        在 {{ fileManagerName }} 中显示
      </button>
      <div class="menu-divider" />
      <button class="menu-row" @click="emit('open-split', doc)">在右侧分栏对照</button>
      <button class="menu-row" @click="emit('toggle-pin', doc)">
        {{ doc.pinned ? '取消固定标签' : '固定标签' }}
      </button>
      <template v-if="multiTab">
        <div class="menu-divider" />
        <button class="menu-row" @click="emit('close-others', doc.docId)">关闭其他标签</button>
        <button class="menu-row" @click="emit('close-to-right', doc.docId)">关闭右侧标签</button>
        <button class="menu-row danger" @click="emit('close-tab', doc.docId)">关闭标签</button>
      </template>
    </div>
  </Transition>
</template>

<style scoped>
.floating-menu {
  position: fixed;
  min-width: 196px;
  padding: 5px;
  border-radius: var(--radius-panel, 12px);
  z-index: 200;
}

.context-menu {
  transform-origin: top left;
}

.menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  padding: 6px 9px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  text-align: left;
  color: var(--text-primary);
  transition: background-color 110ms ease, color 110ms ease;
}

.menu-row:hover {
  background: var(--accent);
  color: var(--text-on-accent);
}

.menu-row.danger {
  color: var(--danger);
}

.menu-row.danger:hover {
  background: var(--danger);
  color: var(--text-on-accent);
}

.menu-divider {
  height: 1px;
  margin: 5px 6px;
  background: var(--border-hairline);
}
</style>
