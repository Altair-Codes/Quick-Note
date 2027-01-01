import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEME_PRESET_ID,
  THEME_PRESETS,
  applyThemeToDocument,
  buildThemeCssVariables,
  getThemePreset,
} from '../themes'

describe('单源主题 Token 注入 themes.ts', () => {
  it('默认经典极简已去除 #007AFF 并落地白日 #F5F5F7 与夜晚两档层级（含侧栏层级差）', () => {
    const classic = getThemePreset(DEFAULT_THEME_PRESET_ID)
    expect(classic.id).toBe('classic')
    expect(classic.light.canvas).toBe('#F5F5F7')
    expect(classic.light.elevated).toBe('#FFFFFF')
    expect(classic.light.accent.toUpperCase()).not.toBe('#007AFF')
    expect(classic.light.accent).toBe('#066698')
    expect(classic.dark.canvas).toBe('#121418')
    expect(classic.dark.sidebar).toBe('#1D2129')
    expect(classic.dark.surface).toBe('#1C1F26')
    expect(classic.dark.elevated).toBe('#252932')
    expect(classic.dark.accent).toBe('#4DC4F0')
  })

  it('三档玻璃（含 1px 边缘内描边与全周 rim 高光）、字号阶梯、滚动条与 12% 选中态变量完整注入', () => {
    const vars = buildThemeCssVariables('classic', 'light')
    expect(vars['--glass-capsule-blur']).toBe('18px')
    expect(vars['--glass-sidebar-blur']).toBe('26px')
    expect(vars['--glass-popover-blur']).toBe('34px')
    expect(vars['--glass-capsule-border-width']).toBe('1px')
    expect(vars['--glass-sidebar-border-width']).toBe('1px')
    expect(vars['--glass-popover-border-width']).toBe('1px')
    expect(vars['--glass-capsule-rim']).toBeTruthy()
    expect(vars['--glass-sidebar-rim']).toBeTruthy()
    expect(vars['--glass-capsule-rim']).not.toBe('transparent')
    expect(vars['--glass-sidebar-rim']).not.toBe('transparent')
    expect(vars['--font-size-caption']).toBe('11px')
    expect(vars['--font-size-body']).toBe('13px')
    expect(vars['--font-size-title']).toBe('15px')
    expect(vars['--selection-bg']).toContain('0.12')
    expect(vars['--selection-fg']).toBe('#066698')
    expect(vars['--selection-indicator-width']).toBe('3px')
    expect(vars['--scrollbar-thumb']).toBeTruthy()
    expect(vars['--scrollbar-thumb-hover']).toBeTruthy()
  })

  it('reducedTransparency 降级返回实色背景并清除玻璃光泽与全周高光', () => {
    const solidVars = buildThemeCssVariables('classic', 'dark', { reducedTransparency: true })
    expect(solidVars['--glass-capsule-bg']).toBe('#252932')
    expect(solidVars['--glass-sidebar-bg']).toBe('#1D2129')
    expect(solidVars['--glass-popover-bg']).toBe('#252932')
    expect(solidVars['--glass-capsule-sheen']).toBe('none')
    expect(solidVars['--glass-sidebar-sheen']).toBe('none')
    expect(solidVars['--glass-popover-sheen']).toBe('none')
    expect(solidVars['--glass-capsule-rim']).toBe('transparent')
    expect(solidVars['--glass-sidebar-rim']).toBe('transparent')
  })

  it('4 组色板均携带随色板派生的独立语义色且无 #007AFF', () => {
    expect(THEME_PRESETS.length).toBe(4)
    const classicSuccess = getThemePreset('classic').light.semantic.success.fg
    const paperSuccess = getThemePreset('paper-basalt').light.semantic.success.fg
    expect(classicSuccess).not.toBe(paperSuccess)

    for (const preset of THEME_PRESETS) {
      expect(preset.light.accent.toUpperCase()).not.toBe('#007AFF')
      expect(preset.dark.accent.toUpperCase()).not.toBe('#007AFF')
    }
  })

  it('applyThemeToDocument 支持用户自定义主题色叠加且同步更新选中态', () => {
    const vars = applyThemeToDocument('moss-pine', false, {
      accent: '#2B6CB0',
      lightCanvas: '#FAFAFA',
      darkCanvas: null,
      lightText: null,
      darkText: null,
    })
    expect(vars['--accent']).toBe('#2B6CB0')
    expect(vars['--selection-fg']).toBe('#2B6CB0')
    expect(vars['--selection-bg']).toBe('rgba(43, 108, 176, 0.12)')
    expect(vars['--bg-canvas']).toBe('#FAFAFA')
    expect(vars['--text-primary']).toBe(getThemePreset('moss-pine').light.text)
  })
})
