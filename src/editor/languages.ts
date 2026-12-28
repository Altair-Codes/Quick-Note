export interface LanguageMeta {
  id: string
  label: string
  extensions: string[]
  exactFilenames?: string[]
  isPlainText?: boolean
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { id: 'plaintext', label: '纯文本', extensions: ['txt', 'log', 'text'], isPlainText: true },
  { id: 'markdown', label: 'Markdown', extensions: ['md', 'markdown', 'mdx'], isPlainText: true },
  { id: 'typescript', label: 'TypeScript', extensions: ['ts', 'tsx', 'mts', 'cts'] },
  { id: 'javascript', label: 'JavaScript', extensions: ['js', 'jsx', 'mjs', 'cjs'] },
  { id: 'json', label: 'JSON', extensions: ['json', 'jsonc'] },
  { id: 'html', label: 'HTML', extensions: ['html', 'htm', 'vue', 'svg'] },
  { id: 'css', label: 'CSS', extensions: ['css'] },
  { id: 'scss', label: 'SCSS', extensions: ['scss', 'sass'] },
  { id: 'rust', label: 'Rust', extensions: ['rs'] },
  { id: 'python', label: 'Python', extensions: ['py', 'pyi'] },
  { id: 'go', label: 'Go', extensions: ['go'] },
  { id: 'java', label: 'Java', extensions: ['java'] },
  { id: 'swift', label: 'Swift', extensions: ['swift'] },
  { id: 'cpp', label: 'C / C++', extensions: ['c', 'h', 'cpp', 'cc', 'hpp'] },
  { id: 'sql', label: 'SQL', extensions: ['sql'] },
  { id: 'yaml', label: 'YAML', extensions: ['yaml', 'yml'] },
  { id: 'ini', label: 'INI / TOML', extensions: ['toml', 'ini', 'conf', 'cfg', 'env'], exactFilenames: ['.env', '.gitignore', '.npmrc'] },
  { id: 'xml', label: 'XML', extensions: ['xml', 'plist'] },
  { id: 'shell', label: 'Shell', extensions: ['sh', 'bash', 'zsh'], exactFilenames: ['Makefile', 'Dockerfile'] },
]

export function detectLanguageFromFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename
  const lowerBase = base.toLowerCase()

  for (const lang of SUPPORTED_LANGUAGES) {
    if (lang.exactFilenames?.some((f) => f.toLowerCase() === lowerBase)) {
      return lang.id
    }
  }

  const dotIdx = lowerBase.lastIndexOf('.')
  if (dotIdx > 0 && dotIdx < lowerBase.length - 1) {
    const ext = lowerBase.slice(dotIdx + 1)
    for (const lang of SUPPORTED_LANGUAGES) {
      if (lang.extensions.includes(ext)) {
        return lang.id
      }
    }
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
  const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() ?? '' : ''
  switch (ext) {
    case 'ts':
    case 'tsx':
      return { text: 'TS', color: '#3178C6' }
    case 'js':
    case 'jsx':
      return { text: 'JS', color: '#D4A820' }
    case 'vue':
      return { text: 'V', color: '#42B883' }
    case 'rs':
      return { text: 'RS', color: '#DE5D36' }
    case 'css':
    case 'scss':
      return { text: '#', color: '#7B61FF' }
    case 'json':
      return { text: '{}', color: '#C99B3B' }
    case 'md':
    case 'markdown':
      return { text: 'MD', color: '#6E7781' }
    case 'py':
      return { text: 'PY', color: '#3B7BBF' }
    case 'go':
      return { text: 'GO', color: '#00ADD8' }
    case 'sql':
      return { text: 'SQL', color: '#D17A3A' }
    case 'html':
      return { text: '<>', color: '#E34F26' }
    default:
      return { text: '', color: '#8C959F' }
  }
}
