import * as monaco from 'monaco-editor'
import { initMonacoOfflineEnvironment } from './monaco-env'
import { registerSnippetsAndSymbolCompletion } from './snippets-and-spell'
import { clearSoftHistory, getMark, setMark } from './pro-editing'

export type PaneSlot = 0 | 1 | 2 | 3

const modelRegistry = new Map<string, monaco.editor.ITextModel>()
const activeEditorRefs = new Map<PaneSlot, monaco.editor.IStandaloneCodeEditor>()
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState>()
let focusedPane: PaneSlot = 0

export function ensureMonacoModel(
  docId: string,
  initialValue: string,
  languageId: string,
): monaco.editor.ITextModel {
  initMonacoOfflineEnvironment()
  registerSnippetsAndSymbolCompletion()

  const existing = modelRegistry.get(docId)
  if (existing && !existing.isDisposed()) {
    return existing
  }
  const uri = monaco.Uri.parse(`inmemory://frostnote/${encodeURIComponent(docId)}`)
  const old = monaco.editor.getModel(uri)
  if (old) {
    old.dispose()
  }
  const model = monaco.editor.createModel(initialValue, languageId, uri)
  model.setEOL(monaco.editor.EndOfLineSequence.LF)
  modelRegistry.set(docId, model)
  return model
}

export function getMonacoModel(docId: string): monaco.editor.ITextModel | null {
  const m = modelRegistry.get(docId)
  return m && !m.isDisposed() ? m : null
}

export function setModelContentExternally(docId: string, text: string): void {
  const model = getMonacoModel(docId)
  if (!model) return
  if (model.getValue() === text) return
  // 使用 pushEditOperations 保留撤销历史并尽量稳定光标
  const fullRange = model.getFullModelRange()
  model.pushEditOperations([], [{ range: fullRange, text }], () => null)
}

export function setModelLanguage(docId: string, languageId: string): void {
  const model = getMonacoModel(docId)
  if (!model) return
  monaco.editor.setModelLanguage(model, languageId)
}

export function disposeMonacoModel(docId: string): void {
  const model = modelRegistry.get(docId)
  if (model && !model.isDisposed()) {
    model.dispose()
  }
  modelRegistry.delete(docId)
  clearSoftHistory(docId)
  for (const slot of [0, 1, 2, 3] as PaneSlot[]) {
    viewStates.delete(`${slot}:${docId}`)
  }
}

export function registerPaneEditor(
  pane: PaneSlot,
  editor: monaco.editor.IStandaloneCodeEditor | null,
): void {
  if (editor) {
    activeEditorRefs.set(pane, editor)
  } else {
    activeEditorRefs.delete(pane)
  }
}

export function setFocusedPane(pane: PaneSlot): void {
  focusedPane = pane
}

export function getFocusedPane(): PaneSlot {
  return focusedPane
}

export function getPaneEditor(pane: PaneSlot): monaco.editor.IStandaloneCodeEditor | null {
  return activeEditorRefs.get(pane) ?? null
}

export function getFocusedEditor(): monaco.editor.IStandaloneCodeEditor | null {
  return (
    activeEditorRefs.get(focusedPane) ??
    activeEditorRefs.get(0) ??
    activeEditorRefs.get(1) ??
    activeEditorRefs.get(2) ??
    activeEditorRefs.get(3) ??
    null
  )
}

export function focusActiveEditor(): void {
  getFocusedEditor()?.focus()
}

export interface FocusedEditorViewSnapshot {
  pane: PaneSlot
  viewState: monaco.editor.ICodeEditorViewState | null
}

export function captureFocusedEditorViewSnapshot(): FocusedEditorViewSnapshot | null {
  const ed = getFocusedEditor()
  if (!ed) return null
  return {
    pane: focusedPane,
    viewState: ed.saveViewState(),
  }
}

export function restoreFocusedEditorViewSnapshot(
  snapshot: FocusedEditorViewSnapshot | null,
): void {
  const ed = (snapshot ? activeEditorRefs.get(snapshot.pane) : null) ?? getFocusedEditor()
  if (!ed) return
  if (snapshot?.viewState) {
    ed.restoreViewState(snapshot.viewState)
  }
  ed.focus()
}

export function focusPaneBySlot(pane: PaneSlot): void {
  const ed = activeEditorRefs.get(pane)
  if (ed) {
    focusedPane = pane
    ed.focus()
  }
}

export function savePaneViewState(
  pane: PaneSlot,
  docId: string,
  editor: monaco.editor.IStandaloneCodeEditor,
): void {
  const state = editor.saveViewState()
  if (state) {
    viewStates.set(`${pane}:${docId}`, state)
  }
}

export function restorePaneViewState(
  pane: PaneSlot,
  docId: string,
  editor: monaco.editor.IStandaloneCodeEditor,
): boolean {
  const state = viewStates.get(`${pane}:${docId}`)
  if (state) {
    editor.restoreViewState(state)
    return true
  }
  return false
}

