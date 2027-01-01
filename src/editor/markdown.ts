const MARKDOWN_EXT_RE = /\.(md|markdown|mdx)$/i

/**
 * 判断当前文档是否为 Markdown（优先依据语言 ID，其次依据标题后缀）。
 */
export function isMarkdownDocument(languageId: string, title?: string): boolean {
  if (languageId.trim().toLowerCase() === 'markdown') {
    return true
  }
  if (title && MARKDOWN_EXT_RE.test(title.trim())) {
    return true
  }
  return false
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 校验并规范化 Markdown 预览允许加载的文档同目录（或子目录）相对图片路径：
 * - 仅允许相对路径（拒绝 http/https/data/file/javascript 协议、绝对路径、空字节及任何 `..` 父目录逃逸）；
 * - 允许前导 `./`（归一化后去除），保留受控相对路径供 Rust 后端二次 `canonicalize` 安全读取。
 */
export function resolveSafeRelativeImagePath(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.includes('\0')) return null

  const withoutSuffix = trimmed.split(/[?#]/)[0]?.trim() ?? ''
  if (!withoutSuffix) return null

  // 禁止协议、绝对路径、UNC/双斜杠及 Windows 盘符
  const normalized = withoutSuffix.replace(/\\/g, '/')
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('//') ||
    normalized.includes(':')
  ) {
    return null
  }

  let decoded: string
  try {
    decoded = decodeURIComponent(normalized)
  } catch {
    return null
  }

  if (decoded.includes('\0') || decoded.startsWith('/') || decoded.includes(':')) {
    return null
  }

  const segments = decoded.split('/')
  const safeSegments: string[] = []
  for (const seg of segments) {
    if (!seg || seg === '.') continue
    if (seg === '..') return null
    safeSegments.push(seg)
  }

  if (safeSegments.length === 0) return null
  return safeSegments.join('/')
}

/**
 * 严格校验链接协议，彻底阻断 javascript: / vbscript: / data: 等 XSS 向量。
 */
function sanitizeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  // 去除 ASCII 控制字符与空白后再检查协议，防止 java\tscript: 等绕过
  const normalized = trimmed.replace(/[\u0000-\u0020\u007f]+/g, '')
  if (!normalized) return null

  const lower = normalized.toLowerCase()
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('file:')
  ) {
    return null
  }

  // 允许常见安全协议、锚点与相对路径
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    normalized.startsWith('#') ||
    normalized.startsWith('/') ||
    normalized.startsWith('./') ||
    normalized.startsWith('../')
  ) {
    return trimmed
  }

  // 其他无协议相对路径（排除任何包含冒号的未知协议如 custom:）
  const firstSlash = normalized.indexOf('/')
  const firstColon = normalized.indexOf(':')
  if (firstColon !== -1 && (firstSlash === -1 || firstColon < firstSlash)) {
    return null
  }

  return trimmed
}

