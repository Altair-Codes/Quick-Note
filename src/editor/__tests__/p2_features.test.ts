import { describe, expect, it } from 'vitest'
import {
  clearMark,
  clipboardHistory,
  getMark,
  macroRecording,
  popJumpBack,
  popJumpForward,
  pushClipboardHistory,
  recordedMacro,
  recordJumpLocation,
  recordMacroCommand,
  recordMacroInsert,
  setMark,
  toggleMacroRecording,
} from '../pro-editing'

describe('P2 专业编辑状态管理（导航栈、标记、剪贴板历史、宏录制）', () => {
  it('正确记录并回溯跨文件前进/后退导航栈', () => {
    recordJumpLocation({ docId: 'd1', boundPath: '/a.ts', lineNumber: 10, column: 1 })
    recordJumpLocation({ docId: 'd2', boundPath: '/b.ts', lineNumber: 42, column: 5 })

    const back1 = popJumpBack({ docId: 'd3', boundPath: '/c.ts', lineNumber: 88, column: 1 })
    expect(back1?.docId).toBe('d2')
    expect(back1?.lineNumber).toBe(42)

    const fwd = popJumpForward(back1)
    expect(fwd?.docId).toBe('d3')
    expect(fwd?.lineNumber).toBe(88)
  })

  it('支持文档标记设置、查询与清除', () => {
    setMark('doc-1', 12, 4)
    expect(getMark('doc-1')).toEqual({ lineNumber: 12, column: 4 })
    clearMark('doc-1')
    expect(getMark('doc-1')).toBeNull()
  })

  it('历史剪贴板按最新置顶、去重并限制 30 条上限', () => {
    clipboardHistory.value = []
    pushClipboardHistory('first')
    pushClipboardHistory('second')
    pushClipboardHistory('first')
    expect(clipboardHistory.value.map((c) => c.text)).toEqual(['first', 'second'])

    for (let i = 0; i < 35; i++) {
      pushClipboardHistory(`item-${i}`)
    }
    expect(clipboardHistory.value.length).toBe(30)
    expect(clipboardHistory.value[0].text).toBe('item-34')
  })

  it('宏录制自动合并连续输入并忽略录制控制自身命令', () => {
    if (macroRecording.value) toggleMacroRecording()
    expect(toggleMacroRecording()).toBe(true)
    recordMacroInsert('a')
    recordMacroInsert('b')
    recordMacroCommand('edit.duplicateLine')
    recordMacroCommand('macro.toggleRecord')
    expect(toggleMacroRecording()).toBe(false)

    expect(recordedMacro.value).toEqual([
      { kind: 'insert', text: 'ab' },
      { kind: 'command', commandId: 'edit.duplicateLine' },
    ])
  })
})
