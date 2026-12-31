import { fuzzyMatchScore, toPinyinInitials } from '../commands/pinyin'

export type SaveFormatCategory =
  | 'writing'
  | 'data'
  | 'markup_config'
  | 'web'
  | 'source'
  | 'ops'

export const SAVE_FORMAT_CATEGORY_LABELS: Record<SaveFormatCategory, string> = {
  writing: '写作与记录',
  data: '数据库与表格',
  markup_config: '标记与配置',
  web: 'Web 与脚本',
  source: '开发源码',
  ops: '运维与特殊名称',
}

export interface SaveFormatMeta {
  id: string
  label: string
  shortBadge: string
  preferredExt: string
  aliases: string[]
  exactFilenames?: string[]
  dotfilePrefixes?: string[]
  syntaxId: string
  category: SaveFormatCategory
  pinned?: boolean
  note?: string
}

export const COMPOUND_EXTENSIONS = ['d.ts', 'd.mts', 'd.cts'] as const

export const BLOCKED_OFFICE_EXTENSIONS = [
  'docx',
  'doc',
  'xlsx',
  'xls',
  'pptx',
  'ppt',
  'pdf',
  'pages',
  'numbers',
  'key',
] as const

export const SAVE_FORMATS: SaveFormatMeta[] = [
  // ===== 写作与记录 =====
  {
    id: 'plaintext',
    label: '纯文本',
    shortBadge: 'TXT',
    preferredExt: 'txt',
    aliases: ['text'],
    syntaxId: 'plaintext',
    category: 'writing',
    pinned: true,
  },
  {
    id: 'markdown',
    label: 'Markdown',
    shortBadge: 'MD',
    preferredExt: 'md',
    aliases: ['markdown', 'mdx'],
    syntaxId: 'markdown',
    category: 'writing',
    pinned: true,
  },
  {
    id: 'log',
    label: '日志文件',
    shortBadge: 'LOG',
    preferredExt: 'log',
    aliases: [],
    syntaxId: 'plaintext',
    category: 'writing',
  },
  {
    id: 'rst',
    label: 'reStructuredText',
    shortBadge: 'RST',
    preferredExt: 'rst',
    aliases: [],
    syntaxId: 'plaintext',
    category: 'writing',
  },
  {
    id: 'tex',
    label: 'LaTeX',
    shortBadge: 'TEX',
    preferredExt: 'tex',
    aliases: [],
    syntaxId: 'plaintext',
    category: 'writing',
  },

  // ===== 数据库与表格 =====
  {
    id: 'sql',
    label: 'SQL 脚本',
    shortBadge: 'SQL',
    preferredExt: 'sql',
    aliases: [],
    syntaxId: 'sql',
    category: 'data',
    pinned: true,
  },
  {
    id: 'csv',
    label: 'CSV 表格',
    shortBadge: 'CSV',
    preferredExt: 'csv',
    aliases: [],
    syntaxId: 'plaintext',
    category: 'data',
    pinned: true,
  },
  {
    id: 'tsv',
    label: 'TSV 制表符表格',
    shortBadge: 'TSV',
    preferredExt: 'tsv',
    aliases: [],
    syntaxId: 'plaintext',
    category: 'data',
  },

  // ===== 标记与配置 =====
  {
    id: 'xml',
    label: 'XML 文档',
    shortBadge: 'XML',
    preferredExt: 'xml',
    aliases: ['xsd', 'xsl', 'xslt', 'svg', 'plist'],
    syntaxId: 'xml',
    category: 'markup_config',
    pinned: true,
  },
  {
    id: 'json',
    label: 'JSON',
    shortBadge: 'JSON',
    preferredExt: 'json',
    aliases: [],
    syntaxId: 'json',
    category: 'markup_config',
    pinned: true,
  },
  {
    id: 'jsonc',
    label: 'JSON 含注释',
    shortBadge: 'JSONC',
    preferredExt: 'jsonc',
    aliases: [],
    syntaxId: 'json',
    category: 'markup_config',
  },
  {
    id: 'jsonl',
    label: 'JSON Lines',
    shortBadge: 'JSONL',
    preferredExt: 'jsonl',
    aliases: ['ndjson'],
    syntaxId: 'json',
    category: 'markup_config',
  },
  {
    id: 'yaml',
    label: 'YAML 配置',
    shortBadge: 'YAML',
    preferredExt: 'yaml',
    aliases: ['yml'],
    syntaxId: 'yaml',
    category: 'markup_config',
  },
  {
    id: 'toml',
    label: 'TOML 配置',
    shortBadge: 'TOML',
    preferredExt: 'toml',
    aliases: [],
    syntaxId: 'ini',
    category: 'markup_config',
  },
  {
    id: 'ini',
    label: 'INI / 配置文件',
    shortBadge: 'INI',
    preferredExt: 'ini',
    aliases: ['conf', 'cfg', 'properties'],
    syntaxId: 'ini',
    category: 'markup_config',
  },
  {
    id: 'env',
    label: '环境变量 (.env)',
    shortBadge: 'ENV',
    preferredExt: 'env',
    aliases: [],
    exactFilenames: ['.env'],
    dotfilePrefixes: ['.env.'],
    syntaxId: 'ini',
    category: 'markup_config',
  },

  // ===== Web 与脚本 =====
  {
    id: 'html',
    label: 'HTML',
    shortBadge: 'HTML',
    preferredExt: 'html',
    aliases: ['htm'],
    syntaxId: 'html',
    category: 'web',
  },
  {
    id: 'css',
    label: 'CSS 样式表',
    shortBadge: 'CSS',
    preferredExt: 'css',
    aliases: [],
    syntaxId: 'css',
    category: 'web',
  },
  {
    id: 'scss',
    label: 'SCSS / LESS',
    shortBadge: 'SCSS',
    preferredExt: 'scss',
    aliases: ['sass', 'less'],
    syntaxId: 'scss',
    category: 'web',
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    shortBadge: 'JS',
    preferredExt: 'js',
    aliases: ['jsx', 'mjs', 'cjs'],
    syntaxId: 'javascript',
    category: 'web',
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    shortBadge: 'TS',
    preferredExt: 'ts',
    aliases: ['tsx', 'mts', 'cts'],
    syntaxId: 'typescript',
    category: 'web',
  },
  {
    id: 'dts',
    label: 'TypeScript 声明',
    shortBadge: 'D.TS',
    preferredExt: 'd.ts',
    aliases: ['d.mts', 'd.cts'],
    syntaxId: 'typescript',
    category: 'web',
  },
  {
    id: 'vue',
    label: 'Vue 单文件',
    shortBadge: 'VUE',
    preferredExt: 'vue',
    aliases: [],
    syntaxId: 'html',
    category: 'web',
    note: '基础高亮',
  },
  {
    id: 'php',
    label: 'PHP',
    shortBadge: 'PHP',
    preferredExt: 'php',
    aliases: [],
    syntaxId: 'php',
    category: 'web',
  },

  // ===== 开发源码 =====
  {
    id: 'java',
    label: 'Java',
    shortBadge: 'JAVA',
    preferredExt: 'java',
    aliases: [],
    syntaxId: 'java',
    category: 'source',
  },
  {
    id: 'kotlin',
    label: 'Kotlin',
    shortBadge: 'KT',
    preferredExt: 'kt',
    aliases: ['kts'],
    syntaxId: 'kotlin',
    category: 'source',
  },
  {
    id: 'python',
    label: 'Python',
    shortBadge: 'PY',
    preferredExt: 'py',
    aliases: ['pyi'],
    syntaxId: 'python',
    category: 'source',
  },
  {
    id: 'go',
    label: 'Go',
    shortBadge: 'GO',
    preferredExt: 'go',
    aliases: [],
    syntaxId: 'go',
    category: 'source',
  },
  {
    id: 'rust',
    label: 'Rust',
    shortBadge: 'RS',
    preferredExt: 'rs',
    aliases: [],
    syntaxId: 'rust',
    category: 'source',
  },
  {
    id: 'swift',
    label: 'Swift',
    shortBadge: 'SWIFT',
    preferredExt: 'swift',
    aliases: [],
    syntaxId: 'swift',
    category: 'source',
  },
  {
    id: 'cpp',
    label: 'C / C++',
    shortBadge: 'C++',
    preferredExt: 'cpp',
    aliases: ['c', 'h', 'cc', 'hpp'],
    syntaxId: 'cpp',
    category: 'source',
  },
  {
    id: 'csharp',
    label: 'C#',
    shortBadge: 'C#',
    preferredExt: 'cs',
    aliases: [],
    syntaxId: 'csharp',
    category: 'source',
  },
  {
    id: 'ruby',
    label: 'Ruby',
    shortBadge: 'RB',
    preferredExt: 'rb',
    aliases: [],
    syntaxId: 'ruby',
    category: 'source',
  },
  {
    id: 'dart',
    label: 'Dart',
    shortBadge: 'DART',
    preferredExt: 'dart',
    aliases: [],
    syntaxId: 'dart',
    category: 'source',
  },
  {
    id: 'lua',
    label: 'Lua',
    shortBadge: 'LUA',
    preferredExt: 'lua',
    aliases: [],
    syntaxId: 'lua',
    category: 'source',
  },

  // ===== 运维与特殊名称 =====
  {
    id: 'shell',
    label: 'Shell 脚本',
    shortBadge: 'SH',
    preferredExt: 'sh',
    aliases: ['bash', 'zsh'],
    syntaxId: 'shell',
    category: 'ops',
  },
  {
    id: 'powershell',
    label: 'PowerShell',
    shortBadge: 'PS1',
    preferredExt: 'ps1',
    aliases: [],
    syntaxId: 'powershell',
    category: 'ops',
  },
  {
    id: 'batch',
    label: 'Windows 批处理',
    shortBadge: 'BAT',
    preferredExt: 'bat',
    aliases: ['cmd'],
    syntaxId: 'bat',
    category: 'ops',
  },
  {
    id: 'dockerfile',
    label: 'Dockerfile',
    shortBadge: 'DOCKER',
    preferredExt: '',
    aliases: [],
    exactFilenames: ['Dockerfile'],
    syntaxId: 'dockerfile',
    category: 'ops',
  },
  {
    id: 'makefile',
    label: 'Makefile',
    shortBadge: 'MAKE',
    preferredExt: '',
    aliases: [],
    exactFilenames: ['Makefile'],
    syntaxId: 'shell',
    category: 'ops',
  },
  {
    id: 'gitignore',
    label: 'Git / NPM 忽略配置',
    shortBadge: 'DOT',
    preferredExt: '',
    aliases: [],
    exactFilenames: ['.gitignore', '.npmrc'],
    syntaxId: 'ini',
    category: 'ops',
  },
]

