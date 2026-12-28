import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'

let initialized = false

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

  // 浅色纸感主题：精准对齐 01-日常编辑.png
  monaco.editor.defineTheme('frostnote-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8C959F', fontStyle: 'italic' },
      { token: 'keyword', foreground: '9A42B8' },
      { token: 'type', foreground: '0969DA' },
      { token: 'identifier', foreground: '1D1D1F' },
      { token: 'string', foreground: 'B35900' },
      { token: 'number', foreground: '0550AE' },
    ],
    colors: {
      'editor.background': '#FFFFFF',
      'editor.foreground': '#1D1D1F',
      'editorCursor.foreground': '#007AFF',
      'editor.selectionBackground': '#CCE4FF',
      'editor.inactiveSelectionBackground': '#E4EEF9',
      'editor.lineHighlightBackground': '#00000006',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#A9B0BA',
      'editorLineNumber.activeForeground': '#4E5663',
      'editorIndentGuide.background1': '#E8ECF1',
      'editorIndentGuide.activeBackground1': '#C5D0DC',
      'editorWidget.background': '#F7F9FC',
      'editorWidget.border': '#DCE2EA',
      'scrollbarSlider.background': '#00000018',
      'scrollbarSlider.hoverBackground': '#0000002B',
      'scrollbarSlider.activeBackground': '#0000003D',
    },
  })

  // 深色炭灰代码主题：精准对齐 02-代码编辑.png (#1C1D20 画布 + 柔青/淡紫/暖桃/薄荷绿语法)
  monaco.editor.defineTheme('frostnote-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6F7785', fontStyle: 'italic' },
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
      'editor.background': '#1C1D20',
      'editor.foreground': '#E4E7EC',
      'editorCursor.foreground': '#4DA3FF',
      'editor.selectionBackground': '#2D527C99',
      'editor.inactiveSelectionBackground': '#2A384B66',
      'editor.lineHighlightBackground': '#FFFFFF07',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#5B6270',
      'editorLineNumber.activeForeground': '#AEB6C4',
      'editorIndentGuide.background1': '#2A2D33',
      'editorIndentGuide.activeBackground1': '#404652',
      'editorWidget.background': '#23262C',
      'editorWidget.border': '#343944',
      'scrollbarSlider.background': '#FFFFFF1A',
      'scrollbarSlider.hoverBackground': '#FFFFFF2C',
      'scrollbarSlider.activeBackground': '#FFFFFF3D',
    },
  })
}
