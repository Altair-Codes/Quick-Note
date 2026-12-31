import { describe, expect, it } from 'vitest'
import tauriConf from '../../../src-tauri/tauri.conf.json'
import { detectLanguageFromFilename, isPlainTextLanguage } from '../languages'
import {
  applyFormatToFilename,
  BLOCKED_OFFICE_EXTENSIONS,
  detectFormatFromFilename,
  finalizeFilenameForSave,
  formatMiddleEllipsisFilename,
  getPinnedSaveFormats,
  getStemSelectionRange,
  isBlockedOfficeFilename,
  SAVE_FORMATS,
  searchSaveFormats,
  splitFilenameForFormat,
  suggestFormatFromContent,
  syncFormatFromTypedFilename,
} from '../formats'

describe('语言识别与纯文本/代码模式区分', () => {
  it('正确识别常规后缀、别名及 .env / .env.local / Dockerfile / Makefile', () => {
    expect(detectLanguageFromFilename('周末随记.txt')).toBe('plaintext')
    expect(detectLanguageFromFilename('统计.sql')).toBe('sql')
    expect(detectLanguageFromFilename('mapper.xml')).toBe('xml')
    expect(detectLanguageFromFilename('Info.plist')).toBe('xml')
    expect(detectLanguageFromFilename('README.md')).toBe('markdown')
    expect(detectLanguageFromFilename('guide.markdown')).toBe('markdown')
    expect(detectLanguageFromFilename('save.ts')).toBe('typescript')
    expect(detectLanguageFromFilename('types.d.ts')).toBe('typescript')
    expect(detectLanguageFromFilename('.env')).toBe('ini')
    expect(detectLanguageFromFilename('.env.local')).toBe('ini')
    expect(detectLanguageFromFilename('Makefile')).toBe('shell')
    expect(detectLanguageFromFilename('Dockerfile')).toBe('dockerfile')
    expect(detectLanguageFromFilename('src/main.rs')).toBe('rust')
    expect(detectLanguageFromFilename('table.csv')).toBe('plaintext')
    expect(detectLanguageFromFilename('table.tsv')).toBe('plaintext')
  })

  it('区分纯文本场景与代码场景', () => {
    expect(isPlainTextLanguage('plaintext')).toBe(true)
    expect(isPlainTextLanguage('markdown')).toBe(true)
    expect(isPlainTextLanguage('sql')).toBe(false)
    expect(isPlainTextLanguage('xml')).toBe(false)
    expect(isPlainTextLanguage('typescript')).toBe(false)
    expect(isPlainTextLanguage('rust')).toBe(false)
  })
})

