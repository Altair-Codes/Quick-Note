import {
  detectFormatFromFilename,
  getSaveFormatById,
  isExactSpecialFilename,
} from './formats'

export interface LanguageMeta {
  id: string
  label: string
  extensions: string[]
  exactFilenames?: string[]
  isPlainText?: boolean
  note?: string
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { id: 'plaintext', label: '纯文本', extensions: ['txt', 'log', 'text', 'csv', 'tsv', 'rst', 'tex'], isPlainText: true },
  { id: 'markdown', label: 'Markdown', extensions: ['md', 'markdown', 'mdx'], isPlainText: true },
  { id: 'sql', label: 'SQL', extensions: ['sql'] },
  { id: 'xml', label: 'XML', extensions: ['xml', 'xsd', 'xsl', 'xslt', 'svg', 'plist'] },
  { id: 'json', label: 'JSON', extensions: ['json', 'jsonc', 'jsonl', 'ndjson'] },
  { id: 'yaml', label: 'YAML', extensions: ['yaml', 'yml'] },
  {
    id: 'ini',
    label: 'INI / TOML / ENV',
    extensions: ['toml', 'ini', 'conf', 'cfg', 'properties', 'env'],
    exactFilenames: ['.env', '.gitignore', '.npmrc'],
  },
  { id: 'typescript', label: 'TypeScript', extensions: ['ts', 'tsx', 'mts', 'cts', 'd.ts', 'd.mts', 'd.cts'] },
  { id: 'javascript', label: 'JavaScript', extensions: ['js', 'jsx', 'mjs', 'cjs'] },
  { id: 'html', label: 'HTML / Vue', extensions: ['html', 'htm', 'vue'], note: 'Vue 使用基础高亮' },
  { id: 'css', label: 'CSS', extensions: ['css'] },
  { id: 'scss', label: 'SCSS / LESS', extensions: ['scss', 'sass', 'less'] },
  { id: 'php', label: 'PHP', extensions: ['php'] },
  { id: 'rust', label: 'Rust', extensions: ['rs'] },
  { id: 'python', label: 'Python', extensions: ['py', 'pyi'] },
  { id: 'go', label: 'Go', extensions: ['go'] },
  { id: 'java', label: 'Java', extensions: ['java'] },
  { id: 'kotlin', label: 'Kotlin', extensions: ['kt', 'kts'] },
  { id: 'swift', label: 'Swift', extensions: ['swift'] },
  { id: 'cpp', label: 'C / C++', extensions: ['c', 'h', 'cpp', 'cc', 'hpp'] },
  { id: 'csharp', label: 'C#', extensions: ['cs'] },
  { id: 'ruby', label: 'Ruby', extensions: ['rb'] },
  { id: 'dart', label: 'Dart', extensions: ['dart'] },
  { id: 'lua', label: 'Lua', extensions: ['lua'] },
  {
    id: 'shell',
    label: 'Shell',
    extensions: ['sh', 'bash', 'zsh'],
    exactFilenames: ['Makefile'],
  },
  { id: 'dockerfile', label: 'Dockerfile', extensions: [], exactFilenames: ['Dockerfile'] },
  { id: 'powershell', label: 'PowerShell', extensions: ['ps1'] },
  { id: 'bat', label: 'Batch', extensions: ['bat', 'cmd'] },
]

export function detectLanguageFromFilename(filename: string): string {
  const exact = isExactSpecialFilename(filename)
  if (exact) {
    return exact.syntaxId
  }

  const detected = detectFormatFromFilename(filename)
  const formatMeta = getSaveFormatById(detected.formatId)
  if (formatMeta) {
    return formatMeta.syntaxId
  }

  return 'plaintext'
}

export function getLanguageLabel(languageId: string): string {
  return SUPPORTED_LANGUAGES.find((l) => l.id === languageId)?.label ?? languageId
}

export function isPlainTextLanguage(languageId: string): boolean {
  return languageId === 'plaintext' || languageId === 'markdown'
}

export function fileBadgeSpec(filename: string): { text: string; color: string } {
  const base = (filename.split(/[/\\]/).pop() ?? filename).toLowerCase()
  if (base === 'dockerfile') return { text: 'DK', color: '#2496ED' }
  if (base === 'makefile') return { text: 'MK', color: '#6E7781' }
  if (base.startsWith('.env')) return { text: 'ENV', color: '#B58900' }

  const ext = base.includes('.') ? base.split('.').pop() ?? '' : ''
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return { text: 'TS', color: '#3178C6' }
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return { text: 'JS', color: '#D4A820' }
    case 'vue':
      return { text: 'V', color: '#42B883' }
    case 'rs':
      return { text: 'RS', color: '#DE5D36' }
    case 'css':
    case 'scss':
    case 'less':
      return { text: '#', color: '#7B61FF' }
    case 'json':
    case 'jsonc':
    case 'jsonl':
      return { text: '{}', color: '#C99B3B' }
    case 'md':
    case 'markdown':
    case 'mdx':
      return { text: 'MD', color: '#6E7781' }
    case 'py':
    case 'pyi':
      return { text: 'PY', color: '#3B7BBF' }
    case 'go':
      return { text: 'GO', color: '#00ADD8' }
    case 'sql':
      return { text: 'SQL', color: '#D17A3A' }
    case 'xml':
    case 'xsd':
    case 'xsl':
    case 'xslt':
    case 'plist':
    case 'svg':
      return { text: 'XML', color: '#C25B28' }
    case 'yaml':
    case 'yml':
      return { text: 'YML', color: '#A3488C' }
    case 'csv':
    case 'tsv':
      return { text: 'CSV', color: '#2F8F5B' }
    case 'html':
    case 'htm':
      return { text: '<>', color: '#E34F26' }
    default:
      return { text: '', color: '#8C959F' }
  }
}
