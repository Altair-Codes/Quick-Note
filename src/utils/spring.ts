import {
  GENERATED_SPRINGS,
  type GeneratedSpringPresetName,
} from '../styles/generated-tokens'

export interface SpringParams {
  stiffness: number
  damping: number
  mass?: number
}

export type SpringPresetName = GeneratedSpringPresetName

export interface SpringState {
  value: number
  velocity: number
}

const MAX_DT_SECONDS = 0.05
const MAX_SUBSTEP_SECONDS = 1 / 240
const MIN_DURATION_SECONDS = 0.05
const MIN_BOUNCE = -0.95
const MAX_BOUNCE = 0.95

/**
 * SwiftUI `spring(duration:bounce:)` 同源物理换算：
 * k = (2π / T)^2, c = 4π * (1 - bounce) / T
 * 内置下限与阻尼保护，避免非正时长或零/负阻尼导致发散。
 */
export function springFromDurationBounce(duration: number, bounce: number): SpringParams {
  const safeDuration = Number.isFinite(duration)
    ? Math.max(MIN_DURATION_SECONDS, duration)
    : 0.4
  const clampedBounce = Number.isFinite(bounce)
    ? Math.min(MAX_BOUNCE, Math.max(MIN_BOUNCE, bounce))
    : 0.15

  const omega = (2 * Math.PI) / safeDuration
  const stiffness = omega * omega
  const damping = Math.max(0.05, (4 * Math.PI * (1 - clampedBounce)) / safeDuration)

  return {
    stiffness,
    damping,
    mass: 1,
  }
}

/**
 * 全仓唯一三档物理弹簧预设，直接绑定单一事实源 `GENERATED_SPRINGS`：
 * - `snappy`：按钮按压回弹、开关切换、轻抖恢复（duration 0.22 / bounce 0.10）
 * - `gentle`：分段胶囊滑块、标签 FLIP 指示器、目录树展开/折叠（duration 0.35 / bounce 0.14）
 * - `bouncy`：灵动岛形态伸展、成功对勾弹出、拖放回弹（duration 0.42 / bounce 0.22）
 */
export const SPRING_PRESETS: Readonly<Record<SpringPresetName, Readonly<SpringParams>>> = {
  snappy: {
    stiffness: GENERATED_SPRINGS.snappy.stiffness,
    damping: GENERATED_SPRINGS.snappy.damping,
    mass: GENERATED_SPRINGS.snappy.mass,
  },
  gentle: {
    stiffness: GENERATED_SPRINGS.gentle.stiffness,
    damping: GENERATED_SPRINGS.gentle.damping,
    mass: GENERATED_SPRINGS.gentle.mass,
  },
  bouncy: {
    stiffness: GENERATED_SPRINGS.bouncy.stiffness,
    damping: GENERATED_SPRINGS.bouncy.damping,
    mass: GENERATED_SPRINGS.bouncy.mass,
  },
}

export function getSpringPreset(name: SpringPresetName): SpringParams {
  return SPRING_PRESETS[name]
}

/**
 * 阻尼谐振子步进函数（引擎与 DOM 解耦）：
 * - 完整继承当前速度 state.velocity，中途更换 target 绝不清零速度，自然掉头；
 * - 对异常大帧间隔 dt 做上限钳制（防切后台回前台数值爆掉）；
 * - 对零/负阻尼做最小安全阻尼保护，确保始终数值稳定收敛；
 * - 内部按 240Hz 子步长采用半隐式欧拉积分，高刚度弹簧也稳定不发散。
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dt: number,
  params: SpringParams,
): SpringState {
  const curValue = Number.isFinite(state.value) ? state.value : target
  const curVelocity = Number.isFinite(state.velocity) ? state.velocity : 0

  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(target)) {
    return { value: curValue, velocity: curVelocity }
  }

  const mass = Number.isFinite(params.mass) && (params.mass ?? 1) > 0 ? (params.mass ?? 1) : 1
  const stiffness =
    Number.isFinite(params.stiffness) && params.stiffness > 0
      ? params.stiffness
      : SPRING_PRESETS.gentle.stiffness
  const minSafeDamping = 2 * Math.sqrt(stiffness * mass) * 0.05
  const damping =
    Number.isFinite(params.damping) && params.damping > 0
      ? params.damping
      : minSafeDamping

  const clampedDt = Math.min(dt, MAX_DT_SECONDS)
  const steps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP_SECONDS))
  const h = clampedDt / steps

  let x = curValue
  let v = curVelocity

  for (let i = 0; i < steps; i++) {
    const force = -stiffness * (x - target) - damping * v
    const accel = force / mass
    v += accel * h
    x += v * h
  }

  return { value: x, velocity: v }
}

/**
 * 判定弹簧是否已收敛至目标容差内。
 */
export function isSpringSettled(
  state: SpringState,
  target: number,
  eps = 0.01,
): boolean {
  const safeEps = Number.isFinite(eps) && eps > 0 ? eps : 0.01
  const velocityEps = safeEps * 10
  return (
    Math.abs(state.value - target) <= safeEps &&
    Math.abs(state.velocity) <= velocityEps
  )
}

/**
 * 安全检测系统「减少动态效果」无障碍偏好（兼容 Node/Vitest 环境）。
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface ViewTransitionHandle {
  finished: Promise<void>
}

interface MaybeViewTransitionDocument {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionHandle
}

let themeWaveSeq = 0
let themeFadeTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 使用 View Transitions API 从触发按钮中心画圆扩散切换主题；
 * 若开启 prefers-reduced-motion 则直接执行；若浏览器不支持 API 则叠加短暂 `.theme-fading` 过渡。
 */
export async function runThemeWaveTransition(
  originEl: HTMLElement | null,
  apply: () => void | Promise<void>,
): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    await apply()
    return
  }

  if (prefersReducedMotion()) {
    await apply()
    return
  }

  const doc = document as unknown as MaybeViewTransitionDocument
  const root = document.documentElement

  if (typeof doc.startViewTransition !== 'function') {
    root.classList.add('theme-fading')
    try {
      await apply()
    } finally {
      if (themeFadeTimer) clearTimeout(themeFadeTimer)
      themeFadeTimer = setTimeout(() => {
        root.classList.remove('theme-fading')
        themeFadeTimer = null
      }, 220)
    }
    return
  }

  let x = window.innerWidth / 2
  let y = window.innerHeight / 2
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const rect = originEl.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      x = rect.left + rect.width / 2
      y = rect.top + rect.height / 2
    }
  }

  const maxDx = Math.max(x, window.innerWidth - x)
  const maxDy = Math.max(y, window.innerHeight - y)
  const radius = Math.hypot(maxDx, maxDy)

  const seq = ++themeWaveSeq
  root.style.setProperty('--vt-x', `${x.toFixed(1)}px`)
  root.style.setProperty('--vt-y', `${y.toFixed(1)}px`)
  root.style.setProperty('--vt-r', `${radius.toFixed(1)}px`)

  try {
    const transition = doc.startViewTransition.call(document, async () => {
      await apply()
    })
    await transition.finished
  } catch {
    // 若转场被快速连点打断，状态回调已由上层处理或在此兜底静默恢复
  } finally {
    if (seq === themeWaveSeq) {
      root.style.removeProperty('--vt-x')
      root.style.removeProperty('--vt-y')
      root.style.removeProperty('--vt-r')
    }
  }
}
