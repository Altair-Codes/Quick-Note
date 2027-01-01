import { describe, expect, it } from 'vitest'
import {
  extractMarkdownRelativeImagePaths,
  isMarkdownDocument,
  renderMarkdownToSafeHtml,
  resolveSafeRelativeImagePath,
} from '../markdown'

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

  it('安全解析并渲染文档同目录相对路径图片，同时拒绝父级穿越与外链渲染', () => {
    expect(resolveSafeRelativeImagePath('assets/paste-20270101-120000.png')).toBe(
      'assets/paste-20270101-120000.png',
    )
    expect(resolveSafeRelativeImagePath('./assets/demo%201.png')).toBe('assets/demo 1.png')
    expect(resolveSafeRelativeImagePath('../secret.png')).toBeNull()
    expect(resolveSafeRelativeImagePath('/etc/passwd')).toBeNull()
    expect(resolveSafeRelativeImagePath('https://example.com/a.png')).toBeNull()
    expect(resolveSafeRelativeImagePath('file:///Users/a/b.png')).toBeNull()
    expect(resolveSafeRelativeImagePath('assets/%2e%2e/escape.png')).toBeNull()

    const md = [
      '![截图](assets/paste-20270101-120000.png)',
      '![](assets/sub/pic.webp)',
      '![越界](../outside.png)',
      '![外链](https://example.com/tracker.png)',
      '```md',
      '![代码块内](assets/ignored.png)',
      '```',
      '`![行内代码](assets/inline-ignored.png)`',
    ].join('\n\n')

    expect(extractMarkdownRelativeImagePaths(md)).toEqual([
      'assets/paste-20270101-120000.png',
      'assets/sub/pic.webp',
    ])

    const html = renderMarkdownToSafeHtml(md, {
      resolvedLocalImages: {
        'assets/paste-20270101-120000.png': 'blob:https://asset.localhost/mock-1',
        // 即便误传非 blob 协议也绝不能注入进 <img src>
        'assets/sub/pic.webp': 'javascript:alert(1)',
      },
    })

    expect(html).toContain('<figure class="md-image-figure" data-relative-src="assets/paste-20270101-120000.png">')
    expect(html).toContain('<img class="md-local-image" src="blob:https://asset.localhost/mock-1" alt="截图"')
    expect(html).toContain('<figcaption class="md-image-caption">截图</figcaption>')
    // 未命中或非 blob 的图片退回安全占位胶囊，外链不渲染 <img> 且不发出网络请求
    expect(html).not.toMatch(/<img[^>]+src="javascript:/i)
    expect(html).not.toMatch(/<img[^>]+src="https:\/\/example\.com\/tracker\.png"/i)
    expect(html).toContain('data-src="https://example.com/tracker.png"')
  })
})
