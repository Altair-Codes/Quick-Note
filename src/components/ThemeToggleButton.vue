<script lang="ts">
let maskCounter = 0
</script>

<script setup lang="ts">
import { computed } from 'vue'
import type { ThemePreference } from '../types/models'

const props = defineProps<{
  isDark: boolean
  globalTheme: ThemePreference
  shortcutLabel?: string
}>()

const emit = defineEmits<{
  (e: 'toggle', ev: MouseEvent): void
  (e: 'reset-system'): void
}>()

const maskId = `theme-moon-mask-${++maskCounter}`

const modeLabel = computed(() => {
  if (props.globalTheme === 'system') {
    return props.isDark ? '跟随系统（夜晚）' : '跟随系统（白日）'
  }
  return props.isDark ? '夜晚' : '白日'
})

const tooltipText = computed(() => {
  const action = props.isDark ? '切换到白日模式' : '切换到夜晚模式'
  const shortcut = props.shortcutLabel ? ` (${props.shortcutLabel})` : ''
  return `${action}${shortcut} · 当前：${modeLabel.value}（右键恢复跟随系统）`
})
</script>

<template>
  <button
    type="button"
    class="icon-btn theme-toggle-btn"
    :class="{ 'is-dark': isDark }"
    :title="tooltipText"
    :aria-label="tooltipText"
    :aria-pressed="isDark"
    @click="emit('toggle', $event)"
    @contextmenu.prevent="emit('reset-system')"
  >
    <svg
      class="theme-morph-svg"
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <mask :id="maskId">
          <rect x="0" y="0" width="18" height="18" fill="white" />
          <circle
            class="moon-cutout"
            cx="13.8"
            cy="4.2"
            r="5.1"
            fill="black"
          />
        </mask>
      </defs>

      <circle
        class="sun-core"
        cx="9"
        cy="9"
        r="3.4"
        fill="currentColor"
        :mask="`url(#${maskId})`"
      />

      <g
        class="sun-rays"
        stroke="currentColor"
        stroke-width="1.45"
        stroke-linecap="round"
      >
        <line x1="9" y1="1.9" x2="9" y2="3.4" />
        <line x1="9" y1="14.6" x2="9" y2="16.1" />
        <line x1="1.9" y1="9" x2="3.4" y2="9" />
        <line x1="14.6" y1="9" x2="16.1" y2="9" />
        <line x1="3.98" y1="3.98" x2="5.04" y2="5.04" />
        <line x1="12.96" y1="12.96" x2="14.02" y2="14.02" />
        <line x1="14.02" y1="3.98" x2="12.96" y2="5.04" />
        <line x1="5.04" y1="12.96" x2="3.98" y2="14.02" />
      </g>
    </svg>
  </button>
</template>

<style scoped>
.theme-toggle-btn {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
}

.theme-morph-svg {
  overflow: visible;
  transform-origin: center;
  transition: transform 320ms var(--ease-apple-out);
}

.sun-core {
  transform-origin: 9px 9px;
  transition: transform 320ms var(--ease-apple-out);
}

.moon-cutout {
  transform: translate(4.8px, -4.8px);
  transition: transform 320ms var(--ease-apple-out);
}

.sun-rays {
  transform-origin: 9px 9px;
  opacity: 1;
  transform: scale(1) rotate(0deg);
  transition:
    opacity 220ms var(--ease-apple-out),
    transform 320ms var(--ease-apple-out);
}

.theme-toggle-btn.is-dark .theme-morph-svg {
  transform: rotate(-18deg);
}

.theme-toggle-btn.is-dark .sun-core {
  transform: scale(1.56);
}

.theme-toggle-btn.is-dark .moon-cutout {
  transform: translate(-1.8px, 1.9px);
}

.theme-toggle-btn.is-dark .sun-rays {
  opacity: 0;
  transform: scale(0.35) rotate(52deg);
}
</style>
