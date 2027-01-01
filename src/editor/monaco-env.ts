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

function stripHash(hex: string): string {
  return hex.replace('#', '')
}

function buildLightThemeDefinition(
  preset: ThemePresetSpec,
  customTheme?: CustomThemeColors,
): monaco.editor.IStandaloneThemeData {
  const pal = preset.light
  const canvas = validHex(customTheme?.lightCanvas) ?? pal.canvas
  const text = validHex(customTheme?.lightText) ?? pal.text
  const accent = validHex(customTheme?.accent) ?? pal.accent
  const textToken = stripHash(text)
  const infoToken = stripHash(pal.semantic.info.fg)
  const successToken = stripHash(pal.semantic.success.fg)
  const warningToken = stripHash(pal.semantic.warning.fg)
  const dangerToken = stripHash(pal.semantic.danger.fg)

  return {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: stripHash(pal.muted), fontStyle: 'italic' },
      { token: 'keyword', foreground: '8B3DA8' },
      { token: 'type', foreground: infoToken },
      { token: 'identifier', foreground: textToken },
      { token: 'string', foreground: warningToken },
      { token: 'number', foreground: successToken },
      { token: 'invalid', foreground: dangerToken },
    ],
    colors: {
      'editor.background': canvas,
      'editor.foreground': text,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': withAlpha(accent, '2E'),
      'editor.inactiveSelectionBackground': withAlpha(accent, '18'),
      'editor.lineHighlightBackground': '#00000006',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': pal.muted,
      'editorLineNumber.activeForeground': pal.textSecondary,
      'editorIndentGuide.background1': '#00000012',
      'editorIndentGuide.activeBackground1': '#00000028',
      'editorWidget.background': pal.elevated,
      'editorWidget.border': '#0F172A1F',
      'editorSuggestWidget.background': pal.elevated,
      'editorSuggestWidget.border': '#0F172A1F',
      'editorSuggestWidget.selectedBackground': withAlpha(accent, '22'),
      'editorHoverWidget.background': pal.elevated,
      'editorHoverWidget.border': '#0F172A1F',
      'editorGutter.background': canvas,
      'editorOverviewRuler.border': '#0F172A12',
      'input.background': pal.control,
      'input.foreground': text,
      focusBorder: accent,
      'scrollbarSlider.background': '#0F172A24',
      'scrollbarSlider.hoverBackground': '#0F172A3D',
      'scrollbarSlider.activeBackground': '#0F172A4D',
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
  const infoToken = stripHash(pal.semantic.info.fg)
  const successToken = stripHash(pal.semantic.success.fg)
  const warningToken = stripHash(pal.semantic.warning.fg)
  const dangerToken = stripHash(pal.semantic.danger.fg)

  return {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: stripHash(pal.muted), fontStyle: 'italic' },
      { token: 'keyword', foreground: 'C99AF7' },
      { token: 'keyword.control', foreground: 'C99AF7' },
      { token: 'storage', foreground: 'C99AF7' },
      { token: 'type', foreground: successToken },
      { token: 'type.identifier', foreground: successToken },
      { token: 'function', foreground: warningToken },
      { token: 'identifier', foreground: infoToken },
      { token: 'variable', foreground: infoToken },
      { token: 'string', foreground: 'F2A97E' },
      { token: 'number', foreground: warningToken },
      { token: 'delimiter', foreground: stripHash(pal.textSecondary) },
      { token: 'invalid', foreground: dangerToken },
    ],
    colors: {
      'editor.background': canvas,
      'editor.foreground': text,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': withAlpha(accent, '3B'),
      'editor.inactiveSelectionBackground': withAlpha(accent, '20'),
      'editor.lineHighlightBackground': '#FFFFFF08',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': pal.muted,
      'editorLineNumber.activeForeground': pal.textSecondary,
      'editorIndentGuide.background1': '#FFFFFF14',
      'editorIndentGuide.activeBackground1': '#FFFFFF2A',
      'editorWidget.background': pal.elevated,
      'editorWidget.border': '#FFFFFF22',
      'editorSuggestWidget.background': pal.elevated,
      'editorSuggestWidget.border': '#FFFFFF22',
      'editorSuggestWidget.selectedBackground': withAlpha(accent, '2E'),
      'editorHoverWidget.background': pal.elevated,
      'editorHoverWidget.border': '#FFFFFF22',
      'editorGutter.background': canvas,
      'editorOverviewRuler.border': '#FFFFFF14',
      'input.background': pal.surface,
      'input.foreground': text,
      focusBorder: accent,
      'scrollbarSlider.background': '#FFFFFF26',
      'scrollbarSlider.hoverBackground': '#FFFFFF42',
      'scrollbarSlider.activeBackground': '#FFFFFF57',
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
 * 动态刷新 Monaco 日/夜主题定义并立即生效（直接对接单源 Design Token 预设与用户自定义配色，零重建实例）。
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