export function getWordAtFocusedCursor(): string {
  const editor = getFocusedEditor()
  if (!editor) return ''
  const model = editor.getModel()
  const pos = editor.getPosition()
  if (!model || !pos) return ''
  const sel = editor.getSelection()
  if (sel && !sel.isEmpty()) {
    return model.getValueInRange(sel).trim()
  }
  return model.getWordAtPosition(pos)?.word ?? ''
}

export function insertTextAtFocusedEditor(text: string): boolean {
  const editor = getFocusedEditor()
  if (!editor) return false
  const selections = editor.getSelections()
  if (!selections || selections.length === 0) return false
  const edits = selections.map((range) => ({ range, text, forceMoveMarkers: true }))
  editor.executeEdits('frostnote-insert', edits)
  editor.focus()
  return true
}

export function selectBookmarkedLines(lines: number[]): void {
  const editor = getFocusedEditor()
  const model = editor?.getModel()
  if (!editor || !model || lines.length === 0) return
  const sels = lines
    .filter((ln) => ln >= 1 && ln <= model.getLineCount())
    .map((ln) => new monaco.Selection(ln, 1, ln, model.getLineMaxColumn(ln)))
  if (sels.length > 0) {
    editor.setSelections(sels)
    editor.revealLineInCenter(sels[0].startLineNumber)
    editor.focus()
  }
}

export function incrementalFindInFocusedEditor(query: string, backwards = false): boolean {
  const editor = getFocusedEditor()
  const model = editor?.getModel()
  if (!editor || !model || !query) return false
  const pos = editor.getPosition() ?? { lineNumber: 1, column: 1 }
  const match = backwards
    ? model.findPreviousMatch(query, pos, false, false, null, false)
    : model.findNextMatch(query, pos, false, false, null, false)
  if (!match) return false
  editor.setSelection(match.range)
  editor.revealRangeInCenter(match.range)
  return true
}

export function runMarkAction(
  docId: string,
  action: 'set' | 'selectTo' | 'swap' | 'deleteTo',
): boolean {
  const editor = getFocusedEditor()
  const pos = editor?.getPosition()
  if (!editor || !pos) return false

  if (action === 'set') {
    setMark(docId, pos.lineNumber, pos.column)
    return true
  }

  const mark = getMark(docId)
  if (!mark) return false

  if (action === 'selectTo') {
    editor.setSelection(
      new monaco.Selection(mark.lineNumber, mark.column, pos.lineNumber, pos.column),
    )
    editor.focus()
    return true
  }

  if (action === 'swap') {
    setMark(docId, pos.lineNumber, pos.column)
    editor.setPosition({ lineNumber: mark.lineNumber, column: mark.column })
    editor.revealPositionInCenter(mark)
    editor.focus()
    return true
  }

  if (action === 'deleteTo') {
    const startBefore =
      mark.lineNumber < pos.lineNumber ||
      (mark.lineNumber === pos.lineNumber && mark.column <= pos.column)
    const range = startBefore
      ? new monaco.Range(mark.lineNumber, mark.column, pos.lineNumber, pos.column)
      : new monaco.Range(pos.lineNumber, pos.column, mark.lineNumber, mark.column)
    editor.executeEdits('frostnote-mark-delete', [{ range, text: '' }])
    editor.focus()
    return true
  }

  return false
}

export function computeTextStats(text: string): { wordCount: number; charCount: number } {
  const charCount = text.length
  const cjk = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g)?.length ?? 0
  const latinWords = text
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
  return { wordCount: cjk + latinWords, charCount }
}