function renderInline(
  raw: string,
  resolvedLocalImages?: Readonly<Record<string, string>>,
): string {
  if (!raw) return ''

  const tokens: string[] = []
  const stash = (html: string): string => {
    const idx = tokens.length
    tokens.push(html)
    return `\u0000TOK${idx}\u0000`
  }

  // 1. 先提取行内代码（支持单反引号与双反引号），避免内部符号被格式化或误解析
  let working = raw.replace(/(`+)([^`]+?)\1/g, (_match, _ticks, code: string) => {
    return stash(`<code class="md-inline-code">${escapeHtml(code.trim())}</code>`)
  })

  // 2. 提取图片 ![alt](url) —— 受控本地相对路径（如 assets/...）离线渲染为真实图片，外链仍保持安全占位防追踪
  working = working.replace(/!\[([^\]]*)\]\(([^)\n]+)\)/g, (_match, alt: string, rawHref: string) => {
    const trimmedHref = rawHref.trim()
    // 支持带尖括号的含空格路径 `![alt](<assets/my img.png>)` 与常规 `![alt](assets/a.png "title")`
    const urlPart = trimmedHref.startsWith('<') && trimmedHref.includes('>')
      ? trimmedHref.slice(1, trimmedHref.indexOf('>')).trim()
      : (trimmedHref.split(/\s+/)[0] ?? '')
    const safeUrl = sanitizeUrl(urlPart)
    const cleanAlt = alt.trim()
    const label = escapeHtml(cleanAlt || urlPart || '图片')
    if (!safeUrl) {
      return stash(`<span class="md-image-placeholder md-image-blocked">[已拦截不安全图片：${label}]</span>`)
    }

    const relativeKey = resolveSafeRelativeImagePath(safeUrl)
    const resolvedBlobUrl = relativeKey ? resolvedLocalImages?.[relativeKey] : undefined
    if (relativeKey && resolvedBlobUrl && resolvedBlobUrl.startsWith('blob:')) {
      return stash(
        `<figure class="md-image-figure" data-relative-src="${escapeHtml(relativeKey)}">` +
          `<img class="md-local-image" src="${escapeHtml(resolvedBlobUrl)}" alt="${escapeHtml(cleanAlt || relativeKey)}" title="${escapeHtml(relativeKey)}" loading="lazy" />` +
          (cleanAlt ? `<figcaption class="md-image-caption">${escapeHtml(cleanAlt)}</figcaption>` : '') +
          `</figure>`,
      )
    }

    return stash(
      `<span class="md-image-placeholder" data-src="${escapeHtml(safeUrl)}" title="${escapeHtml(safeUrl)}">[图片：${label}]</span>`,
    )
  })

  // 3. 提取链接 [text](url)
  working = working.replace(/\[([^\]]+)\]\(([^)\n]+)\)/g, (_match, label: string, rawHref: string) => {
    const urlPart = rawHref.trim().split(/\s+/)[0] ?? ''
    const safeUrl = sanitizeUrl(urlPart)
    const renderedLabel = formatSimpleInline(escapeHtml(label))
    if (!safeUrl) {
      return stash(`<span class="md-blocked-link">${renderedLabel}</span>`)
    }
    const escapedUrl = escapeHtml(safeUrl)
    return stash(
      `<a class="md-link" href="${escapedUrl}" data-href="${escapedUrl}" target="_blank" rel="noopener noreferrer">${renderedLabel}</a>`,
    )
  })

  // 4. 转义剩余纯文本并应用粗体、斜体、删除线
  let escaped = formatSimpleInline(escapeHtml(working))

  // 5. 还原占位符（按嵌套可能做两轮还原）
  for (let pass = 0; pass < 2; pass++) {
    escaped = escaped.replace(/\u0000TOK(\d+)\u0000/g, (_m, idxStr: string) => {
      return tokens[Number(idxStr)] ?? ''
    })
  }

  return escaped
}

function formatSimpleInline(escapedText: string): string {
  let out = escapedText
  // 粗斜体 ***text***
  out = out.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '<strong><em>$1</em></strong>')
  // 粗体 **text** 与 __text__
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^\w])__([^_\n]+?)__(?=[^\w]|$)/g, '$1<strong>$2</strong>')
  // 删除线 ~~text~~
  out = out.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>')
  // 斜体 *text* 与 _text_（避免破坏 snake_case 标识符）
  out = out.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/(^|[^\w])_([^_\n]+?)_(?=[^\w]|$)/g, '$1<em>$2</em>')
  return out
}

const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})([^\n]*)$/
const HEADING_RE = /^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/
const HR_RE = /^\s{0,3}(?:([-*_])\s*){3,}$/
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/
const UL_ITEM_RE = /^(\s*)[-*+]\s+(.*)$/
const OL_ITEM_RE = /^(\s*)\d+[.)]\s+(.*)$/
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/

function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map((cell) => cell.trim())
}

function parseTableAlignments(sepLine: string): Array<'left' | 'center' | 'right' | null> {
  return splitTableRow(sepLine).map((cell) => {
    const starts = cell.startsWith(':')
    const ends = cell.endsWith(':')
    if (starts && ends) return 'center'
    if (ends) return 'right'
    if (starts) return 'left'
    return null
  })
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false
  const headerLine = lines[idx]
  const sepLine = lines[idx + 1]
  if (!headerLine.includes('|') || !sepLine.includes('-')) return false
  if (!TABLE_SEP_RE.test(sepLine)) return false
  const headerCols = splitTableRow(headerLine)
  const sepCols = splitTableRow(sepLine)
  return headerCols.length >= 1 && headerCols.length === sepCols.length
}

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx]
  if (!line.trim()) return true
  if (FENCE_OPEN_RE.test(line)) return true
  if (HEADING_RE.test(line)) return true
  if (HR_RE.test(line)) return true
  if (BLOCKQUOTE_RE.test(line)) return true
  if (UL_ITEM_RE.test(line)) return true
  if (OL_ITEM_RE.test(line)) return true
  if (isTableStart(lines, idx)) return true
  return false
}

export interface MarkdownRenderOptions {
  /** 是否注入 1-based 源码行号（data-source-line / data-source-line-end），供分栏预览双向精确滚动同步使用 */
  includeSourceLines?: boolean
  /** 已通过 Rust 后端安全读取的文档相对路径图片映射（`relativePath -> blob:...`） */
  resolvedLocalImages?: Readonly<Record<string, string>>
}

/**
 * 提取 Markdown 正文中所有安全的文档同目录/子目录相对图片路径（忽略围栏代码块和行内代码）。
 */
