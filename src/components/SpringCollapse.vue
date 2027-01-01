<script setup lang="ts">
import {
  SPRING_PRESETS,
  isSpringSettled,
  prefersReducedMotion,
  stepSpring,
  type SpringState,
} from '../utils/spring'

interface ActiveAnim {
  rafId: number
  state: SpringState
}

const activeAnims = new WeakMap<Element, ActiveAnim>()

function cancelAnim(el: Element): SpringState | null {
  const existing = activeAnims.get(el)
  if (!existing) return null
  cancelAnimationFrame(existing.rafId)
  activeAnims.delete(el)
  return existing.state
}

function clearInlineStyles(el: HTMLElement): void {
  el.style.height = ''
  el.style.overflow = ''
  el.style.opacity = ''
  el.style.willChange = ''
}

function onBeforeEnter(el: Element): void {
  if (prefersReducedMotion()) return
  const htmlEl = el as HTMLElement
  htmlEl.style.overflow = 'hidden'
  htmlEl.style.height = '0px'
  htmlEl.style.opacity = '0'
}

function onEnter(el: Element, done: () => void): void {
  const htmlEl = el as HTMLElement
  if (prefersReducedMotion()) {
    clearInlineStyles(htmlEl)
    done()
    return
  }

  const prev = cancelAnim(htmlEl)
  const targetH = htmlEl.scrollHeight
  if (targetH <= 0) {
    clearInlineStyles(htmlEl)
    done()
    return
  }

  htmlEl.style.overflow = 'hidden'
  htmlEl.style.willChange = 'height, opacity'

  let state: SpringState = prev ?? { value: 0, velocity: 0 }
  let lastTs: number | null = null
  const params = SPRING_PRESETS.gentle

  const step = (ts: number) => {
    if (lastTs === null) {
      lastTs = ts
      const rafId = requestAnimationFrame(step)
      activeAnims.set(htmlEl, { rafId, state })
      return
    }
    const dt = Math.max(0.001, (ts - lastTs) / 1000)
    lastTs = ts
    state = stepSpring(state, targetH, dt, params)

    const currentH = Math.max(0, state.value)
    htmlEl.style.height = `${currentH.toFixed(2)}px`
    htmlEl.style.opacity = `${Math.min(1, currentH / Math.max(1, targetH * 0.65)).toFixed(3)}`

    if (isSpringSettled(state, targetH, 0.4)) {
      activeAnims.delete(htmlEl)
      clearInlineStyles(htmlEl)
      done()
      return
    }

    const rafId = requestAnimationFrame(step)
    activeAnims.set(htmlEl, { rafId, state })
  }

  const rafId = requestAnimationFrame(step)
  activeAnims.set(htmlEl, { rafId, state })
}

function onAfterEnter(el: Element): void {
  clearInlineStyles(el as HTMLElement)
}

function onBeforeLeave(el: Element): void {
  if (prefersReducedMotion()) return
  const htmlEl = el as HTMLElement
  htmlEl.style.overflow = 'hidden'
  htmlEl.style.height = `${htmlEl.scrollHeight}px`
  htmlEl.style.opacity = '1'
}

function onLeave(el: Element, done: () => void): void {
  const htmlEl = el as HTMLElement
  if (prefersReducedMotion()) {
    clearInlineStyles(htmlEl)
    done()
    return
  }

  const prev = cancelAnim(htmlEl)
  const startH = prev ? Math.max(0, prev.value) : htmlEl.scrollHeight
  if (startH <= 0) {
    clearInlineStyles(htmlEl)
    done()
    return
  }

  htmlEl.style.overflow = 'hidden'
  htmlEl.style.willChange = 'height, opacity'

  let state: SpringState = prev ?? { value: startH, velocity: 0 }
  let lastTs: number | null = null
  // 关闭取更干脆的 snappy 档位，符合苹果开慢关快不对称时序
  const params = SPRING_PRESETS.snappy

  const step = (ts: number) => {
    if (lastTs === null) {
      lastTs = ts
      const rafId = requestAnimationFrame(step)
      activeAnims.set(htmlEl, { rafId, state })
      return
    }
    const dt = Math.max(0.001, (ts - lastTs) / 1000)
    lastTs = ts
    state = stepSpring(state, 0, dt, params)

    const currentH = Math.max(0, state.value)
    htmlEl.style.height = `${currentH.toFixed(2)}px`
    htmlEl.style.opacity = `${Math.min(1, currentH / Math.max(1, startH)).toFixed(3)}`

    if (currentH <= 0.5 || isSpringSettled(state, 0, 0.5)) {
      activeAnims.delete(htmlEl)
      clearInlineStyles(htmlEl)
      done()
      return
    }

    const rafId = requestAnimationFrame(step)
    activeAnims.set(htmlEl, { rafId, state })
  }

  const rafId = requestAnimationFrame(step)
  activeAnims.set(htmlEl, { rafId, state })
}

function onAfterLeave(el: Element): void {
  clearInlineStyles(el as HTMLElement)
}

function onCancel(el: Element): void {
  cancelAnim(el)
  clearInlineStyles(el as HTMLElement)
}
</script>

<template>
  <Transition
    :css="false"
    @before-enter="onBeforeEnter"
    @enter="onEnter"
    @after-enter="onAfterEnter"
    @enter-cancelled="onCancel"
    @before-leave="onBeforeLeave"
    @leave="onLeave"
    @after-leave="onAfterLeave"
    @leave-cancelled="onCancel"
  >
    <slot />
  </Transition>
</template>
