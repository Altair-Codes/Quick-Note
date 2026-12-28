/**
 * 离线轻量拼音与模糊搜索辅助：覆盖所有编辑器与文件操作高频词汇，支持中文、英文与拼音首字母匹配。
 */
const PINYIN_GROUPS: Array<[string, string]> = [
  ['b', '保版编并标闭本板部'],
  ['c', '存草侧查除拆重藏常出'],
  ['d', '档打到动叠多导单低大'],
  ['f', '复分翻法符放'],
  ['g', '关稿跟光管改格高'],
  ['h', '恢换号合行'],
  ['j', '建件夹进减记近径洁'],
  ['k', '开括快空'],
  ['l', '另栏录略令理路'],
  ['m', '模目码命面名'],
  ['p', '盘屏排匹匹配'],
  ['q', '全去浅切器清'],
  ['r', '入'],
  ['s', '设式缩释上色随深删双时手数'],
  ['t', '替跳图统同退'],
  ['w', '文为无'],
  ['x', '新写小下选显项销系'],
  ['y', '移语隐用源'],
  ['z', '置专找转自字增折做中资注制'],
]

const PINYIN_INITIAL_MAP: Record<string, string> = {}
for (const [initial, chars] of PINYIN_GROUPS) {
  for (const ch of chars) {
    if (!(ch in PINYIN_INITIAL_MAP)) {
      PINYIN_INITIAL_MAP[ch] = initial
    }
  }
}

export function toPinyinInitials(text: string): string {
  let out = ''
  for (const ch of text) {
    if (PINYIN_INITIAL_MAP[ch]) {
      out += PINYIN_INITIAL_MAP[ch]
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      out += ch.toLowerCase()
    }
  }
  return out
}

export function fuzzyMatchScore(query: string, targets: string[]): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 0

  let best: number | null = null
  for (const rawTarget of targets) {
    if (!rawTarget) continue
    const t = rawTarget.toLowerCase()
    let score: number | null = null

    if (t === q) {
      score = 10000
    } else if (t.startsWith(q)) {
      score = 8000 - t.length
    } else {
      const idx = t.indexOf(q)
      if (idx >= 0) {
        score = 6000 - idx * 10 - t.length
      } else {
        score = subsequenceScore(q, t)
      }
    }

    if (score !== null && (best === null || score > best)) {
      best = score
    }
  }
  return best
}

function subsequenceScore(q: string, t: string): number | null {
  let qi = 0
  let score = 0
  let prev = -1

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += 100
      if (prev >= 0 && ti === prev + 1) {
        score += 40
      }
      if (ti === 0 || /[\s/_.-]/.test(t[ti - 1])) {
        score += 30
      }
      prev = ti
      qi++
    }
  }

  return qi === q.length ? score - Math.floor(t.length / 2) : null
}
