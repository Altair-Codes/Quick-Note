<script lang="ts">
export type IconName =
  | 'sidebar'
  | 'new-doc'
  | 'file'
  | 'folder'
  | 'folder-open'
  | 'search'
  | 'split'
  | 'more'
  | 'ellipsis'
  | 'plus'
  | 'close'
  | 'chevron-down'
  | 'chevron-right'
  | 'check'
  | 'git-branch'
  | 'settings'
  | 'folder-plus'
  | 'sliders'
  | 'palette'
  | 'keyboard'
  | 'warning'
  | 'pin'
  | 'minimize'
  | 'maximize'
  | 'sun'
  | 'moon'
  | 'preview'
  | 'wrap'
  | 'hash'
  | 'drafts'
  | 'clock'
  | 'sparkles'
</script>

<script setup lang="ts">
defineProps<{
  name: IconName
  size?: number
}>()
</script>

<template>
  <svg
    :width="size ?? 16"
    :height="size ?? 16"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    stroke-width="1.45"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'sidebar'">
      <rect x="2" y="3" width="14" height="12" rx="2.4" />
      <line x1="6.5" y1="3" x2="6.5" y2="15" />
    </template>

    <template v-else-if="name === 'new-doc'">
      <path d="M10.5 3H4.6A2.1 2.1 0 0 0 2.5 5.1v8.3A2.1 2.1 0 0 0 4.6 15.5h8.3a2.1 2.1 0 0 0 2.1-2.1V8" />
      <path d="M13.3 2.7a1.5 1.5 0 0 1 2.1 2.1L9.2 11l-2.6.6.6-2.6 6.1-6.3Z" />
    </template>

    <template v-else-if="name === 'file'">
      <path d="M4.5 2.5h5.8L14 6.2v9.3a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" />
      <path d="M10 2.5v3.8h3.8" />
      <line x1="6.3" y1="9.5" x2="11.5" y2="9.5" />
      <line x1="6.3" y1="12.3" x2="10.2" y2="12.3" />
    </template>

    <template v-else-if="name === 'folder'">
      <path d="M2.2 5.2A1.7 1.7 0 0 1 3.9 3.5h3.1l1.6 1.7h5.5a1.7 1.7 0 0 1 1.7 1.7v6.1a1.7 1.7 0 0 1-1.7 1.7H3.9a1.7 1.7 0 0 1-1.7-1.7V5.2Z" />
    </template>

    <template v-else-if="name === 'folder-open'">
      <path d="M2.2 5.2A1.7 1.7 0 0 1 3.9 3.5h3.1l1.6 1.7h5.2a1.6 1.6 0 0 1 1.6 1.6v1.2H2.2V5.2Z" />
      <path d="M2.2 8h13.6l-1.1 5.4a1.5 1.5 0 0 1-1.5 1.2H4.2a1.5 1.5 0 0 1-1.5-1.2L2.2 8Z" />
    </template>

    <template v-else-if="name === 'search'">
      <circle cx="8" cy="8" r="4.8" />
      <line x1="11.7" y1="11.7" x2="15.3" y2="15.3" />
    </template>

    <template v-else-if="name === 'split'">
      <rect x="2" y="3" width="14" height="12" rx="2.4" />
      <line x1="9" y1="3" x2="9" y2="15" />
    </template>

    <template v-else-if="name === 'more'">
      <circle cx="9" cy="9" r="6.5" />
      <circle cx="6.2" cy="9" r="0.65" fill="currentColor" />
      <circle cx="9" cy="9" r="0.65" fill="currentColor" />
      <circle cx="11.8" cy="9" r="0.65" fill="currentColor" />
    </template>

    <template v-else-if="name === 'ellipsis'">
      <circle cx="4.8" cy="9" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="9" cy="9" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="13.2" cy="9" r="0.95" fill="currentColor" stroke="none" />
    </template>

    <template v-else-if="name === 'plus'">
      <line x1="9" y1="3.8" x2="9" y2="14.2" />
      <line x1="3.8" y1="9" x2="14.2" y2="9" />
    </template>

    <template v-else-if="name === 'close'">
      <line x1="4.8" y1="4.8" x2="13.2" y2="13.2" />
      <line x1="13.2" y1="4.8" x2="4.8" y2="13.2" />
    </template>

    <template v-else-if="name === 'chevron-down'">
      <polyline points="5 7.2 9 11.2 13 7.2" />
    </template>

    <template v-else-if="name === 'chevron-right'">
      <polyline points="7.2 5 11.2 9 7.2 13" />
    </template>

    <template v-else-if="name === 'check'">
      <polyline points="3.8 9.4 7.3 12.8 14.2 5.4" />
    </template>

    <template v-else-if="name === 'git-branch'">
      <circle cx="5.2" cy="4.2" r="1.7" />
      <circle cx="5.2" cy="13.8" r="1.7" />
      <circle cx="12.8" cy="6.2" r="1.7" />
      <line x1="5.2" y1="5.9" x2="5.2" y2="12.1" />
      <path d="M12.8 7.9c0 2.6-2 3.2-7.6 3.5" />
    </template>

    <template v-else-if="name === 'settings'">
      <path d="M7.91 3.66L8.04 1.71L9.96 1.71L10.09 3.66L12.01 4.46L13.47 3.17L14.83 4.53L13.54 5.99L14.34 7.91L16.29 8.04L16.29 9.96L14.34 10.09L13.54 12.01L14.83 13.47L13.47 14.83L12.01 13.54L10.09 14.34L9.96 16.29L8.04 16.29L7.91 14.34L5.99 13.54L4.53 14.83L3.17 13.47L4.46 12.01L3.66 10.09L1.71 9.96L1.71 8.04L3.66 7.91L4.46 5.99L3.17 4.53L4.53 3.17L5.99 4.46Z" />
      <circle cx="9" cy="9" r="2.45" />
    </template>

    <template v-else-if="name === 'folder-plus'">
      <path d="M2.2 5.2A1.7 1.7 0 0 1 3.9 3.5h3.1l1.6 1.7h5.5a1.7 1.7 0 0 1 1.7 1.7v6.1a1.7 1.7 0 0 1-1.7 1.7H3.9a1.7 1.7 0 0 1-1.7-1.7V5.2Z" />
      <circle cx="6.2" cy="9.8" r="0.6" fill="currentColor" />
      <circle cx="9" cy="9.8" r="0.6" fill="currentColor" />
      <circle cx="11.8" cy="9.8" r="0.6" fill="currentColor" />
    </template>

    <template v-else-if="name === 'sliders'">
      <line x1="3" y1="5.5" x2="15" y2="5.5" />
      <circle cx="6.5" cy="5.5" r="1.6" fill="var(--bg-card)" />
      <line x1="3" y1="12.5" x2="15" y2="12.5" />
      <circle cx="11.5" cy="12.5" r="1.6" fill="var(--bg-card)" />
    </template>

    <template v-else-if="name === 'palette'">
      <path d="M9 2.5a6.5 6.5 0 1 0 0 13c1.1 0 1.8-.7 1.8-1.6 0-.5-.2-.9-.5-1.2-.2-.3-.4-.6-.4-1 0-.7.6-1.2 1.3-1.2h1.3A3 3 0 0 0 15.5 7.5C15.5 4.7 12.6 2.5 9 2.5Z" />
      <circle cx="6.2" cy="7" r="0.7" fill="currentColor" />
      <circle cx="9" cy="5.5" r="0.7" fill="currentColor" />
      <circle cx="11.8" cy="7" r="0.7" fill="currentColor" />
    </template>

    <template v-else-if="name === 'keyboard'">
      <rect x="2" y="4" width="14" height="10" rx="2" />
      <line x1="5" y1="7.5" x2="6" y2="7.5" />
      <line x1="8.5" y1="7.5" x2="9.5" y2="7.5" />
      <line x1="12" y1="7.5" x2="13" y2="7.5" />
      <line x1="6" y1="11" x2="12" y2="11" />
    </template>

    <template v-else-if="name === 'warning'">
      <path d="M9 3 2.4 14.5h13.2L9 3Z" />
      <line x1="9" y1="7.5" x2="9" y2="10.8" />
      <circle cx="9" cy="12.8" r="0.55" fill="currentColor" />
    </template>

    <template v-else-if="name === 'pin'">
      <path d="M6.2 3.5h5.6l-1 4.2 2.2 2v1.2H5V9.7l2.2-2-1-4.2Z" />
      <line x1="9" y1="10.9" x2="9" y2="15.5" />
    </template>

    <template v-else-if="name === 'minimize'">
      <line x1="4" y1="9" x2="14" y2="9" />
    </template>

    <template v-else-if="name === 'maximize'">
      <rect x="4" y="4" width="10" height="10" rx="1.2" />
    </template>

    <template v-else-if="name === 'sun'">
      <circle cx="9" cy="9" r="3.1" />
      <path d="M9 2.2v1.5M9 14.3v1.5M2.2 9h1.5M14.3 9h1.5M4.2 4.2l1.1 1.1M12.7 12.7l1.1 1.1M13.8 4.2l-1.1 1.1M5.3 12.7l-1.1 1.1" />
    </template>

    <template v-else-if="name === 'moon'">
      <path d="M14.4 10.6A5.6 5.6 0 0 1 7.4 3.6a5.8 5.8 0 1 0 7 7Z" />
    </template>

    <template v-else-if="name === 'preview'">
      <path d="M2.2 9s2.6-4.4 6.8-4.4S15.8 9 15.8 9s-2.6 4.4-6.8 4.4S2.2 9 2.2 9Z" />
      <circle cx="9" cy="9" r="2.1" />
    </template>

    <template v-else-if="name === 'wrap'">
      <path d="M2.8 4.8h12.4" />
      <path d="M2.8 9h9.4a2.4 2.4 0 0 1 0 4.8H9.2" />
      <polyline points="11.1 11.9 9.1 13.8 11.1 15.7" />
      <path d="M2.8 13.2h3.4" />
    </template>

    <template v-else-if="name === 'hash'">
      <line x1="6.8" y1="3.2" x2="5.4" y2="14.8" />
      <line x1="12.6" y1="3.2" x2="11.2" y2="14.8" />
      <line x1="3.2" y1="6.8" x2="15" y2="6.8" />
      <line x1="3" y1="11.2" x2="14.8" y2="11.2" />
    </template>

    <template v-else-if="name === 'drafts'">
      <rect x="3" y="4.2" width="12" height="10.8" rx="2.1" />
      <path d="M3 10.5h3.3l1.2 1.7h3l1.2-1.7H15" />
      <line x1="6.2" y1="7.5" x2="11.8" y2="7.5" />
    </template>

    <template v-else-if="name === 'clock'">
      <circle cx="9" cy="9" r="6.2" />
      <polyline points="9 5.5 9 9.2 11.6 10.8" />
    </template>

    <template v-else-if="name === 'sparkles'">
      <path d="M9.6 2.5 10.8 6l3.5 1.2-3.5 1.2-1.2 3.5-1.2-3.5L4.9 7.2 8.4 6l1.2-3.5Z" />
      <path d="M4.2 11.6 4.8 13.2l1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6.6-1.6Z" />
    </template>
  </svg>
</template>
