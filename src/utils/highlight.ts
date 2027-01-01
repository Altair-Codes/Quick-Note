export interface HighlightSegment {
  text: string
  matched: boolean
}

/**
 * 将搜索词在目标文本中命中的字符拆分出高亮片段：
 * 1. 优先命中大小写不敏感的连续子串；
 * 2. 次优执行模糊子序列匹配（与命令面板模糊检索一致），并合并相邻同态片段以减少 DOM 节点。
 */
export function highlightMatchedSegments(text: string, rawQuery: string): HighlightSegment[] {
  if (!text) return []
  const query = rawQuery.trim()
  if (!query) return [{ text, matched: false }]

  const lowerText = text.toLowerCase()
  const lowerQuery = query.toLowerCase()

  const exactIdx = lowerText.indexOf(lowerQuery)
  if (exactIdx >= 0) {
    const out: HighlightSegment[] = []
    if (exactIdx > 0) {
      out.push({ text: text.slice(0, exactIdx), matched: false })
    }
    out.push({ text: text.slice(exactIdx, exactIdx + lowerQuery.length), matched: true })
    if (exactIdx + lowerQuery.length < text.length) {
      out.push({ text: text.slice(exactIdx + lowerQuery.length), matched: false })
    }
    return out
  }

  // 模糊子序列匹配（忽略查询中的空白字符）
  const compactQuery = lowerQuery.replace(/\s+/g, '')
  if (!compactQuery) return [{ text, matched: false }]

  const matchedPositions = new Set<number>()
  let qi = 0
  for (let i = 0; i < lowerText.length && qi < compactQuery.length; i++) {
    if (lowerText[i] === compactQuery[qi]) {
      matchedPositions.add(i)
      qi++
    }
  }

  if (qi < compactQuery.length) {
    return [{ text, matched: false }]
  }

  const segments: HighlightSegment[] = []
  let curMatched = matchedPositions.has(0)
  let buf = text[0]

  for (let i = 1; i < text.length; i++) {
    const nextMatched = matchedPositions.has(i)
    if (nextMatched === curMatched) {
      buf += text[i]
    } else {
      segments.push({ text: buf, matched: curMatched })
      buf = text[i]
      curMatched = nextMatched
    }
  }
  segments.push({ text: buf, matched: curMatched })
  return segments
}
