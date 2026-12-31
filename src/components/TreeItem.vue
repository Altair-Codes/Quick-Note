<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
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
  <div>
    <button
      class="tree-row"
      :class="{ selected: isSelected }"
      :style="{ paddingLeft: 10 + depth * 14 + 'px' }"
      :title="entry.path"
      @click="onClick"
      @contextmenu.prevent.stop="emit('context', { event: $event, entry })"
    >
      <span class="tree-chevron">
        <Icon v-if="entry.isDir" :name="isExpanded ? 'chevron-down' : 'chevron-right'" :size="11" />
      </span>
      <span v-if="entry.isDir" class="tree-folder-icon">
        <Icon :name="isExpanded ? 'folder-open' : 'folder'" :size="14" />
      </span>
      <span
        v-else-if="fileBadgeSpec(entry.name).text"
        class="tree-badge"
        :style="{ color: fileBadgeSpec(entry.name).color }"
      >
        {{ fileBadgeSpec(entry.name).text }}
      </span>
      <Icon v-else name="file" :size="13" class="tree-file-icon" />

      <span class="tree-name tabular-nums">{{ entry.name }}</span>

      <span v-if="gitStatus" class="git-badge tabular-nums" :class="'git-' + gitStatus">{{ gitStatus }}</span>
    </button>

    <div v-if="entry.isDir && isExpanded">
      <TreeItem
        v-for="child in children"
        :key="child.path"
        :entry="child"
        :depth="depth + 1"
        @context="emit('context', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.tree-row {
  display: flex;
  align-items: center;
  gap: 5px;
  width: calc(100% - 12px);
  margin: 1px 6px;
  padding: 4px 8px;
  border-radius: var(--radius-item, 8px);
  font-size: 12.5px;
  color: var(--text-primary);
  text-align: left;
  transition:
    background-color 110ms ease,
    color 110ms ease,
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
}

.tree-row:hover {
  background: var(--bg-hover);
}

.tree-row:active {
  transform: scale(0.985);
}

.tree-row.selected {
  background: var(--bg-tree-selected);
  font-weight: 500;
}

@media (prefers-reduced-motion: reduce) {
  .tree-row {
    transition: none;
  }
  .tree-row:active {
    transform: none;
  }
}

.tree-chevron {
  width: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
}

.tree-folder-icon {
  display: inline-flex;
  color: var(--accent);
  flex-shrink: 0;
}

.tree-badge {
  width: 16px;
  text-align: center;
  font-size: 9.5px;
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
  font-size: 10px;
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
  color: #2f9e44;
}

.git-D,
.git-U {
  color: var(--danger);
}

.git-R {
  color: var(--accent);
}
</style>
