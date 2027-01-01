import { describe, expect, it } from 'vitest'
import { highlightMatchedSegments } from '../highlight'

describe('命令面板匹配字符高亮 highlightMatchedSegments', () => {
  it('空查询返回整段未高亮文本', () => {
    expect(highlightMatchedSegments('显示或隐藏侧栏', '')).toEqual([
      { text: '显示或隐藏侧栏', matched: false },
    ])
    expect(highlightMatchedSegments('显示或隐藏侧栏', '   ')).toEqual([
      { text: '显示或隐藏侧栏', matched: false },
    ])
  })

  it('优先高亮大小写不敏感的连续子串', () => {
    expect(highlightMatchedSegments('Toggle Word Wrap', 'word')).toEqual([
      { text: 'Toggle ', matched: false },
      { text: 'Word', matched: true },
      { text: ' Wrap', matched: false },
    ])
  })

  it('支持模糊子序列匹配并合并连续命中片段', () => {
    expect(highlightMatchedSegments('SaveSheet.vue', 'ssv')).toEqual([
      { text: 'S', matched: true },
      { text: 'ave', matched: false },
      { text: 'S', matched: true },
      { text: 'heet.', matched: false },
      { text: 'v', matched: true },
      { text: 'ue', matched: false },
    ])
  })

  it('未命中时返回完整未高亮文本不抛异常', () => {
    expect(highlightMatchedSegments('切换主题', 'xyz')).toEqual([
      { text: '切换主题', matched: false },
    ])
  })
})