export function runEditorAction(actionId: string): boolean {
  const editor = getFocusedEditor()
  if (!editor) return false
  const model = editor.getModel()
  if (!model) return false

  switch (actionId) {
    case 'find.open':
      editor.trigger('frostnote', 'actions.find', null)
      return true
    case 'find.replace':
      editor.trigger('frostnote', 'editor.action.startFindReplaceAction', null)
      return true
    case 'edit.selectNextMatch':
      editor.trigger('frostnote', 'editor.action.addSelectionToNextFindMatch', null)
      return true
    case 'edit.skipNextMatch':
      editor.trigger('frostnote', 'editor.action.moveSelectionToNextFindMatch', null)
      return true
    case 'edit.selectAllMatches':
      editor.trigger('frostnote', 'editor.action.selectHighlights', null)
      return true
    case 'edit.splitSelectionLines':
      splitSelectionIntoLines(editor)
      return true
    case 'edit.duplicateLine':
      editor.trigger('frostnote', 'editor.action.copyLinesDownAction', null)
      return true
    case 'edit.moveLineUp':
      editor.trigger('frostnote', 'editor.action.moveLinesUpAction', null)
      return true
    case 'edit.moveLineDown':
      editor.trigger('frostnote', 'editor.action.moveLinesDownAction', null)
      return true
    case 'edit.deleteLine':
      editor.trigger('frostnote', 'editor.action.deleteLines', null)
      return true
    case 'edit.joinLines':
      editor.trigger('frostnote', 'editor.action.joinLines', null)
      return true
    case 'edit.toggleComment':
      editor.trigger('frostnote', 'editor.action.commentLine', null)
      return true
    case 'edit.indent':
      editor.trigger('frostnote', 'editor.action.indentLines', null)
      return true
    case 'edit.outdent':
      editor.trigger('frostnote', 'editor.action.outdentLines', null)
      return true
    case 'edit.fold':
      editor.trigger('frostnote', 'editor.fold', null)
      return true
    case 'edit.unfold':
      editor.trigger('frostnote', 'editor.unfold', null)
      return true
    case 'edit.foldAll':
      editor.trigger('frostnote', 'editor.foldAll', null)
      return true
    case 'edit.unfoldAll':
      editor.trigger('frostnote', 'editor.unfoldAll', null)
      return true
    case 'edit.jumpToBracket':
      editor.trigger('frostnote', 'editor.action.jumpToBracket', null)
      return true
    case 'edit.sortLines':
      transformTargetLines(editor, (lines) =>
        [...lines].sort((a, b) => a.localeCompare(b, 'zh-CN')),
      )
      return true
    case 'edit.sortLinesDesc':
      transformTargetLines(editor, (lines) =>
        [...lines].sort((a, b) => b.localeCompare(a, 'zh-CN')),
      )
      return true
    case 'edit.dedupeLines':
      transformTargetLines(editor, (lines) => {
        const seen = new Set<string>()
        return lines.filter((line) => {
          if (seen.has(line)) return false
          seen.add(line)
          return true
        })
      })
      return true
    case 'edit.upperCase':
      transformSelections(editor, (s) => s.toUpperCase())
      return true
    case 'edit.lowerCase':
      transformSelections(editor, (s) => s.toLowerCase())
      return true
    case 'edit.titleCase':
      transformSelections(editor, (s) => s.replace(/\b\w/g, (ch) => ch.toUpperCase()))
      return true
    case 'edit.swapCase':
      transformSelections(editor, (s) =>
        Array.from(s)
          .map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()))
          .join(''),
      )
      return true
    case 'edit.singleCursor':
      editor.trigger('frostnote', 'removeSecondaryCursors', null)
      return true
    default:
      return false
  }
}

export function revealLineInFocusedEditor(lineNumber: number, column = 1): void {
  const editor = getFocusedEditor()
  if (!editor) return
  const model = editor.getModel()
  if (!model) return
  const clampedLine = Math.max(1, Math.min(lineNumber, model.getLineCount()))
  const maxCol = model.getLineMaxColumn(clampedLine)
  const clampedCol = Math.max(1, Math.min(column, maxCol))
  editor.setPosition({ lineNumber: clampedLine, column: clampedCol })
  editor.revealPositionInCenter({ lineNumber: clampedLine, column: clampedCol })
  editor.focus()
}

function splitSelectionIntoLines(editor: monaco.editor.IStandaloneCodeEditor): void {
  const model = editor.getModel()
  const selections = editor.getSelections()
  if (!model || !selections || selections.length === 0) return

  const nextSelections: monaco.Selection[] = []
  for (const sel of selections) {
    const startLine = sel.startLineNumber
    const endLine =
      sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
        ? sel.endLineNumber - 1
        : sel.endLineNumber
    for (let line = startLine; line <= endLine; line++) {
      const col = model.getLineMaxColumn(line)
      nextSelections.push(new monaco.Selection(line, col, line, col))
    }
  }
  if (nextSelections.length > 0) {
    editor.setSelections(nextSelections)
    editor.focus()
  }
}

function transformTargetLines(
  editor: monaco.editor.IStandaloneCodeEditor,
  fn: (lines: string[]) => string[],
): void {
  const model = editor.getModel()
  if (!model) return
  const sel = editor.getSelection()
  const hasRange = sel && !sel.isEmpty()
  const startLine = hasRange ? sel.startLineNumber : 1
  const endLine = hasRange
    ? sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
      ? sel.endLineNumber - 1
      : sel.endLineNumber
    : model.getLineCount()

  const lines: string[] = []
  for (let i = startLine; i <= endLine; i++) {
    lines.push(model.getLineContent(i))
  }
  const transformed = fn(lines)
  const range = new monaco.Range(startLine, 1, endLine, model.getLineMaxColumn(endLine))
  editor.executeEdits('frostnote-lines', [{ range, text: transformed.join('\n') }])
  editor.focus()
}

function transformSelections(
  editor: monaco.editor.IStandaloneCodeEditor,
  fn: (value: string) => string,
): void {
  const model = editor.getModel()
  const selections = editor.getSelections()
  if (!model || !selections || selections.length === 0) return

  const edits: monaco.editor.IIdentifiedSingleEditOperation[] = []
  for (const sel of selections) {
    let range: monaco.Range = sel
    if (sel.isEmpty()) {
      const word = model.getWordAtPosition(sel.getPosition())
      if (!word) continue
      range = new monaco.Range(
        sel.startLineNumber,
        word.startColumn,
        sel.startLineNumber,
        word.endColumn,
      )
    }
    const text = model.getValueInRange(range)
    edits.push({ range, text: fn(text) })
  }
  if (edits.length > 0) {
    editor.executeEdits('frostnote-case', edits)
    editor.focus()
  }
}
