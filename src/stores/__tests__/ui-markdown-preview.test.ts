import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useUiStore } from '../ui'

describe('UI Store Markdown 预览默认分栏策略', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('未手动覆写的 Markdown 文档默认进入分栏对照（split）', () => {
    const ui = useUiStore()
    expect(ui.markdownPreviewMode).toBe('split')
    expect(ui.getMarkdownPreviewMode('doc-readme')).toBe('split')
    expect(ui.getMarkdownPreviewMode('doc-changelog')).toBe('split')
  })

  it('单篇文档手动关闭或切换仅预览，不影响新打开的其他 Markdown 文档默认分栏', () => {
    const ui = useUiStore()

    ui.setMarkdownPreviewMode('off', 'doc-readme')
    expect(ui.getMarkdownPreviewMode('doc-readme')).toBe('off')
    expect(ui.getMarkdownPreviewMode('doc-guide')).toBe('split')

    ui.setMarkdownPreviewMode('preview', 'doc-guide')
    expect(ui.getMarkdownPreviewMode('doc-guide')).toBe('preview')
    expect(ui.getMarkdownPreviewMode('doc-readme')).toBe('off')
    expect(ui.getMarkdownPreviewMode('doc-new')).toBe('split')
  })

  it('toggleMarkdownPreview 按文档在开/关之间切换，关闭后再次切换恢复分栏', () => {
    const ui = useUiStore()

    ui.toggleMarkdownPreview('doc-1')
    expect(ui.getMarkdownPreviewMode('doc-1')).toBe('off')

    ui.toggleMarkdownPreview('doc-1')
    expect(ui.getMarkdownPreviewMode('doc-1')).toBe('split')

    ui.setMarkdownPreviewMode('preview', 'doc-1')
    ui.toggleMarkdownPreview('doc-1')
    expect(ui.getMarkdownPreviewMode('doc-1')).toBe('off')
  })

  it('pruneMarkdownPreviewOverrides 清理已关闭文档的覆写，重新打开时恢复默认分栏', () => {
    const ui = useUiStore()
    ui.setMarkdownPreviewMode('off', 'doc-a')
    ui.setMarkdownPreviewMode('preview', 'doc-b')

    ui.pruneMarkdownPreviewOverrides(['doc-b'])

    expect(ui.getMarkdownPreviewMode('doc-a')).toBe('split')
    expect(ui.getMarkdownPreviewMode('doc-b')).toBe('preview')
  })
})
