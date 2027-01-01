<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    variant?: 'single' | 'tab'
  }>(),
  {
    variant: 'single',
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'commit'): void
  (e: 'cancel'): void
}>()

const inputRef = ref<HTMLInputElement | null>(null)
let settled = false

function onInput(ev: Event): void {
  emit('update:modelValue', (ev.target as HTMLInputElement).value)
}

function handleCommit(): void {
  if (settled) return
  settled = true
  emit('commit')
}

function handleCancel(): void {
  if (settled) return
  settled = true
  emit('cancel')
}

onMounted(() => {
  void nextTick(() => {
    const el = inputRef.value
    if (!el) return
    el.focus()
    const dot = props.modelValue.lastIndexOf('.')
    if (dot > 0) {
      el.setSelectionRange(0, dot)
    } else {
      el.select()
    }
  })
})
</script>

<template>
  <input
    ref="inputRef"
    :value="modelValue"
    type="text"
    class="rename-input"
    :class="{ 'tab-rename': variant === 'tab' }"
    aria-label="重命名文档"
    @input="onInput"
    @keydown.enter.prevent.stop="handleCommit"
    @keydown.escape.prevent.stop="handleCancel"
    @blur="handleCommit"
    @click.stop
  />
</template>

<style scoped>
.rename-input {
  height: 24px;
  padding: 0 10px;
  font-size: var(--font-size-body, 13px);
  min-width: 160px;
  border-radius: var(--radius-pill, 999px);
}

.tab-rename {
  min-width: 80px;
  max-width: 130px;
  font-size: var(--font-size-body, 13px);
}
</style>
