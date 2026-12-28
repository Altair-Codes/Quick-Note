import { describe, expect, it } from 'vitest'
import { detectLanguageFromFilename, isPlainTextLanguage } from '../languages'

describe('语言识别与纯文本/代码模式区分', () => {
  it('正确识别常规后缀及 .env / Makefile 等无常规后缀文件', () => {
    expect(detectLanguageFromFilename('周末随记.txt')).toBe('plaintext')
    expect(detectLanguageFromFilename('README.md')).toBe('markdown')
    expect(detectLanguageFromFilename('save.ts')).toBe('typescript')
    expect(detectLanguageFromFilename('.env')).toBe('ini')
    expect(detectLanguageFromFilename('Makefile')).toBe('shell')
    expect(detectLanguageFromFilename('src/main.rs')).toBe('rust')
  })

  it('区分纯文本场景与代码场景', () => {
    expect(isPlainTextLanguage('plaintext')).toBe(true)
    expect(isPlainTextLanguage('markdown')).toBe(true)
    expect(isPlainTextLanguage('typescript')).toBe(false)
    expect(isPlainTextLanguage('rust')).toBe(false)
  })
})
