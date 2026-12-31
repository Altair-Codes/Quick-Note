import { describe, expect, it } from 'vitest'
import { isMarkdownDocument, renderMarkdownToSafeHtml } from '../markdown'

describe('离线安全 Markdown 渲染引擎', () => {
  it('准确识别 Markdown 语言与文件扩展名', () => {
    expect(isMarkdownDocument('markdown')).toBe(true)
    expect(isMarkdownDocument('plaintext', 'README.md')).toBe(true)
    expect(isMarkdownDocument('plaintext', 'guide.MARKDOWN')).toBe(true)
    expect(isMarkdownDocument('plaintext', 'notes.mdx')).toBe(true)
    expect(isMarkdownDocument('plaintext', 'notes.txt')).toBe(false)
    expect(isMarkdownDocument('typescript', 'app.ts')).toBe(false)
  })

  it('正确渲染标题、段落、行内样式与分割线', () => {
    const md = [
      '# 一级标题',
      '### 三级标题',
      '',
      '包含 **粗体**、*斜体*、~~删除线~~ 与 `const x = *raw*`。',
      '',
      '---',
    ].join('\n')

    const html = renderMarkdownToSafeHtml(md)
    expect(html).toContain('<h1>一级标题</h1>')
    expect(html).toContain('<h3>三级标题</h3>')
    expect(html).toContain('<strong>粗体</strong>')
    expect(html).toContain('<em>斜体</em>')
    expect(html).toContain('<del>删除线</del>')
    expect(html).toContain('<code class="md-inline-code">const x = *raw*</code>')
    expect(html).toContain('<hr />')
  })

  it('正确渲染围栏代码块（带语言标签与复制按钮结构）', () => {
    const md = [
      '```ts',
      'const el = "<script>boom</script>"',
      '```',
    ].join('\n')

    const html = renderMarkdownToSafeHtml(md)
    expect(html).toContain('md-code-block')
    expect(html).toContain('<span class="md-code-lang">ts</span>')
    expect(html).toContain('class="md-code-copy"')
    expect(html).toContain('data-code=')
    expect(html).toContain('&lt;script&gt;boom&lt;/script&gt;')
    expect(html).not.toContain('<script>')
  })

  it('正确渲染引用、有序/无序/任务列表与 GFM 表格', () => {
    const md = [
      '> 保持离线、克制与高可读性',
      '',
      '- [x] 完成弹簧引擎',
      '- [ ] 编写更多示例',
      '',
      '1. 第一项',
      '2. 第二项',
      '',
      '| 主题 | 对比度 |',
      '| :--- | ---: |',
      '| 暖纸玄武 | AAA |',
    ].join('\n')

    const html = renderMarkdownToSafeHtml(md)
    expect(html).toContain('<blockquote><p>保持离线、克制与高可读性</p></blockquote>')
    expect(html).toContain('class="md-task-list"')
    expect(html).toContain('<input type="checkbox" disabled checked />')
    expect(html).toContain('<input type="checkbox" disabled />')
    expect(html).toContain('<ol><li>第一项</li><li>第二项</li></ol>')
    expect(html).toContain('<table>')
    expect(html).toContain('<th style="text-align:right">对比度</th>')
    expect(html).toContain('<td style="text-align:right">AAA</td>')
  })

  it('严格转义原始 HTML 并拦截危险链接协议（防 XSS）', () => {
    const malicious = [
      '<script>alert("xss")</script>',
      '<img src="x" onerror="alert(1)" />',
      '[恶意链接](javascript:alert(1))',
      '[绕过尝试](java\tscript:alert(2))',
      '[VB协议](vbscript:msgbox(1))',
      '[Data协议](data:text/html,<script>alert(3)</script>)',
      '[安全官网](https://example.com/docs)',
    ].join('\n\n')

    const html = renderMarkdownToSafeHtml(malicious)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img ')
    expect(html).not.toMatch(/href="javascript:/i)
    expect(html).not.toMatch(/href="vbscript:/i)
    expect(html).not.toMatch(/href="data:/i)
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
    expect(html).toContain('class="md-blocked-link"')
    expect(html).toContain('href="https://example.com/docs"')
    expect(html).toContain('rel="noopener noreferrer"')
  })
})
