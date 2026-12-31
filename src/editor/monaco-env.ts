import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import { getThemePreset, type ThemePresetSpec } from '../styles/themes'
import type { CustomThemeColors, ThemePresetId } from '../types/models'

let initialized = false

function validHex(value?: string | null): string | null {
  if (!value) return null
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : null
}

function withAlpha(hex: string, alphaHex: string): string {
  return `${hex}${alphaHex}`
}

function buildLightThemeDefinition(
  preset: ThemePresetSpec,
  customTheme?: CustomThemeColors,
): monaco.editor.IStandaloneThemeData {
  const pal = preset.light
  const canvas = validHex(customTheme?.lightCanvas) ?? pal.canvas
  const text = validHex(customTheme?.lightText) ?? pal.text
  const accent = validHex(customTheme?.accent) ?? pal.accent
  const textToken = text.replace('#', '')

  return {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: pal.muted.replace('#', ''), fontStyle: 'italic' },
      { token: 'keyword', foreground: '9A42B8' },
      { token: 'type', foreground: '0969DA' },
      { token: 'identifier', foreground: textToken },
      { token: 'string', foreground: 'B35900' },
      { token: 'number', foreground: '0550AE' },
    ],
    colors: {
      'editor.background': canvas,
      'editor.foreground': text,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': withAlpha(accent, '30'),
      'editor.inactiveSelectionBackground': withAlpha(accent, '1A'),
      'editor.lineHighlightBackground': '#00000006',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': pal.muted,
      'editorLineNumber.activeForeground': pal.textSecondary,
      'editorIndentGuide.background1': '#00000012',
      'editorIndentGuide.activeBackground1': '#00000028',
      'editorWidget.background': pal.surface,
      'editorWidget.border': '#0000001A',
      'editorSuggestWidget.background': pal.surface,
      'editorSuggestWidget.border': '#0000001A',
      'editorSuggestWidget.selectedBackground': withAlpha(accent, '24'),
      'editorHoverWidget.background': pal.surface,
      'editorHoverWidget.border': '#0000001A',
      'input.background': canvas,
      'input.foreground': text,
      focusBorder: accent,
      'scrollbarSlider.background': '#00000018',
      'scrollbarSlider.hoverBackground': '#0000002B',
      'scrollbarSlider.activeBackground': '#0000003D',
    },
  }
}

function buildDarkThemeDefinition(
  preset: ThemePresetSpec,
  customTheme?: CustomThemeColors,
): monaco.editor.IStandaloneThemeData {
  const pal = preset.dark
  const canvas = validHex(customTheme?.darkCanvas) ?? pal.canvas
  const text = validHex(customTheme?.darkText) ?? pal.text
  const accent = validHex(customTheme?.accent) ?? pal.accent

  return {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: pal.muted.replace('#', ''), fontStyle: 'italic' },
      { token: 'keyword', foreground: 'C99AF7' },
      { token: 'keyword.control', foreground: 'C99AF7' },
      { token: 'storage', foreground: 'C99AF7' },
      { token: 'type', foreground: '7EE0A6' },
      { token: 'type.identifier', foreground: '7EE0A6' },
      { token: 'function', foreground: 'F2C57E' },
      { token: 'identifier', foreground: '7AC7F5' },
      { token: 'variable', foreground: '7AC7F5' },
      { token: 'string', foreground: 'F2A97E' },
      { token: 'number', foreground: 'E2B86B' },
      { token: 'delimiter', foreground: 'C8CDD6' },
    ],
    colors: {
      'editor.background': canvas,
      'editor.foreground': text,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': withAlpha(accent, '42'),
      'editor.inactiveSelectionBackground': withAlpha(accent, '24'),
      'editor.lineHighlightBackground': '#FFFFFF08',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': pal.muted,
      'editorLineNumber.activeForeground': pal.textSecondary,
      'editorIndentGuide.background1': '#FFFFFF14',
      'editorIndentGuide.activeBackground1': '#FFFFFF2A',
      'editorWidget.background': pal.surface,
      'editorWidget.border': '#FFFFFF1F',
      'editorSuggestWidget.background': pal.surface,
      'editorSuggestWidget.border': '#FFFFFF1F',
      'editorSuggestWidget.selectedBackground': withAlpha(accent, '36'),
      'editorHoverWidget.background': pal.surface,
      'editorHoverWidget.border': '#FFFFFF1F',
      'input.background': canvas,
      'input.foreground': text,
      focusBorder: accent,
      'scrollbarSlider.background': '#FFFFFF1A',
      'scrollbarSlider.hoverBackground': '#FFFFFF2C',
      'scrollbarSlider.activeBackground': '#FFFFFF3D',
    },
  }
}

export function initMonacoOfflineEnvironment(): void {
  if (initialized) return
  initialized = true

  ;(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === 'json') return new jsonWorker()
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
      if (label === 'typescript' || label === 'javascript') return new tsWorker()
      return new editorWorker()
    },
  }

  const classicPreset = getThemePreset('classic')
  monaco.editor.defineTheme('frostnote-light', buildLightThemeDefinition(classicPreset))
  monaco.editor.defineTheme('frostnote-dark', buildDarkThemeDefinition(classicPreset))
}

/**
 * 动态刷新 Monaco 日/夜主题定义并立即生效（融合自然预设色板与用户自定义配色，零重建实例）。
 */
export function syncMonacoTheme(
  isDark: boolean,
  presetId: ThemePresetId,
  customTheme?: CustomThemeColors,
): void {
  const preset = getThemePreset(presetId)
  monaco.editor.defineTheme('frostnote-light', buildLightThemeDefinition(preset, customTheme))
  monaco.editor.defineTheme('frostnote-dark', buildDarkThemeDefinition(preset, customTheme))
  monaco.editor.setTheme(isDark ? 'frostnote-dark' : 'frostnote-light')
}
