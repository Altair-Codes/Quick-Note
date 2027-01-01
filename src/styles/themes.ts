import type { CustomThemeColors, ThemePresetId } from '../types/models'
import {
  GENERATED_BADGE_CONTRACT,
  GENERATED_DEFAULT_PRESET_ID,
  GENERATED_GLASS_TIERS,
  GENERATED_MOTION,
  GENERATED_RADII,
  GENERATED_SELECTION_CONTRACT,
  GENERATED_THEME_PRESETS,
  GENERATED_TYPOGRAPHY,
  applyThemeCssVariables,
  buildThemeCssVariables,
  getGeneratedThemePreset,
  type GeneratedModePalette,
  type GeneratedThemeMode,
  type GeneratedThemePreset,
} from './generated-tokens'

export type ThemePresetPalette = GeneratedModePalette
export type ThemePresetSpec = GeneratedThemePreset

export const DEFAULT_THEME_PRESET_ID: ThemePresetId = GENERATED_DEFAULT_PRESET_ID
export const THEME_PRESETS: readonly ThemePresetSpec[] = GENERATED_THEME_PRESETS

export {
  GENERATED_BADGE_CONTRACT,
  GENERATED_GLASS_TIERS,
  GENERATED_MOTION,
  GENERATED_RADII,
  GENERATED_SELECTION_CONTRACT,
  GENERATED_TYPOGRAPHY,
  applyThemeCssVariables,
  buildThemeCssVariables,
}

const PRESET_MAP = new Map<string, ThemePresetSpec>(
  THEME_PRESETS.map((preset) => [preset.id, preset]),
)

export function isValidThemePresetId(id: unknown): id is ThemePresetId {
  return typeof id === 'string' && PRESET_MAP.has(id)
}

export function getThemePreset(id?: string | null): ThemePresetSpec {
  return getGeneratedThemePreset(id)
}

export function prefersReducedTransparency(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches
}

function validHex(value?: string | null): string | null {
  if (!value) return null
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : null
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.slice(1)
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/**
 * 单一事实源主题注入入口：
 * 由 `generated-tokens.ts` 计算完整 CSS 变量（含 4 组色板、家族青蓝、白日 #F5F5F7 画布、
 * 夜晚两档层级、派生语义色、三档玻璃、字号、滚动条与选中态），统一写入 `:root`，
 * 并在用户配置了自定义主题色时叠加覆盖。
 */
export function applyThemeToDocument(
  presetId: string | null | undefined,
  isDark: boolean,
  customTheme?: CustomThemeColors | null,
  reducedTransparency = prefersReducedTransparency(),
): Record<string, string> {
  const mode: GeneratedThemeMode = isDark ? 'dark' : 'light'
  const preset = getThemePreset(presetId)
  const vars = buildThemeCssVariables(preset.id, mode, { reducedTransparency })

  // 顶栏轻玻璃背景与悬浮侧栏主画布景深边缘色
  const pal = preset[mode]
  const titlebarGlassBg = reducedTransparency
    ? pal.titlebar
    : isDark
      ? hexToRgba(pal.titlebar, 0.78)
      : hexToRgba(pal.titlebar, 0.76)

  vars['--bg-titlebar-glass'] = titlebarGlassBg
  vars['--canvas-depth-edge'] = isDark
    ? 'rgba(0, 0, 0, 0.28)'
    : 'rgba(15, 23, 42, 0.045)'
  vars['--canvas-floating-shadow'] = isDark
    ? '0 10px 30px rgba(0, 0, 0, 0.42)'
    : '0 4px 18px rgba(15, 23, 42, 0.06)'

  if (customTheme) {
    const accent = validHex(customTheme.accent)
    if (accent) {
      const selBg = hexToRgba(accent, GENERATED_SELECTION_CONTRACT.backgroundOpacity)
      vars['--accent'] = accent
      vars['--accent-hover'] = accent
      vars['--accent-soft'] = selBg
      vars['--selection-bg'] = selBg
      vars['--selection-fg'] = accent
      vars['--selection-indicator'] = accent
      vars['--bg-tree-selected'] = selBg
    }

    const canvas = validHex(isDark ? customTheme.darkCanvas : customTheme.lightCanvas)
    if (canvas) {
      vars['--bg-canvas'] = canvas
    }

    const text = validHex(isDark ? customTheme.darkText : customTheme.lightText)
    if (text) {
      vars['--text-primary'] = text
    }
  }

  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.dataset.theme = mode
    root.dataset.preset = preset.id
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value)
    }
  }

  return vars
}