describe('统一可保存格式清单与第 4.2 节文件名同步规则', () => {
  it('首屏置顶固定 6 项且 TXT/CSV/TSV 独立存在', () => {
    expect(getPinnedSaveFormats().map((f) => f.id)).toEqual([
      'plaintext',
      'markdown',
      'sql',
      'xml',
      'json',
      'csv',
    ])
    const txt = SAVE_FORMATS.find((f) => f.id === 'plaintext')
    const csv = SAVE_FORMATS.find((f) => f.id === 'csv')
    const tsv = SAVE_FORMATS.find((f) => f.id === 'tsv')
    expect(txt?.syntaxId).toBe('plaintext')
    expect(csv?.syntaxId).toBe('plaintext')
    expect(tsv?.syntaxId).toBe('plaintext')
    expect(new Set([txt?.id, csv?.id, tsv?.id]).size).toBe(3)
  })

  it('满足第 4.2 节全部 8 类文件名与格式替换规则，无双后缀', () => {
    // 1. 名称填 查询，选 SQL → 查询.sql
    expect(applyFormatToFilename('查询', 'sql')).toBe('查询.sql')
    expect(finalizeFilenameForSave('查询', 'sql')).toBe('查询.sql')

    // 2. 查询.txt 改选 XML → 查询.xml（禁止双后缀）
    expect(applyFormatToFilename('查询.txt', 'xml')).toBe('查询.xml')
    expect(applyFormatToFilename('查询.xml', 'plaintext')).toBe('查询.txt')

    // 3. 选 TXT 后手输 README.md → 下拉自动变为 Markdown
    expect(syncFormatFromTypedFilename('README.md', 'plaintext')).toEqual({
      formatId: 'markdown',
      customExt: '',
    })

    // 4. 手输 report.v2.SQL → 识别大小写并保留原拼写和中间点
    expect(syncFormatFromTypedFilename('report.v2.SQL', 'plaintext')).toEqual({
      formatId: 'sql',
      customExt: '',
    })
    expect(finalizeFilenameForSave('report.v2.SQL', 'sql')).toBe('report.v2.SQL')

    // 5. 手输 guide.markdown / config.yml → 同类别名不强制改写
    expect(syncFormatFromTypedFilename('guide.markdown', 'plaintext').formatId).toBe('markdown')
    expect(applyFormatToFilename('guide.markdown', 'markdown')).toBe('guide.markdown')
    expect(syncFormatFromTypedFilename('config.yml', 'plaintext').formatId).toBe('yaml')
    expect(applyFormatToFilename('config.yml', 'yaml')).toBe('config.yml')

    // 6. 复合后缀最长匹配：types.d.ts 改选 JSON → types.json；report.v2.sql 改选 XML → report.v2.xml
    expect(splitFilenameForFormat('types.d.ts')).toMatchObject({ stem: 'types', ext: 'd.ts' })
    expect(applyFormatToFilename('types.d.ts', 'json')).toBe('types.json')
    expect(applyFormatToFilename('report.v2.sql', 'xml')).toBe('report.v2.xml')

    // 7. 精确名称与特殊点文件原样保留，不自动补 TXT
    for (const special of ['.env', '.env.local', '.gitignore', 'Dockerfile', 'Makefile']) {
      const synced = syncFormatFromTypedFilename(special, 'plaintext')
      expect(finalizeFilenameForSave(special, synced.formatId)).toBe(special)
    }

    // 8. 自定义后缀 demo.abc 与无后缀 LICENSE
    expect(syncFormatFromTypedFilename('demo.abc', 'plaintext')).toEqual({
      formatId: 'custom',
      customExt: 'abc',
    })
    expect(finalizeFilenameForSave('demo.abc', 'custom', 'abc')).toBe('demo.abc')
    expect(applyFormatToFilename('demo.abc', 'sql')).toBe('demo.sql')
    expect(finalizeFilenameForSave('LICENSE', 'exact')).toBe('LICENSE')
  })

  it('打开保存面板时仅选中主名并保留扩展名', () => {
    expect(getStemSelectionRange('月度汇总.sql')).toEqual([0, 4])
    expect(getStemSelectionRange('types.d.ts')).toEqual([0, 5])
    expect(getStemSelectionRange('Dockerfile')).toEqual([0, 10])
    expect(getStemSelectionRange('.env.local')).toEqual([0, 10])
  })

  it('支持按扩展名、带点后缀、英文名和中文名搜索格式', () => {
    expect(searchSaveFormats('sql')[0]?.id).toBe('sql')
    expect(searchSaveFormats('.xml')[0]?.id).toBe('xml')
    expect(searchSaveFormats('md').some((f) => f.id === 'markdown')).toBe(true)
    expect(searchSaveFormats('Markdown')[0]?.id).toBe('markdown')
    expect(searchSaveFormats('纯文本')[0]?.id).toBe('plaintext')
  })

  it('轻量内容建议只对高置信度内容触发，普通段落维持默认', () => {
    expect(
      suggestFormatFromContent('<?xml version="1.0" encoding="UTF-8"?>\n<mapper/>')?.formatId,
    ).toBe('xml')
    expect(
      suggestFormatFromContent('SELECT project_id, COUNT(*) FROM receipts GROUP BY project_id;')
        ?.formatId,
    ).toBe('sql')
    expect(suggestFormatFromContent('# 周会纪要\n\n- 确认发布窗口\n- 回归测试')?.formatId).toBe(
      'markdown',
    )
    expect(suggestFormatFromContent('{"name": "FrostNote", "offline": true}')?.formatId).toBe(
      'json',
    )
    expect(suggestFormatFromContent('今天下午三点开会，记得带测试报告。')).toBeNull()
  })

  it('拦截办公二进制伪装后缀与长文件名中间省略保留扩展名', () => {
    expect(isBlockedOfficeFilename('报告.docx')).toBe(true)
    expect(isBlockedOfficeFilename('数据.XLSX')).toBe(true)
    expect(isBlockedOfficeFilename('文档.pdf')).toBe(true)
    expect(isBlockedOfficeFilename('mapper.xml')).toBe(false)

    const longName = '2026_Q4_enterprise_financial_monthly_reconciliation_final_v3.sql'
    const shortened = formatMiddleEllipsisFilename(longName, 30)
    expect(shortened.length).toBeLessThanOrEqual(30)
    expect(shortened.endsWith('.sql')).toBe(true)
    expect(shortened.includes('…')).toBe(true)
  })

  it('tauri.conf.json 核心标识、双语本地化与文件关联保持一致且不注册办公格式或通配符', () => {
    const conf = tauriConf as {
      productName: string
      identifier: string
      bundle: {
        fileAssociations: Array<{ ext: string[] }>
        macOS?: {
          bundleName?: string
          infoPlist?: string
          files?: Record<string, string>
        }
      }
    }

    expect(conf.productName).toBe('QuickNote')
    expect(conf.identifier).toBe('com.altair.quicknote')
    expect(conf.bundle.macOS?.bundleName).toBe('QuickNote')
    expect(conf.bundle.macOS?.infoPlist).toBe('Info.plist')
    expect(conf.bundle.macOS?.files?.['Resources/zh-Hans.lproj/InfoPlist.strings']).toBe(
      'macos/zh-Hans.lproj/InfoPlist.strings',
    )
    expect(conf.bundle.macOS?.files?.['Resources/en.lproj/InfoPlist.strings']).toBe(
      'macos/en.lproj/InfoPlist.strings',
    )

    const registeredExts = new Set(
      conf.bundle.fileAssociations.flatMap((a) => a.ext.map((e) => e.toLowerCase())),
    )

    // 严禁注册通配符或办公格式
    expect(registeredExts.has('*')).toBe(false)
    for (const blocked of BLOCKED_OFFICE_EXTENSIONS) {
      expect(registeredExts.has(blocked)).toBe(false)
    }

    // 所有单段常规扩展名都应在关联清单中
    for (const fmt of SAVE_FORMATS) {
      const allExts = [fmt.preferredExt, ...fmt.aliases]
        .filter((e) => e && !e.includes('.'))
        .map((e) => e.toLowerCase())
      for (const ext of allExts) {
        expect(registeredExts.has(ext), `tauri.conf.json 缺少文本关联扩展名: .${ext}`).toBe(true)
      }
    }

    // 所有已注册关联扩展名都应可被格式清单反向识别
    for (const ext of registeredExts) {
      const det = detectFormatFromFilename(`sample.${ext}`)
      expect(det.formatId, `关联扩展名 .${ext} 未在 SAVE_FORMATS 中登记`).not.toBe('custom')
    }
  })
})