export const PINNED_FORMAT_IDS = ['plaintext', 'markdown', 'sql', 'xml', 'json', 'csv'] as const

export function getPinnedSaveFormats(): SaveFormatMeta[] {
  return PINNED_FORMAT_IDS.map((id) => SAVE_FORMATS.find((f) => f.id === id)).filter(
    (x): x is SaveFormatMeta => Boolean(x),
  )
}

export function getSaveFormatById(id: string | null | undefined): SaveFormatMeta | undefined {
  if (!id) return undefined
  return SAVE_FORMATS.find((f) => f.id === id)
}

export function getFormatDisplayTitle(formatId: string, customExt = ''): string {
  if (formatId === 'exact') return '保留完整文件名（不补后缀）'
  if (formatId === 'custom') {
    const clean = normalizeClientExtension(customExt)
    return clean ? `自定义扩展名 (.${clean})` : '自定义扩展名'
  }
  const meta = getSaveFormatById(formatId)
  if (!meta) return formatId
  if (meta.preferredExt) {
    return `${meta.label} (.${meta.preferredExt})`
  }
  if (meta.exactFilenames?.length) {
    return `${meta.label} (${meta.exactFilenames[0]})`
  }
  return meta.label
}

export function normalizeClientExtension(ext: string): string {
  const trimmed = ext.trim().replace(/^\.+|\.+$/g, '')
  let out = ''
  let prevDot = false
  for (const ch of trimmed) {
    if (/[\\/:*?"<>|\s]/.test(ch)) continue
    if (ch === '.') {
      if (prevDot || out.length === 0) continue
      prevDot = true
      out += ch
    } else {
      prevDot = false
      out += ch
    }
  }
  return out.replace(/\.+$/, '').slice(0, 24)
}

export function isBlockedOfficeFilename(filename: string): boolean {
  const trimmed = filename.trim()
  const dot = trimmed.lastIndexOf('.')
  if (dot <= 0 || dot >= trimmed.length - 1) return false
  const ext = trimmed.slice(dot + 1).toLowerCase()
  return (BLOCKED_OFFICE_EXTENSIONS as readonly string[]).includes(ext)
}

export interface SplitFilenameResult {
  stem: string
  ext: string
  isSpecialExact: boolean
  isDotfile: boolean
}

export function isExactSpecialFilename(filename: string): SaveFormatMeta | null {
  const base = (filename.split(/[/\\]/).pop() ?? filename).trim()
  if (!base) return null
  const lower = base.toLowerCase()

  for (const fmt of SAVE_FORMATS) {
    if (fmt.exactFilenames?.some((e) => e.toLowerCase() === lower)) {
      return fmt
    }
    if (fmt.dotfilePrefixes?.some((p) => lower.startsWith(p.toLowerCase()) && lower.length > p.length)) {
      return fmt
    }
  }
  return null
}

/**
 * 拆分主名与后缀：
 * - `.env` / `.env.local` / `.gitignore` / `Dockerfile` / `Makefile` 视为特殊完整文件名，不拆分普通后缀；
 * - 复合后缀（`types.d.ts`）优先最长匹配；
 * - `report.v2.SQL` 拆为 `stem = "report.v2"`, `ext = "SQL"`（保留原大小写与中间点）。
 */
export function splitFilenameForFormat(rawName: string): SplitFilenameResult {
  const trimmed = rawName.trim()
  if (!trimmed) {
    return { stem: '', ext: '', isSpecialExact: false, isDotfile: false }
  }

  if (isExactSpecialFilename(trimmed)) {
    return {
      stem: trimmed,
      ext: '',
      isSpecialExact: true,
      isDotfile: trimmed.startsWith('.'),
    }
  }

  if (trimmed.startsWith('.')) {
    return { stem: trimmed, ext: '', isSpecialExact: false, isDotfile: true }
  }

  const lower = trimmed.toLowerCase()
  for (const compound of COMPOUND_EXTENSIONS) {
    const suffix = `.${compound}`
    if (lower.length > suffix.length && lower.endsWith(suffix)) {
      const cut = trimmed.length - suffix.length
      return {
        stem: trimmed.slice(0, cut),
        ext: trimmed.slice(cut + 1),
        isSpecialExact: false,
        isDotfile: false,
      }
    }
  }

  const dot = trimmed.lastIndexOf('.')
  if (dot > 0 && dot < trimmed.length - 1) {
    return {
      stem: trimmed.slice(0, dot),
      ext: trimmed.slice(dot + 1),
      isSpecialExact: false,
      isDotfile: false,
    }
  }

  return { stem: trimmed, ext: '', isSpecialExact: false, isDotfile: false }
}

export function findFormatByExtension(ext: string): SaveFormatMeta | undefined {
  const norm = normalizeClientExtension(ext).toLowerCase()
  if (!norm) return undefined
  return SAVE_FORMATS.find(
    (f) => f.preferredExt.toLowerCase() === norm || f.aliases.some((a) => a.toLowerCase() === norm),
  )
}

export function detectFormatFromFilename(filename: string): {
  formatId: string
  customExt: string
  ext: string
} {
  const base = (filename.split(/[/\\]/).pop() ?? filename).trim()
  if (!base) {
    return { formatId: 'plaintext', customExt: '', ext: '' }
  }

  const exact = isExactSpecialFilename(base)
  if (exact) {
    return { formatId: exact.id, customExt: '', ext: '' }
  }

  const parts = splitFilenameForFormat(base)
  if (!parts.ext) {
    return { formatId: 'exact', customExt: '', ext: '' }
  }

  const matched = findFormatByExtension(parts.ext)
  if (matched) {
    return { formatId: matched.id, customExt: '', ext: parts.ext }
  }

  return { formatId: 'custom', customExt: parts.ext, ext: parts.ext }
}

export function getDefaultFormatIdForLanguage(languageId: string, fallbackFormatId = 'plaintext'): string {
  const direct = SAVE_FORMATS.find((f) => f.id === languageId)
  if (direct) return direct.id
  const bySyntax = SAVE_FORMATS.find((f) => f.syntaxId === languageId)
  return bySyntax?.id ?? fallbackFormatId
}

/**
 * 在保存面板中主动选择目标格式时更新文件名：
 * - `查询` + 选 SQL → `查询.sql`
 * - `查询.txt` + 改选 XML → `查询.xml`（禁止双后缀）
 * - `guide.markdown` + 仍选 Markdown → 保留 `guide.markdown`（同类别名不强制改写）
 * - `types.d.ts` + 改选 JSON → `types.json`
 * - `report.v2.sql` + 改选 XML → `report.v2.xml`
 * - 选 `exact` → 原样保留
 * - 选 `dockerfile`/`makefile`/`gitignore`/`env` 等特殊无普通后缀格式 → 若当前为空或通用名则切换为默认精确名
 */
export function applyFormatToFilename(
  currentName: string,
  targetFormatId: string,
  customExt = '',
): string {
  const trimmed = currentName.trim()
  if (targetFormatId === 'exact') {
    return trimmed
  }

  if (targetFormatId === 'custom') {
    const cleanExt = normalizeClientExtension(customExt)
    if (!trimmed) return cleanExt ? `未命名.${cleanExt}` : ''
    if (!cleanExt) return trimmed
    const parts = splitFilenameForFormat(trimmed)
    const stem = parts.stem || trimmed
    return `${stem}.${cleanExt}`
  }

  const target = getSaveFormatById(targetFormatId)
  if (!target) return trimmed

  // 特殊精确文件名（如 Dockerfile / Makefile / .gitignore / .env）
  if (!target.preferredExt && target.exactFilenames?.length) {
    if (trimmed && isExactSpecialFilename(trimmed)?.id === target.id) {
      return trimmed
    }
    return target.exactFilenames[0]
  }
  if (target.id === 'env' && trimmed && isExactSpecialFilename(trimmed)?.id === 'env') {
    return trimmed
  }

  if (!trimmed) {
    return target.preferredExt ? `.${target.preferredExt}` : ''
  }

  const parts = splitFilenameForFormat(trimmed)
  // 若已有后缀属于同一格式（含别名与大小写），保留原输入不强制改写（例如 guide.markdown / config.yml / report.v2.SQL）
  if (parts.ext) {
    const currentMatched = findFormatByExtension(parts.ext)
    if (currentMatched?.id === target.id) {
      return trimmed
    }
  }

  const stem = parts.isSpecialExact ? parts.stem : parts.stem || trimmed
  if (target.id === 'env' && (stem === '.env' || stem.startsWith('.env.'))) {
    return stem
  }
  return target.preferredExt ? `${stem}.${target.preferredExt}` : stem
}

/**
 * 用户在名称输入框中键入时，反向同步格式下拉框，但绝不改写输入框文本（避免打字时抢光标）。
 */
export function syncFormatFromTypedFilename(
  rawName: string,
  currentFormatId: string,
  currentCustomExt = '',
): { formatId: string; customExt: string } {
  const trimmed = rawName.trim()
  if (!trimmed) {
    return { formatId: currentFormatId, customExt: currentCustomExt }
  }

  const exact = isExactSpecialFilename(trimmed)
  if (exact) {
    return { formatId: exact.id, customExt: '' }
  }

  // 点开头但未匹配已知特殊名（如 `.editorconfig`）→ 保持完整文件名，不补后缀
  if (trimmed.startsWith('.') && trimmed.length > 1) {
    return { formatId: 'exact', customExt: '' }
  }

  const parts = splitFilenameForFormat(trimmed)
  if (!parts.ext) {
    // 用户尚未输入后缀时保留当前选中的格式，等失焦或提交时再补全
    return { formatId: currentFormatId, customExt: currentCustomExt }
  }

  const matched = findFormatByExtension(parts.ext)
  if (matched) {
    return { formatId: matched.id, customExt: '' }
  }

  // 未知自定义扩展名（如 demo.abc）→ 保留并切至自定义扩展名，不丢弃
  return { formatId: 'custom', customExt: parts.ext }
}

/**
 * 失焦或回车确认保存时整理最终文件名（补全缺失后缀，保留同类别名、大小写、特殊名和未知自定义后缀）。
 */
export function finalizeFilenameForSave(
  rawName: string,
  formatId: string,
  customExt = '',
): string {
  const trimmed = rawName.trim()
  if (!trimmed) return ''

  if (formatId === 'exact') {
    return trimmed
  }

  if (isExactSpecialFilename(trimmed) || trimmed.startsWith('.')) {
    return trimmed
  }

  const parts = splitFilenameForFormat(trimmed)
  if (parts.ext) {
    if (formatId === 'custom') {
      return trimmed
    }
    const matched = findFormatByExtension(parts.ext)
    if (matched?.id === formatId) {
      return trimmed
    }
    // 已有明确后缀但用户没切换格式：若是已知格式或用户主动手打的未知后缀，保持原输入
    return trimmed
  }

  // 无后缀：按当前选定格式补全首选扩展名
  return applyFormatToFilename(trimmed, formatId, customExt)
}

/**
 * 获取保存面板打开时名称输入框主名选中区间（只选中主名，保留扩展名）。
 */
export function getStemSelectionRange(filename: string): [number, number] {
  const parts = splitFilenameForFormat(filename)
  if (!filename) return [0, 0]
  if (parts.isSpecialExact || !parts.ext) {
    return [0, filename.length]
  }
  return [0, parts.stem.length]
}

export interface ContentFormatSuggestion {
  formatId: string
  reason: string
}

/**
 * 纯本地轻量启发式内容建议（绝不联网；仅在置信度明显时给出，用户主动选择后永不覆盖）。
 */
export function suggestFormatFromContent(content: string): ContentFormatSuggestion | null {
  const trimmed = content.trim()
  if (trimmed.length < 8) return null

  // 1. XML 声明或常见 XML 根元素
  if (/^<\?xml\b/i.test(trimmed)) {
    return { formatId: 'xml', reason: '检测到 XML 声明' }
  }
  if (/^<(mapper|project|configuration|beans|plist|svg)\b[\s>]/i.test(trimmed)) {
    return { formatId: 'xml', reason: '检测到 XML 标记结构' }
  }

  // 2. 典型 SQL 语句
  if (
    /\b(SELECT\b[\s\S]{1,240}\bFROM\b|CREATE\s+(OR\s+REPLACE\s+)?(TABLE|VIEW|INDEX|DATABASE)\b|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b|ALTER\s+TABLE\b)/i.test(
      trimmed,
    )
  ) {
    return { formatId: 'sql', reason: '检测到 SQL 查询语句' }
  }

  // 3. 合法 JSON 对象或数组
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object') {
        return { formatId: 'json', reason: '检测到标准 JSON 结构' }
      }
    } catch {
      // ignore invalid json
    }
  }

  // 4. 高置信度 Markdown（至少包含一级/二级标题 + 列表或代码块/引用）
  const hasMdHeading = /^#{1,3}\s+\S+/m.test(trimmed)
  const hasMdStructure =
    /(^[-*+]\s+\S+|^\d+\.\s+\S+|^```|^>\s+\S+|\[[^\]]+\]\([^)]+\))/m.test(trimmed)
  if (hasMdHeading && hasMdStructure) {
    return { formatId: 'markdown', reason: '检测到 Markdown 标题与列表结构' }
  }

  return null
}

/**
 * 搜索可保存格式：支持扩展名（`sql` / `.xml` / `md`）、英文名（`Markdown`）、中文名与拼音首字母。
 */
export function searchSaveFormats(query: string): SaveFormatMeta[] {
  const q = query.trim().replace(/^\.+/, '')
  if (!q) return SAVE_FORMATS

  return SAVE_FORMATS.map((fmt) => {
    const candidates = [
      fmt.label,
      fmt.id,
      fmt.shortBadge,
      fmt.preferredExt,
      `.${fmt.preferredExt}`,
      toPinyinInitials(fmt.label),
      ...fmt.aliases,
      ...fmt.aliases.map((a) => `.${a}`),
      ...(fmt.exactFilenames ?? []),
    ].filter(Boolean)
    const score = fuzzyMatchScore(q, candidates)
    return { fmt, score }
  })
    .filter((item) => item.score !== null)
    .sort((a, b) => {
      const diff = (b.score ?? 0) - (a.score ?? 0)
      if (diff !== 0) return diff
      return Number(Boolean(b.fmt.pinned)) - Number(Boolean(a.fmt.pinned))
    })
    .map((item) => item.fmt)
}

/**
 * 长文件名中间省略，始终保留末尾扩展名可见（如 `monthly_receipt_…_v2.sql`）。
 */
export function formatMiddleEllipsisFilename(filename: string, maxChars = 30): string {
  if (filename.length <= maxChars) return filename
  const parts = splitFilenameForFormat(filename)
  const suffix = parts.ext ? `.${parts.ext}` : ''
  const keepTail = Math.max(suffix.length + 4, Math.min(12, Math.floor(maxChars * 0.4)))
  const keepHead = Math.max(6, maxChars - keepTail - 1)
  if (keepHead + keepTail + 1 >= filename.length) return filename
  return `${filename.slice(0, keepHead)}…${filename.slice(filename.length - keepTail)}`
}

/**
 * 获取草稿或状态栏用的紧凑类型短标（如 SQL / XML / MD / TXT / CSV）。
 */
export function getShortTypeBadge(filename: string, languageId: string): string {
  const detected = detectFormatFromFilename(filename)
  if (detected.formatId !== 'exact' && detected.formatId !== 'custom') {
    const meta = getSaveFormatById(detected.formatId)
    if (meta) return meta.shortBadge
  }
  if (detected.formatId === 'custom' && detected.customExt) {
    return detected.customExt.toUpperCase().slice(0, 6)
  }
  const byLang = SAVE_FORMATS.find((f) => f.id === languageId || f.syntaxId === languageId)
  return byLang?.shortBadge ?? 'TXT'
}
