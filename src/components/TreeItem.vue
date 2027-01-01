<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import SpringCollapse from './SpringCollapse.vue'
import { useWorkspaceStore } from '../stores/workspace'
import { useDocumentsStore } from '../stores/documents'
import { fileBadgeSpec } from '../editor/languages'
import type { TreeEntry } from '../types/models'

const props = defineProps<{
  entry: TreeEntry
  depth: number
}>()

const emit = defineEmits<{
  (e: 'context', payload: { event: MouseEvent; entry: TreeEntry }): void
}>()

const workspace = useWorkspaceStore()
const docsStore = useDocumentsStore()

const isExpanded = computed(() => Boolean(workspace.expandedDirs[props.entry.path]))
const children = computed(() => workspace.childrenByDir[props.entry.path] ?? [])
const isSelected = computed(
  () =>
    docsStore.activeDoc?.boundPath === props.entry.path ||
    workspace.selectedPath === props.entry.path,
)
const gitStatus = computed(() =>
  props.entry.isDir ? '' : workspace.gitStatuses[props.entry.path] ?? '',
)

async function onClick(): Promise<void> {
  workspace.selectedPath = props.entry.path
  if (props.entry.isDir) {
    await workspace.toggleDirectory(props.entry.path)
  } else {
    await docsStore.openFileFromPath(props.entry.path)
  }
}
</script>

<template>
  <div class="tree-node">
    <button
      class="tree-row"
      :class="{ selected: isSelected }"
      :style="{ paddingLeft: 10 + depth * 14 + 'px' }"
      :title="entry.path"
      @click="onClick"
      @contextmenu.prevent.stop="emit('context', { event: $event, entry })"
    >
      <span class="tree-chevron" :class="{ expanded: isExpanded }">
        <Icon v-if="entry.isDir" name="chevron-right" :size="11" />
      </span>
      <span v-if="entry.isDir" class="tree-folder-icon">
        <Icon :name="isExpanded ? 'folder-open' : 'folder'" :size="14" />
      </span>
      <span
        v-else-if="fileBadgeSpec(entry.name).text"
        class="tree-badge"
        :style="{ color: isSelected ? 'var(--accent)' : fileBadgeSpec(entry.name).color }"
      >
        {{ fileBadgeSpec(entry.name).text }}
      </span>
      <Icon v-else name="file" :size="13" class="tree-file-icon" />

      <span class="tree-name tabular-nums">{{ entry.name }}</span>

      <span v-if="gitStatus" class="git-badge tabular-nums" :class="'git-' + gitStatus">{{ gitStatus }}</span>
    </button>

    <SpringCollapse>
      <div v-if="entry.isDir && isExpanded" class="tree-children">
        <TreeItem
          v-for="child in children"
          :key="child.path"
          :entry="child"
          :depth="depth + 1"
          @context="emit('context', $event)"
        />
      </div>
    </SpringCollapse>
  </div>
</template>

<style scoped>
.tree-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: calc(100% - 12px);
  margin: 1px 6px;
  padding: 4px 8px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  color: var(--text-primary);
  text-align: left;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    transform 120ms var(--ease-apple-out);
}

/* 统一选中态左侧 3px 强调色竖条 */
.tree-row::before {
  content: '';
  position: absolute;
  left: 0;
  top: 5px;
  bottom: 5px;
  width: var(--selection-indicator-width, 3px);
  border-radius: var(--selection-indicator-radius, 2px);
  background: var(--selection-indicator, var(--accent));
  opacity: 0;
  transform: scaleY(0.4);
  transition:
    opacity 140ms var(--ease-apple-out),
    transform 180ms var(--ease-apple-out);
}

.tree-row:hover {
  background: var(--bg-hover);
}

.tree-row:active {
  transform: scale(0.985);
}

/* 统一侧栏与文件树选中态：强调色 12% 底 + 强调色文字 + 左侧 3px 竖条 */
.tree-row.selected {
  background: var(--selection-bg, var(--bg-tree-selected));
  color: var(--selection-fg, var(--accent));
  font-weight: 500;
}

.tree-row.selected::before {
  opacity: 1;
  transform: scaleY(1);
}

.tree-row.selected .tree-chevron,
.tree-row.selected .tree-file-icon {
  color: var(--accent);
}

.tree-chevron {
  width: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
  transition: transform 200ms var(--ease-apple-out), color 120ms ease;
}

.tree-chevron.expanded {
  transform: rotate(90deg);
}

.tree-folder-icon {
  display: inline-flex;
  color: var(--accent);
  flex-shrink: 0;
}

.tree-badge {
  width: 16px;
  text-align: center;
  font-size: var(--font-size-caption, 11px);
  font-weight: 700;
  flex-shrink: 0;
}

.tree-file-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.git-badge {
  font-size: var(--font-size-caption, 11px);
  font-weight: 700;
  font-family: var(--font-mono);
  margin-left: 4px;
  flex-shrink: 0;
}

.git-M {
  color: var(--warning);
}

.git-A,
.git-\? {
  color: var(--success);
}

.git-D,
.git-U {
  color: var(--danger);
}

.git-R {
  color: var(--accent);
}

@media (prefers-reduced-motion: reduce) {
  .tree-row,
  .tree-row::before,
  .tree-chevron {
    transition: none;
  }
  .tree-row:active {
    transform: none;
  }
}
</style>
