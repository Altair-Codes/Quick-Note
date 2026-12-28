import { ref } from 'vue'
import type * as monaco from 'monaco-editor'

export interface SelectionSnapshot {
  versionId: number
  selections: Array<{
    selectionStartLineNumber: number
    selectionStartColumn: number
    positionLineNumber: number
    positionColumn: number
  }>
}

export interface JumpLocation {
  docId: string
  boundPath: string | null
  lineNumber: number
  column: number
}

export interface ClipboardEntry {
  id: string
  text: string
  preview: string
  timestamp: number
}

export type MacroStep =
  | { kind: 'command'; commandId: string }
  | { kind: 'insert'; text: string }

/**
 * 软撤销/软重做栈（按文档追踪光标与选区变更，配合文档文本版本实现 Sublime 风格 ⌘U / ⌘⇧U）。
 */
const softUndoStacks = new Map<string, SelectionSnapshot[]>()
const softRedoStacks = new Map<string, SelectionSnapshot[]>()
let applyingSoftHistory = false

export function recordSoftSelection(
  docId: string,
  versionId: number,
  selections: readonly monaco.Selection[],
): void {
  if (applyingSoftHistory || selections.length === 0) return
  const snap: SelectionSnapshot = {
    versionId,
    selections: selections.map((s) => ({
      selectionStartLineNumber: s.selectionStartLineNumber,
      selectionStartColumn: s.selectionStartColumn,
      positionLineNumber: s.positionLineNumber,
      positionColumn: s.positionColumn,
    })),
  }
  const stack = softUndoStacks.get(docId) ?? []
  const last = stack[stack.length - 1]
  if (
    last &&
    last.versionId === snap.versionId &&
    JSON.stringify(last.selections) === JSON.stringify(snap.selections)
  ) {
    return
  }
  stack.push(snap)
  if (stack.length > 120) stack.shift()
  softUndoStacks.set(docId, stack)
  softRedoStacks.set(docId, [])
}

export function performSoftUndo(docId: string, editor: monaco.editor.IStandaloneCodeEditor): boolean {
  const stack = softUndoStacks.get(docId)
  const model = editor.getModel()
  if (!stack || stack.length <= 1 || !model) return false

  applyingSoftHistory = true
  try {
    const current = stack.pop()!
    const redo = softRedoStacks.get(docId) ?? []
    redo.push(current)
    softRedoStacks.set(docId, redo)

    const prev = stack[stack.length - 1]
    if (prev.versionId < model.getAlternativeVersionId()) {
      editor.trigger('frostnote-soft', 'undo', null)
    }
    editor.setSelections(prev.selections)
    editor.revealPositionInCenter(editor.getPosition() ?? { lineNumber: 1, column: 1 })
    return true
  } finally {
    applyingSoftHistory = false
  }
}

export function performSoftRedo(docId: string, editor: monaco.editor.IStandaloneCodeEditor): boolean {
  const redo = softRedoStacks.get(docId)
  const model = editor.getModel()
  if (!redo || redo.length === 0 || !model) return false

  applyingSoftHistory = true
  try {
    const next = redo.pop()!
    const stack = softUndoStacks.get(docId) ?? []
    stack.push(next)
    softUndoStacks.set(docId, stack)

    if (next.versionId > model.getAlternativeVersionId()) {
      editor.trigger('frostnote-soft', 'redo', null)
    }
    editor.setSelections(next.selections)
    editor.revealPositionInCenter(editor.getPosition() ?? { lineNumber: 1, column: 1 })
    return true
  } finally {
    applyingSoftHistory = false
  }
}

export function clearSoftHistory(docId: string): void {
  softUndoStacks.delete(docId)
  softRedoStacks.delete(docId)
}

/**
 * 前进/后退跨文件导航历史（⌃- / ⌃⇧-）。
 */
const jumpBackStack: JumpLocation[] = []
const jumpForwardStack: JumpLocation[] = []

export function recordJumpLocation(loc: JumpLocation): void {
  const top = jumpBackStack[jumpBackStack.length - 1]
  if (
    top &&
    top.docId === loc.docId &&
    Math.abs(top.lineNumber - loc.lineNumber) <= 2
  ) {
    return
  }
  jumpBackStack.push(loc)
  if (jumpBackStack.length > 80) jumpBackStack.shift()
  jumpForwardStack.length = 0
}

export function popJumpBack(current: JumpLocation | null): JumpLocation | null {
  while (jumpBackStack.length > 0) {
    const target = jumpBackStack.pop()!
    if (
      current &&
      target.docId === current.docId &&
      target.lineNumber === current.lineNumber
    ) {
      continue
    }
    if (current) jumpForwardStack.push(current)
    return target
  }
  return null
}

export function popJumpForward(current: JumpLocation | null): JumpLocation | null {
  if (jumpForwardStack.length === 0) return null
  const target = jumpForwardStack.pop()!
  if (current) jumpBackStack.push(current)
  return target
}

/**
 * 标记与跳转（Sublime ⌘K ⌘Space / ⌘K ⌘A / ⌘K ⌘X / ⌘K ⌘W / ⌘K ⌘G）。
 */
const documentMarks = new Map<string, { lineNumber: number; column: number }>()

export function setMark(docId: string, lineNumber: number, column: number): void {
  documentMarks.set(docId, { lineNumber, column })
}

export function getMark(docId: string): { lineNumber: number; column: number } | null {
  return documentMarks.get(docId) ?? null
}

export function clearMark(docId: string): void {
  documentMarks.delete(docId)
}

/**
 * 历史剪贴板环形记录（最多 30 条，供 ⌘K ⌘V 选择粘贴）。
 */
export const clipboardHistory = ref<ClipboardEntry[]>([])

export function pushClipboardHistory(text: string): void {
  if (!text) return
  const existingIdx = clipboardHistory.value.findIndex((c) => c.text === text)
  if (existingIdx >= 0) {
    clipboardHistory.value.splice(existingIdx, 1)
  }
  const preview = text.replace(/\s+/g, ' ').trim().slice(0, 90) || '（空白字符）'
  clipboardHistory.value.unshift({
    id: `clip-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    text,
    preview,
    timestamp: Date.now(),
  })
  if (clipboardHistory.value.length > 30) {
    clipboardHistory.value.length = 30
  }
}

/**
 * 宏录制与回放（⌃Q 开始/停止录制，⌃⇧Q 回放）。
 */
export const macroRecording = ref(false)
export const recordedMacro = ref<MacroStep[]>([])

export function toggleMacroRecording(): boolean {
  if (!macroRecording.value) {
    recordedMacro.value = []
    macroRecording.value = true
    return true
  } else {
    macroRecording.value = false
    return false
  }
}

export function recordMacroCommand(commandId: string): void {
  if (!macroRecording.value) return
  if (commandId === 'macro.toggleRecord' || commandId === 'macro.playback') return
  recordedMacro.value.push({ kind: 'command', commandId })
}

export function recordMacroInsert(text: string): void {
  if (!macroRecording.value || !text) return
  const last = recordedMacro.value[recordedMacro.value.length - 1]
  if (last && last.kind === 'insert') {
    last.text += text
  } else {
    recordedMacro.value.push({ kind: 'insert', text })
  }
}