export function extractMarkdownRelativeImagePaths(markdown: string): string[] {
  if (!markdown) return []
  const normalized = markdown.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const found = new Set<string>()
  let inFence = false
  let fenceCloseRe: RegExp | null = null

  for (const line of lines) {
    if (inFence) {
      if (fenceCloseRe?.test(line)) {
        inFence = false
        fenceCloseRe = null
      }
      continue
    }
    const fenceMatch = line.match(FENCE_OPEN_RE)
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0]
      const markerLen = fenceMatch[1].length
      inFence = true
      fenceCloseRe = new RegExp(`^\\s{0,3}${markerChar}{${markerLen},}\\s*$`)
      continue
    }

    // 先剔除行内代码再扫描图片语法
    const withoutInlineCode = line.replace(/(`+)([^`]+?)\1/g, '')
    const imgRe = /!\[[^\]]*\]\(([^)\n]+)\)/g
    let match: RegExpExecArray | null
    while ((match = imgRe.exec(withoutInlineCode)) !== null) {
      const trimmedHref = match[1].trim()
      const urlPart = trimmedHref.startsWith('<') && trimmedHref.includes('>')
        ? trimmedHref.slice(1, trimmedHref.indexOf('>')).trim()
        : (trimmedHref.split(/\s+/)[0] ?? '')
      const safeUrl = sanitizeUrl(urlPart)
      if (!safeUrl) continue
      const rel = resolveSafeRelativeImagePath(safeUrl)
      if (rel) {
        found.add(rel)
      }
    }
  }

  return Array.from(found)
}

function sourceLineAttrs(startLine: number, endLine: number, enabled: boolean): string {
  if (!enabled) return ''
  const s = Math.max(1, Math.floor(startLine))
  const e = Math.max(s, Math.floor(endLine))
  return ` data-source-line="${s}" data-source-line-end="${e}"`
}

