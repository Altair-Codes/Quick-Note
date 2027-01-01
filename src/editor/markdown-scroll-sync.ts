/**
 * Markdown 分栏预览双向精确滚动同步引擎：
 * - 基于渲染 DOM 的 1-based 源码行号锚点执行单调分段线性插值；
 * - 焦点位随滚动进度从顶边平滑过渡至底边，确保头尾严格对齐、中段同行水平对齐；
 * - 内置交互驱动锁与程序滚动回声抑制，彻底消除左右互推死循环与抖动。
 */

export type ScrollSyncSide = 'editor' | 'preview'

export interface SourceLineAnchor {
  /** 1-based 源码起始行 */
  startLine: number
  /** 1-based 源码结束行（>= startLine） */
  endLine: number
  /** 块顶部相对滚动容器内容顶部的像素坐标 */
  top: number
  /** 块底部相对滚动容器内容顶部的像素坐标 */
  bottom: number
}

export interface AnchorPoint {
  line: number
  y: number
}

export interface MarkdownScrollSnapshot {
  docId: string
  /** 当前视口焦点线对应的 1-based 小数源码行号 */
  focalLine: number
  /** 当前有效内容滚动进度（0..1） */
  progress: number
  /** 是否贴近顶部（<= 1px） */
  atTop: boolean
  /** 是否贴近有效底部（>= maxScroll - 1px） */
  atBottom: boolean
  /** 文档总行数 */
  totalLines: number
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}

/**
 * 将无序或重叠的 DOM 块级锚点规整为严格单调非降的 `(line, y)` 折线控制点表。
 */
export function buildAnchorPoints(
  anchors: SourceLineAnchor[],
  totalLines: number,
  contentHeight: number,
): AnchorPoint[] {
  const safeTotalLines = Math.max(1, Math.floor(totalLines))
  const safeContentHeight = Math.max(0, Number.isFinite(contentHeight) ? contentHeight : 0)

  const sorted = [...anchors]
    .filter(
      (a) =>
        Number.isFinite(a.startLine) &&
        Number.isFinite(a.endLine) &&
        Number.isFinite(a.top) &&
        Number.isFinite(a.bottom) &&
        a.startLine >= 1,
    )
    .sort((a, b) => a.startLine - b.startLine || a.top - b.top)

  const points: AnchorPoint[] = [{ line: 1, y: 0 }]

  const pushMonotonic = (line: number, y: number): void => {
    const prev = points[points.length - 1]
    const clampedLine = Math.max(prev.line, line)
    const clampedY = Math.max(prev.y, Math.max(0, y))
    if (clampedLine === prev.line) {
      // 同一行号保留较早且更小的 y，避免同起始行多次覆盖造成跳变
      return
    }
    points.push({ line: clampedLine, y: clampedY })
  }

  for (const anchor of sorted) {
    const startLine = Math.max(1, anchor.startLine)
    const endLine = Math.max(startLine, anchor.endLine)
    const top = Math.max(0, anchor.top)
    const bottom = Math.max(top, anchor.bottom)

    pushMonotonic(startLine, top)
    pushMonotonic(endLine + 1, bottom)
  }

  const endLine = safeTotalLines + 1
  const last = points[points.length - 1]
  if (endLine > last.line) {
    points.push({ line: endLine, y: Math.max(last.y, safeContentHeight) })
  } else if (safeContentHeight > last.y) {
    last.y = safeContentHeight
  }

  return points
}

/**
 * 1-based 小数源码行号 -> 预览区内容像素 Y（O(log N) 二分插值）。
 */
export function mapLineToPreviewY(line: number, points: AnchorPoint[]): number {
  if (points.length === 0) return 0
  if (points.length === 1 || line <= points[0].line) return points[0].y
  const last = points[points.length - 1]
  if (line >= last.line) return last.y

  let lo = 0
  let hi = points.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].line <= line) {
      lo = mid
    } else {
      hi = mid
    }
  }

  const a = points[lo]
  const b = points[hi]
  const span = b.line - a.line
  if (span <= 0) return a.y
  const t = clampNumber((line - a.line) / span, 0, 1)
  return a.y + t * (b.y - a.y)
}

/**
 * 预览区内容像素 Y -> 1-based 小数源码行号（O(log N) 逆向二分插值）。
 */
export function mapPreviewYToLine(y: number, points: AnchorPoint[]): number {
  if (points.length === 0) return 1
  if (points.length === 1 || y <= points[0].y) return points[0].line
  const last = points[points.length - 1]
  if (y >= last.y) return last.line

  let lo = 0
  let hi = points.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].y <= y) {
      lo = mid
    } else {
      hi = mid
    }
  }

  const a = points[lo]
  const b = points[hi]
  const span = b.y - a.y
  if (span <= 0) return a.line
  const t = clampNumber((y - a.y) / span, 0, 1)
  return a.line + t * (b.line - a.line)
}

