<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    toast: { text: string; isError: boolean } | null
    saving?: boolean
  }>(),
  {
    saving: false,
  },
)

type IslandState = 'progress' | 'success' | 'error' | 'info'

const visibleText = computed(() => {
  if (props.toast) return props.toast.text
  if (props.saving) return '正在保存…'
  return ''
})

const isVisible = computed(() => Boolean(props.toast || props.saving))

const islandState = computed<IslandState>(() => {
  if (props.toast) {
    if (props.toast.isError) return 'error'
    if (/(正在|保存中|处理中|加载中|同步中|下载中|校验中|检查中)/.test(props.toast.text)) {
      return 'progress'
    }
    if (/(已保存|已复制|已恢复|已还原|已切换|已加入|已同步|已回滚|已替换|已删除|完成)/.test(props.toast.text)) {
      return 'success'
    }
    return 'info'
  }
  if (props.saving) return 'progress'
  return 'info'
})

// 递增序列号确保重复触发成功或失败态时重播描边与轻抖动效
const animNonce = ref(0)
watch(
  () => `${visibleText.value}:${islandState.value}`,
  () => {
    if (isVisible.value) {
      animNonce.value += 1
    }
  },
)
</script>

<template>
  <Transition name="island-morph">
    <div
      v-if="isVisible"
      :key="islandState === 'error' ? `err-${animNonce}` : 'island'"
      class="dynamic-island-toast"
      :class="`is-${islandState}`"
      :role="islandState === 'error' ? 'alert' : 'status'"
      aria-live="polite"
    >
      <span class="island-indicator" aria-hidden="true">
        <!-- 进行中 / 保存中：弹性旋转弧线 -->
        <svg
          v-if="islandState === 'progress'"
          class="island-spinner"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
        >
          <circle
            cx="8"
            cy="8"
            r="5.5"
            stroke="currentColor"
            stroke-opacity="0.24"
            stroke-width="1.8"
          />
          <path
            d="M8 2.5A5.5 5.5 0 0 1 13.5 8"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>

        <!-- 成功态：SVG 对勾描边动画 -->
        <svg
          v-else-if="islandState === 'success'"
          :key="`ok-${animNonce}`"
          class="island-check-svg"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
        >
          <path
            class="island-check-path"
            d="M3.2 8.4L6.6 11.7L12.9 4.8"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>

        <!-- 失败态：感叹标记 -->
        <svg
          v-else-if="islandState === 'error'"
          width="11"
          height="11"
          viewBox="0 0 16 16"
          fill="none"
        >
          <line
            x1="8"
            y1="3.8"
            x2="8"
            y2="9.2"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
          />
          <circle cx="8" cy="12" r="1.1" fill="currentColor" />
        </svg>

        <span v-else class="island-dot" />
      </span>

      <Transition name="island-text" mode="out-in">
        <span :key="visibleText" class="island-label">
          {{ visibleText }}
        </span>
      </Transition>

      <!-- 进行中状态底部微光进度条（弹性伸展伴随视觉进度） -->
      <span v-if="islandState === 'progress'" class="island-progress-track" aria-hidden="true">
        <span class="island-progress-bar" />
      </span>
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
  overflow: hidden;

  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  min-width: 112px;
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
  backdrop-filter: var(--glass-popover-filter);
  -webkit-backdrop-filter: var(--glass-popover-filter);
  border: 1px solid var(--island-border);
  box-shadow:
    inset 0 1px 0 var(--island-highlight),
    var(--island-shadow);

  color: var(--island-text);
  font-size: var(--font-size-body, 13px);
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0.01em;
  transition:
    padding 320ms cubic-bezier(0.22, 1.24, 0.36, 1),
    min-width 320ms cubic-bezier(0.22, 1.24, 0.36, 1),
    border-color 220ms ease,
    box-shadow 220ms ease;
}

/* 保存 / 进行中：胶囊弹性伸展 */
.dynamic-island-toast.is-progress {
  min-width: 158px;
  padding: 7px 18px 8px 13px;
  border-color: color-mix(in srgb, var(--accent) 42%, var(--island-border));
}

.dynamic-island-toast.is-success {
  border-color: color-mix(in srgb, var(--success) 42%, var(--island-border));
}

/* 失败态：精确 4px × 2 轻抖反馈 */
.dynamic-island-toast.is-error {
  border-color: color-mix(in srgb, var(--danger) 55%, var(--island-border));
  box-shadow:
    inset 0 1px 0 rgba(255, 190, 185, 0.24),
    0 12px 32px color-mix(in srgb, var(--danger) 24%, transparent),
    var(--island-shadow);
  animation: island-error-shake 340ms var(--ease-apple-out);
}

.island-indicator {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--accent) 24%, transparent);
  color: var(--accent);
  transition: background-color 200ms ease, color 200ms ease;
}

.dynamic-island-toast.is-success .island-indicator {
  background: color-mix(in srgb, var(--success) 24%, transparent);
  color: var(--success);
}

.dynamic-island-toast.is-error .island-indicator {
  background: color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
}

.island-dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 65%, transparent);
}

.island-spinner {
  animation: island-spin 0.8s linear infinite;
}

.island-check-svg {
  display: block;
}

.island-check-path {
  stroke-dasharray: 18;
  stroke-dashoffset: 18;
  animation: island-check-draw 280ms var(--ease-apple-out) 60ms forwards;
}

.island-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.island-progress-track {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 2px;
  height: 2px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
}

.island-progress-bar {
  display: block;
  width: 42%;
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--accent);
  animation: island-progress-glide 1.15s var(--ease-apple-out) infinite;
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

@keyframes island-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes island-check-draw {
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes island-progress-glide {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(260%);
  }
}

/* 精确 4px × 2 轻抖 */
@keyframes island-error-shake {
  0%,
  100% {
    transform: translate3d(-50%, 0, 0);
  }
  20% {
    transform: translate3d(calc(-50% - 4px), 0, 0);
  }
  40% {
    transform: translate3d(calc(-50% + 4px), 0, 0);
  }
  60% {
    transform: translate3d(calc(-50% - 4px), 0, 0);
  }
  80% {
    transform: translate3d(calc(-50% + 4px), 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dynamic-island-toast,
  .island-morph-enter-active,
  .island-morph-leave-active,
  .island-text-enter-active,
  .island-text-leave-active {
    transition: none;
    animation: none;
  }

  .island-spinner,
  .island-progress-bar {
    animation: none;
  }

  .island-check-path {
    stroke-dashoffset: 0;
    animation: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .dynamic-island-toast {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-image: none;
    background-color: var(--island-solid-bg, var(--bg-elevated));
    color: var(--island-text);
    border-color: var(--island-border);
  }
}
</style>