function renderBlocks(
  lines: string[],
  baseLine = 1,
  includeSourceLines = false,
  resolvedLocalImages?: Readonly<Record<string, string>>,
): string {
  const html: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // 空行跳过
    if (!line.trim()) {
      i++
      continue
    }

    // 1. 围栏代码块
    const fenceMatch = line.match(FENCE_OPEN_RE)
    if (fenceMatch) {
      const startLine = baseLine + i
      const markerChar = fenceMatch[1][0]
      const markerLen = fenceMatch[1].length
      const langRaw = fenceMatch[2].trim().split(/\s+/)[0] ?? ''
      const langSafe = langRaw.replace(/[^a-zA-Z0-9_+#.-]/g, '')
      const closeRe = new RegExp(`^\\s{0,3}${markerChar}{${markerLen},}\\s*$`)

      const codeLines: string[] = []
      i++
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length && closeRe.test(lines[i])) {
        i++
      }
      const endLine = baseLine + i - 1

      const rawCode = codeLines.join('\n')
      const escapedCode = escapeHtml(rawCode)
      const langLabel = langSafe ? escapeHtml(langSafe) : 'text'
      const langClass = langSafe ? ` class="language-${escapeHtml(langSafe.toLowerCase())}"` : ''
      const lineAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)

      html.push(
        `<div class="md-code-block"${lineAttr}>` +
          `<div class="md-code-header">` +
          `<span class="md-code-lang">${langLabel}</span>` +
          `<button type="button" class="md-code-copy" data-code="${escapedCode}">复制</button>` +
          `</div>` +
          `<pre><code${langClass}>${escapedCode}</code></pre>` +
          `</div>`,
      )
      continue
    }

    // 2. 标题 H1 - H6
    const headingMatch = line.match(HEADING_RE)
    if (headingMatch) {
      const startLine = baseLine + i
      const level = headingMatch[1].length
      const content = renderInline((headingMatch[2] ?? '').trim(), resolvedLocalImages)
      const lineAttr = sourceLineAttrs(startLine, startLine, includeSourceLines)
      html.push(`<h${level}${lineAttr}>${content}</h${level}>`)
      i++
      continue
    }

    // 3. 分割线
    if (HR_RE.test(line)) {
      const startLine = baseLine + i
      const lineAttr = sourceLineAttrs(startLine, startLine, includeSourceLines)
      html.push(`<hr${lineAttr} />`)
      i++
      continue
    }

    // 4. 引用块（支持连续多行与嵌套块语法）
    if (BLOCKQUOTE_RE.test(line)) {
      const startLine = baseLine + i
      const quoteLines: string[] = []
      while (i < lines.length) {
        const m = lines[i].match(BLOCKQUOTE_RE)
        if (!m) break
        quoteLines.push(m[1])
        i++
      }
      const endLine = baseLine + i - 1
      const lineAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)
      html.push(
        `<blockquote${lineAttr}>${renderBlocks(quoteLines, startLine, includeSourceLines, resolvedLocalImages)}</blockquote>`,
      )
      continue
    }

    // 5. GFM 表格
    if (isTableStart(lines, i)) {
      const startLine = baseLine + i
      const headers = splitTableRow(lines[i])
      const aligns = parseTableAlignments(lines[i + 1])
      i += 2

      const bodyRows: Array<{ cells: string[]; sourceLine: number }> = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        if (FENCE_OPEN_RE.test(lines[i])) break
        bodyRows.push({ cells: splitTableRow(lines[i]), sourceLine: baseLine + i })
        i++
      }
      const endLine = baseLine + i - 1

      const thHtml = headers
        .map((cell, colIdx) => {
          const align = aligns[colIdx]
          const styleAttr = align ? ` style="text-align:${align}"` : ''
          return `<th${styleAttr}>${renderInline(cell, resolvedLocalImages)}</th>`
        })
        .join('')

      const trHtml = bodyRows
        .map(({ cells, sourceLine }) => {
          const tds = headers
            .map((_, colIdx) => {
              const align = aligns[colIdx]
              const styleAttr = align ? ` style="text-align:${align}"` : ''
              return `<td${styleAttr}>${renderInline(cells[colIdx] ?? '', resolvedLocalImages)}</td>`
            })
            .join('')
          return `<tr${sourceLineAttrs(sourceLine, sourceLine, includeSourceLines)}>${tds}</tr>`
        })
        .join('')

      const wrapAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)
      const headRowAttr = sourceLineAttrs(startLine, startLine + 1, includeSourceLines)
      html.push(
        `<div class="md-table-wrap"${wrapAttr}><table><thead><tr${headRowAttr}>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`,
      )
      continue
    }

    // 6. 无序 / 任务列表
    if (UL_ITEM_RE.test(line)) {
      const startLine = baseLine + i
      const items: string[] = []
      let hasTaskItem = false

      while (i < lines.length) {
        const m = lines[i].match(UL_ITEM_RE)
        if (!m) break
        const itemLine = baseLine + i
        const itemAttr = sourceLineAttrs(itemLine, itemLine, includeSourceLines)
        const itemText = m[2].trim()
        const taskMatch = itemText.match(TASK_PREFIX_RE)
        if (taskMatch) {
          hasTaskItem = true
          const checked = taskMatch[1].toLowerCase() === 'x'
          const body = renderInline(taskMatch[2], resolvedLocalImages)
          items.push(
            `<li class="md-task-item${checked ? ' is-checked' : ''}"${itemAttr}>` +
              `<input type="checkbox" disabled${checked ? ' checked' : ''} />` +
              `<span>${body}</span>` +
              `</li>`,
          )
        } else {
          items.push(`<li${itemAttr}>${renderInline(itemText, resolvedLocalImages)}</li>`)
        }
        i++
      }
      const endLine = baseLine + i - 1

      const cls = hasTaskItem ? ' class="md-task-list"' : ''
      const listAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)
      html.push(`<ul${cls}${listAttr}>${items.join('')}</ul>`)
      continue
    }

    // 7. 有序列表
    if (OL_ITEM_RE.test(line)) {
      const startLine = baseLine + i
      const items: string[] = []
      while (i < lines.length) {
        const m = lines[i].match(OL_ITEM_RE)
        if (!m) break
        const itemLine = baseLine + i
        const itemAttr = sourceLineAttrs(itemLine, itemLine, includeSourceLines)
        items.push(`<li${itemAttr}>${renderInline(m[2].trim(), resolvedLocalImages)}</li>`)
        i++
      }
      const endLine = baseLine + i - 1
      const listAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)
      html.push(`<ol${listAttr}>${items.join('')}</ol>`)
      continue
    }

    // 8. 普通段落
    const startLine = baseLine + i
    const paraLines: string[] = [line.trim()]
    i++
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i].trim())
      i++
    }
    const endLine = baseLine + i - 1
    const paraHtml = paraLines
      .map((pl) => renderInline(pl, resolvedLocalImages))
      .join('<br />')
    const lineAttr = sourceLineAttrs(startLine, endLine, includeSourceLines)
    html.push(`<p${lineAttr}>${paraHtml}</p>`)
  }

  return html.join('\n')
}

/**
 * 零外部依赖、离线安全 Markdown 渲染器：
 * 先严格转义 HTML，禁用危险链接协议，支持 GFM 常用语法、代码块复制结构与受控本地相对路径图片。
 */
export function renderMarkdownToSafeHtml(
  markdown: string,
  options?: MarkdownRenderOptions,
): string {
  if (!markdown) return ''
  const normalized = markdown.replace(/\r\n?/g, '\n')
  return renderBlocks(
    normalized.split('\n'),
    1,
    Boolean(options?.includeSourceLines),
    options?.resolvedLocalImages,
  )
}