/**
 * 在支持自动换行的编辑器中，通过每行的 top/bottom 像素坐标二分反求指定文档 Y 对应的 1-based 小数源码行号。
 */
export function findFractionalLineAtY(
  docY: number,
  lineCount: number,
  getLineTop: (line: number) => number,
  getLineBottom: (line: number) => number,
): number {
  const safeCount = Math.max(1, Math.floor(lineCount))
  const firstTop = getLineTop(1)
  if (docY <= firstTop) return 1
  const lastBottom = getLineBottom(safeCount)
  if (docY >= lastBottom) return safeCount + 1

  let lo = 1
  let hi = safeCount
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (getLineTop(mid) <= docY) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }

  const top = getLineTop(lo)
  const nextBoundary = lo < safeCount ? getLineTop(lo + 1) : getLineBottom(lo)
  const bottom = Math.max(top + 1, Math.max(getLineBottom(lo), nextBoundary))
  const frac = clampNumber((docY - top) / (bottom - top), 0, 1)
  return lo + frac
}

/**
 * 将 1-based 小数源码行号映射为编辑器文档像素 Y（天然适配折行高度变化）。
 */
export function resolveYForFractionalLine(
  focalLine: number,
  lineCount: number,
  getLineTop: (line: number) => number,
  getLineBottom: (line: number) => number,
): number {
  const safeCount = Math.max(1, Math.floor(lineCount))
  if (focalLine <= 1) return getLineTop(1)
  if (focalLine >= safeCount + 1) return getLineBottom(safeCount)

  const line = clampNumber(Math.floor(focalLine), 1, safeCount)
  const frac = clampNumber(focalLine - line, 0, 1)
  const top = getLineTop(line)
  const nextBoundary = line < safeCount ? getLineTop(line + 1) : getLineBottom(line)
  const bottom = Math.max(top + 1, Math.max(getLineBottom(line), nextBoundary))
  return top + frac * (bottom - top)
}

/**
 * 根据目标面板中锚点对应的文档 Y 与源面板滚动进度计算目标面板 scrollTop。
 */
export function computeSyncedScrollTop(params: {
  atTop: boolean
  atBottom: boolean
  progress: number
  targetDocY: number
  targetViewportHeight: number
  targetMaxScroll: number
}): number {
  const maxScroll = Math.max(0, params.targetMaxScroll)
  if (maxScroll <= 0 || params.atTop) return 0
  if (params.atBottom) return maxScroll

  const progress = clampNumber(params.progress, 0, 1)
  const raw = params.targetDocY - progress * Math.max(0, params.targetViewportHeight)
  return clampNumber(raw, 0, maxScroll)
}

/**
 * 双向滚动焦点锁与回声抑制协调器：
 * - 任一侧触发真实用户交互（wheel / pointerdown / touchstart / keydown）立即夺取主导权；
 * - 程序写入另一侧 scrollTop 时，在短窗口内抑制该侧回弹 scroll 事件，杜绝左右互推与抖动。
 */
export class ScrollSyncCoordinator {
  private activeDriver: ScrollSyncSide | null = null
  private driverLockUntil = 0
  private suppressUntil: Record<ScrollSyncSide, number> = {
    editor: 0,
    preview: 0,
  }
  private readonly now: () => number
  private readonly driverHoldMs: number
  private readonly suppressMs: number

  constructor(options?: {
    now?: () => number
    driverHoldMs?: number
    suppressMs?: number
  }) {
    this.now = options?.now ?? (() => performance.now())
    this.driverHoldMs = options?.driverHoldMs ?? 240
    this.suppressMs = options?.suppressMs ?? 140
  }

  /** 用户在某侧执行明确输入（滚轮、按下/拖拽滚动条、触摸、按键）时立即切换焦点驱动方 */
  claimInteraction(side: ScrollSyncSide): void {
    const t = this.now()
    this.activeDriver = side
    this.driverLockUntil = t + this.driverHoldMs
    this.suppressUntil[side] = 0
  }

  /** 判断当前来自 side 的 scroll 事件是否应当驱动对侧同步 */
  shouldSyncFrom(side: ScrollSyncSide): boolean {
    const t = this.now()
    if (t < this.suppressUntil[side]) {
      return false
    }
    if (this.activeDriver !== null && this.activeDriver !== side && t < this.driverLockUntil) {
      return false
    }
    this.activeDriver = side
    this.driverLockUntil = t + this.driverHoldMs
    return true
  }

  /** 程序向 targetSide 写入同步滚动位置前调用，屏蔽其随后触发的被动 scroll 回声 */
  markProgrammaticScroll(targetSide: ScrollSyncSide): void {
    this.suppressUntil[targetSide] = this.now() + this.suppressMs
  }

  reset(): void {
    this.activeDriver = null
    this.driverLockUntil = 0
    this.suppressUntil.editor = 0
    this.suppressUntil.preview = 0
  }
}
