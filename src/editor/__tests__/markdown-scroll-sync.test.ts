import { describe, expect, it } from 'vitest'
import { renderMarkdownToSafeHtml } from '../markdown'
import {
  ScrollSyncCoordinator,
  buildAnchorPoints,
  computeSyncedScrollTop,
  findFractionalLineAtY,
  mapLineToPreviewY,
  mapPreviewYToLine,
  resolveYForFractionalLine,
} from '../markdown-scroll-sync'

describe('Markdown 源码行号注入与双向焦点滚动同步引擎', () => {
  it('开启 includeSourceLines 时为标题、列表项、表格行与代码块注入准确 1-based 源码行号', () => {
    const md = [
      '# 标题一',
      '',
      '- 第一项',
      '- 第二项',
      '',
      '| 列A | 列B |',
      '| --- | --- |',
      '| 值1 | 值2 |',
      '',
      '```ts',
      'const a = 1',
      '```',
    ].join('\n')

    const html = renderMarkdownToSafeHtml(md, { includeSourceLines: true })
    expect(html).toContain('<h1 data-source-line="1" data-source-line-end="1">标题一</h1>')
    expect(html).toContain('<li data-source-line="3" data-source-line-end="3">第一项</li>')
    expect(html).toContain('<li data-source-line="4" data-source-line-end="4">第二项</li>')
    expect(html).toContain('<tr data-source-line="6" data-source-line-end="7">')
    expect(html).toContain('<tr data-source-line="8" data-source-line-end="8">')
    expect(html).toContain('<div class="md-code-block" data-source-line="10" data-source-line-end="12">')

    // 默认关闭时保持纯净 HTML 输出，不注入 data-source-line
    const plainHtml = renderMarkdownToSafeHtml(md)
    expect(plainHtml).not.toContain('data-source-line=')
  })

  it('行号与预览像素坐标正反向插值单调一致且精确往返', () => {
    const points = buildAnchorPoints(
      [
        { startLine: 1, endLine: 1, top: 24, bottom: 72 },
        { startLine: 3, endLine: 6, top: 88, bottom: 248 },
        { startLine: 10, endLine: 14, top: 280, bottom: 520 },
      ],
      16,
      600,
    )

    // 段落中点（第 5 行）应线性落在 88..248 的中点 168px
    const midY = mapLineToPreviewY(5, points)
    expect(midY).toBeCloseTo(168, 2)
    expect(mapPreviewYToLine(midY, points)).toBeCloseTo(5, 2)

    // 代码块中段（第 12.5 行）往返精确
    const codeY = mapLineToPreviewY(12.5, points)
    expect(codeY).toBeCloseTo(400, 2)
    expect(mapPreviewYToLine(codeY, points)).toBeCloseTo(12.5, 2)

    // 边界钳制安全
    expect(mapLineToPreviewY(0, points)).toBe(0)
    expect(mapLineToPreviewY(999, points)).toBe(600)
    expect(mapPreviewYToLine(-10, points)).toBe(1)
    expect(mapPreviewYToLine(9999, points)).toBe(17)
  })

  it('自动换行不等高行下，编辑器像素坐标与小数行号二分映射精确往返', () => {
    // 模拟 4 行：第 2 行自动折成 3 行（高 72px），其余各高 24px
    const tops = [0, 28, 52, 124, 148]
    const bottoms = [0, 52, 124, 148, 172]
    const getTop = (line: number) => tops[line]
    const getBottom = (line: number) => bottoms[line]

    const fLine = findFractionalLineAtY(88, 4, getTop, getBottom)
    expect(fLine).toBeCloseTo(2.5, 3)
    expect(resolveYForFractionalLine(fLine, 4, getTop, getBottom)).toBeCloseTo(88, 3)
  })

  it('computeSyncedScrollTop 在顶部、中部与底部边界平滑贴齐且不越界', () => {
    expect(
      computeSyncedScrollTop({
        atTop: true,
        atBottom: false,
        progress: 0,
        targetDocY: 40,
        targetViewportHeight: 600,
        targetMaxScroll: 1200,
      }),
    ).toBe(0)

    expect(
      computeSyncedScrollTop({
        atTop: false,
        atBottom: true,
        progress: 1,
        targetDocY: 1700,
        targetViewportHeight: 600,
        targetMaxScroll: 1200,
      }),
    ).toBe(1200)

    // 居中进度 0.5 时，目标锚点落在目标视口正中（600 * 0.5 = 300）
    expect(
      computeSyncedScrollTop({
        atTop: false,
        atBottom: false,
        progress: 0.5,
        targetDocY: 900,
        targetViewportHeight: 600,
        targetMaxScroll: 1200,
      }),
    ).toBe(600)
  })

  it('ScrollSyncCoordinator 按焦点锁单向驱动、屏蔽程序回声，且用户切换另一侧交互立即交接主导权', () => {
    let clock = 1000
    const coordinator = new ScrollSyncCoordinator({
      now: () => clock,
      driverHoldMs: 240,
      suppressMs: 140,
    })

    // 1. 左侧滚轮交互 → 左侧获得焦点主导权
    coordinator.claimInteraction('editor')
    expect(coordinator.shouldSyncFrom('editor')).toBe(true)
    coordinator.markProgrammaticScroll('preview')

    // 2. 10ms 后右侧触发程序回声 scroll → 必须被屏蔽，不能反推左侧
    clock += 10
    expect(coordinator.shouldSyncFrom('preview')).toBe(false)

    // 3. 即便过 150ms 超过程序回声窗，只要仍在左侧动量锁窗口内，右侧非交互 scroll 仍被屏蔽
    clock += 150
    expect(coordinator.shouldSyncFrom('preview')).toBe(false)

    // 4. 用户立刻将鼠标移到右侧并触发滚轮/按下 → 右侧立即夺取主导权，无卡顿等待
    clock += 5
    coordinator.claimInteraction('preview')
    expect(coordinator.shouldSyncFrom('preview')).toBe(true)
    coordinator.markProgrammaticScroll('editor')

    // 5. 左侧随之触发的被动 scroll 回声被屏蔽
    clock += 16
    expect(coordinator.shouldSyncFrom('editor')).toBe(false)

    // 6. 超过锁定窗口静止后，左侧再次滚动可自然接管
    clock += 300
    expect(coordinator.shouldSyncFrom('editor')).toBe(true)
  })
})
