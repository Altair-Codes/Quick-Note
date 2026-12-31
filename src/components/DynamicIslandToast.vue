<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps<{
  toast: { text: string; isError: boolean } | null
}>()

const isSuccess = computed(() => {
  if (!props.toast || props.toast.isError) return false
  return /(已保存|已复制|已恢复|已还原|已切换|已加入|完成)/.test(props.toast.text)
})
</script>

<template>
  <Transition name="island-morph">
    <div
      v-if="toast"
      class="dynamic-island-toast"
      :class="{
        'is-error': toast.isError,
        'is-success': isSuccess,
      }"
      :role="toast.isError ? 'alert' : 'status'"
      aria-live="polite"
    >
      <span class="island-indicator" aria-hidden="true">
        <Icon v-if="isSuccess" name="check" :size="11" class="island-check" />
        <span v-else class="island-dot" />
      </span>

      <Transition name="island-text" mode="out-in">
        <span :key="toast.text" class="island-label">
          {{ toast.text }}
        </span>
      </Transition>
    </div>
  </Transition>
</template>

<style scoped>
.dynamic-island-toast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--statusbar-height) + 14px);
  transform: translate3d(-50%, 0, 0);
  z-index: 60;
  pointer-events: none;

  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  max-width: min(460px, calc(100vw - 32px));
  padding: 6px 14px 6px 11px;
  border-radius: var(--radius-pill);

  background-color: var(--island-bg);
  background-image: linear-gradient(
    160deg,
    rgba(255, 255, 255, 0.14) 0%,
    rgba(255, 255, 255, 0.02) 48%,
    rgba(0, 0, 0, 0.16) 100%
  );
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  border: 1px solid var(--island-border);
  box-shadow:
    inset 0 1px 0 var(--island-highlight),
    var(--island-shadow);

  color: var(--island-text);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0.01em;
}

.dynamic-island-toast.is-error {
  border-color: rgba(255, 105, 97, 0.45);
  box-shadow:
    inset 0 1px 0 rgba(255, 170, 165, 0.25),
    0 14px 36px rgba(217, 48, 37, 0.22),
    var(--island-shadow);
  animation: island-error-shake 320ms var(--ease-apple-out);
}

.island-indicator {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  flex-shrink: 0;
  background: rgba(77, 163, 255, 0.2);
}

.dynamic-island-toast.is-success .island-indicator {
  background: rgba(76, 217, 123, 0.22);
  color: #5CE08C;
}

.dynamic-island-toast.is-error .island-indicator {
  background: rgba(255, 105, 97, 0.22);
}

.island-dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  background: #5FA8FF;
  box-shadow: 0 0 8px rgba(95, 168, 255, 0.65);
}

.dynamic-island-toast.is-error .island-dot {
  background: #FF6961;
  box-shadow: 0 0 8px rgba(255, 105, 97, 0.65);
}

.island-check {
  display: block;
}

.island-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 灵动岛弹性入场与无过冲利落收拢（包 24 三数模型） */
.island-morph-enter-active {
  transition:
    opacity 220ms var(--ease-apple-out),
    transform 340ms cubic-bezier(0.32, 1.32, 0.56, 1);
}

.island-morph-leave-active {
  transition:
    opacity 150ms ease-in,
    transform 190ms cubic-bezier(0.4, 0, 1, 1);
}

.island-morph-enter-from {
  opacity: 0;
  transform: translate3d(-50%, 10px, 0) scale(0.84, 0.74);
}

.island-morph-leave-to {
  opacity: 0;
  transform: translate3d(-50%, 8px, 0) scale(0.88, 0.8);
}

/* 内容切换：旧文本 100ms 淡出，新文本微缩放长入 */
.island-text-enter-active {
  transition:
    opacity 180ms var(--ease-apple-out) 60ms,
    transform 220ms var(--ease-apple-out) 60ms;
}

.island-text-leave-active {
  transition:
    opacity 100ms ease-in,
    transform 100ms ease-in;
}

.island-text-enter-from {
  opacity: 0;
  transform: scale(0.92);
}

.island-text-leave-to {
  opacity: 0;
  transform: scale(0.96);
}

@keyframes island-error-shake {
  0%,
  100% {
    transform: translate3d(-50%, 0, 0);
  }
  20% {
    transform: translate3d(calc(-50% - 4px), 0, 0);
  }
  45% {
    transform: translate3d(calc(-50% + 4px), 0, 0);
  }
  70% {
    transform: translate3d(calc(-50% - 2.5px), 0, 0);
  }
}
</style>
