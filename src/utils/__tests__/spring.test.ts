import { describe, expect, it } from 'vitest'
import {
  SPRING_PRESETS,
  getSpringPreset,
  isSpringSettled,
  prefersReducedMotion,
  runThemeWaveTransition,
  springFromDurationBounce,
  stepSpring,
  type SpringState,
} from '../spring'
import { GENERATED_SPRINGS } from '../../styles/generated-tokens'

describe('物理弹簧引擎 spring.ts', () => {
  it('springFromDurationBounce 正确换算刚度与阻尼并保护极端参数', () => {
    const standard = springFromDurationBounce(0.35, 0.14)
    expect(standard.stiffness).toBeGreaterThan(300)
    expect(standard.damping).toBeGreaterThan(20)
    expect(standard.mass).toBe(1)

    // 极端 bounce >= 1 或非正时长仍保持正阻尼与正刚度
    const extreme = springFromDurationBounce(-2, 1.8)
    expect(extreme.stiffness).toBeGreaterThan(0)
    expect(extreme.damping).toBeGreaterThan(0)
    expect(Number.isFinite(extreme.stiffness)).toBe(true)
    expect(Number.isFinite(extreme.damping)).toBe(true)
  })

  it('SPRING_PRESETS 严格绑定单源三档预设（snappy / gentle / bouncy）', () => {
    for (const key of ['snappy', 'gentle', 'bouncy'] as const) {
      const preset = getSpringPreset(key)
      expect(preset.stiffness).toBe(GENERATED_SPRINGS[key].stiffness)
      expect(preset.damping).toBe(GENERATED_SPRINGS[key].damping)
      expect(preset.mass).toBe(GENERATED_SPRINGS[key].mass)
    }
    expect(SPRING_PRESETS.snappy.stiffness).toBeGreaterThan(SPRING_PRESETS.gentle.stiffness)
    expect(SPRING_PRESETS.gentle.stiffness).toBeGreaterThan(SPRING_PRESETS.bouncy.stiffness)
  })

  it('stepSpring 正常收敛至目标值', () => {
    const params = SPRING_PRESETS.gentle
    let state: SpringState = { value: 0, velocity: 0 }
    const dt = 1 / 60

    for (let i = 0; i < 180; i++) {
      state = stepSpring(state, 120, dt, params)
    }

    expect(isSpringSettled(state, 120, 0.1)).toBe(true)
    expect(Math.abs(state.value - 120)).toBeLessThan(0.1)
  })

  it('中途更换目标继承当前速度并平滑掉头', () => {
    const params = SPRING_PRESETS.gentle
    let state: SpringState = { value: 0, velocity: 0 }
    const dt = 1 / 60

    // 向 200 加速若干帧，获取明显的正向速度
    for (let i = 0; i < 8; i++) {
      state = stepSpring(state, 200, dt, params)
    }
    expect(state.velocity).toBeGreaterThan(200)
    const midValue = state.value

    // 半路把目标切回 0，第一帧因惯性仍保留速度平滑减速，随后反向收敛至 0
    const nextStep = stepSpring(state, 0, dt, params)
    expect(nextStep.value).toBeGreaterThan(midValue * 0.5)
    expect(nextStep.velocity).toBeLessThan(state.velocity)

    let reversed = nextStep
    for (let i = 0; i < 180; i++) {
      reversed = stepSpring(reversed, 0, dt, params)
    }
    expect(isSpringSettled(reversed, 0, 0.1)).toBe(true)
  })

  it('超大 dt 与零/负阻尼具备数值稳定保护，不发散为 NaN/Infinity', () => {
    const zeroDamping = { stiffness: 320, damping: 0, mass: 1 }
    let state: SpringState = { value: 0, velocity: 0 }

    // 模拟切后台回前台 10 秒超大帧间隔
    state = stepSpring(state, 100, 10, zeroDamping)
    expect(Number.isFinite(state.value)).toBe(true)
    expect(Number.isFinite(state.velocity)).toBe(true)

    for (let i = 0; i < 400; i++) {
      state = stepSpring(state, 100, 1 / 60, { stiffness: 320, damping: -10, mass: 1 })
    }
    expect(Number.isFinite(state.value)).toBe(true)
    expect(Math.abs(state.value - 100)).toBeLessThan(2)
  })

  it('非浏览器环境安全降级 prefersReducedMotion 与 runThemeWaveTransition', async () => {
    expect(typeof prefersReducedMotion()).toBe('boolean')
    let applied = false
    await runThemeWaveTransition(null, () => {
      applied = true
    })
    expect(applied).toBe(true)
  })
})
