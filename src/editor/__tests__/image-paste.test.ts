import { describe, expect, it, vi } from 'vitest'
import {
  extractClipboardImageCandidate,
  formatMarkdownImageSyntax,
  handleMarkdownImagePasteFlow,
  interceptEditorContainerImagePaste,
  MAX_CLIENT_PASTE_IMAGE_BYTES,
  shouldInterceptMarkdownImagePaste,
  type ClipboardDataLike,
  type PasteInterceptEventLike,
} from '../image-paste'

function makeImageFile(name: string, type: string, bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])): File {
  return new File([bytes], name, { type })
}

function makeClipboardWithItem(file: File, plainText = ''): ClipboardDataLike {
  return {
    items: [
      {
        kind: 'file',
        type: file.type,
        getAsFile: () => file,
      },
    ],
    files: [file],
    getData: (fmt: string) => (fmt === 'text/plain' ? plainText : ''),
  }
}

describe('Markdown 剪贴板图片解析与粘贴落盘流程', () => {
  it('正确识别 PNG / JPEG / WebP / GIF 剪贴板图片且仅在 Markdown 文档拦截', () => {
    const png = makeImageFile('image.png', 'image/png')
    const cb = makeClipboardWithItem(png)

    const mdHit = shouldInterceptMarkdownImagePaste('markdown', '未命名', cb)
    expect(mdHit).not.toBeNull()
    expect(mdHit?.mimeType).toBe('image/png')
    expect(mdHit?.suggestedAlt).toBe('')

    const extHit = shouldInterceptMarkdownImagePaste('plaintext', 'notes.md', cb)
    expect(extHit).not.toBeNull()

    // 非 Markdown 文档绝不拦截
    expect(shouldInterceptMarkdownImagePaste('plaintext', 'notes.txt', cb)).toBeNull()
    expect(shouldInterceptMarkdownImagePaste('typescript', 'app.ts', cb)).toBeNull()

    // 自定义文件名的图片保留清爽 alt 文本
    const namedJpg = makeImageFile('架构示意图.jpg', 'image/jpeg')
    const namedHit = extractClipboardImageCandidate(makeClipboardWithItem(namedJpg))
    expect(namedHit?.suggestedAlt).toBe('架构示意图')
  })

  it('不干扰普通纯文本或不支持格式的剪贴板粘贴', () => {
    const textOnly: ClipboardDataLike = {
      items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
      files: [],
      getData: () => 'const x = 1',
    }
    expect(extractClipboardImageCandidate(textOnly)).toBeNull()

    // 富文本复制同时带有正文和缩略图时，保持普通文本粘贴
    const imgWithBody = makeClipboardWithItem(
      makeImageFile('preview.png', 'image/png'),
      '这是一段被复制的正文文本',
    )
    expect(extractClipboardImageCandidate(imgWithBody)).toBeNull()

    // 非允许格式（如 SVG）不作为位图粘贴
    const svg = makeImageFile('icon.svg', 'image/svg+xml')
    expect(extractClipboardImageCandidate(makeClipboardWithItem(svg))).toBeNull()
  })

  it('已绑定 Markdown 文档直接调用落盘并插入标准相对路径语法', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const file = makeImageFile('image.png', 'image/png', pngBytes)
    const candidate = extractClipboardImageCandidate(makeClipboardWithItem(file))!

    const savePastedImage = vi.fn().mockResolvedValue({
      absolutePath: '/tmp/notes/assets/paste-20270101-120000.png',
      relativePath: 'assets/paste-20270101-120000.png',
      filename: 'paste-20270101-120000.png',
      mimeType: 'image/png',
      byteLen: pngBytes.length,
    })
    const requestDocumentSave = vi.fn()
    const insertMarkdownAtCursor = vi.fn().mockReturnValue(true)
    const showToast = vi.fn()

    const result = await handleMarkdownImagePasteFlow({
      docId: 'doc-1',
      candidate,
      deps: {
        savePastedImage,
        requestDocumentSave,
        getDocumentBoundPath: () => '/tmp/notes/demo.md',
        insertMarkdownAtCursor,
        showToast,
      },
    })

    expect(result.status).toBe('inserted')
    expect(result.markdown).toBe('![](assets/paste-20270101-120000.png)')
    expect(requestDocumentSave).not.toHaveBeenCalled()
    expect(savePastedImage).toHaveBeenCalledWith(
      '/tmp/notes/demo.md',
      pngBytes,
      undefined,
    )
    expect(insertMarkdownAtCursor).toHaveBeenCalledWith('![](assets/paste-20270101-120000.png)')
    expect(showToast).toHaveBeenCalledWith('已保存图片至 assets/paste-20270101-120000.png')
  })

  it('无标题文档先暂存图片并引导保存，保存完成后自动落盘并插入相对路径', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const file = makeImageFile('设计草图.png', 'image/png', pngBytes)
    const candidate = extractClipboardImageCandidate(makeClipboardWithItem(file))!

    let boundPath: string | null = null
    const requestDocumentSave = vi.fn().mockImplementation(async () => {
      boundPath = '/tmp/docs/new-note.md'
      return 'saved' as const
    })
    const savePastedImage = vi.fn().mockResolvedValue({
      absolutePath: '/tmp/docs/assets/paste-20270101-120500.png',
      relativePath: 'assets/paste-20270101-120500.png',
      filename: 'paste-20270101-120500.png',
      mimeType: 'image/png',
      byteLen: pngBytes.length,
    })
    const insertMarkdownAtCursor = vi.fn().mockReturnValue(true)
    const showToast = vi.fn()

    const result = await handleMarkdownImagePasteFlow({
      docId: 'doc-untitled',
      candidate,
      deps: {
        savePastedImage,
        requestDocumentSave,
        getDocumentBoundPath: () => boundPath,
        insertMarkdownAtCursor,
        showToast,
      },
    })

    expect(result.status).toBe('inserted')
    expect(requestDocumentSave).toHaveBeenCalledWith('doc-untitled')
    expect(showToast).toHaveBeenNthCalledWith(1, '请先保存文档以确定 assets/ 图片目录位置')
    expect(savePastedImage).toHaveBeenCalledWith('/tmp/docs/new-note.md', pngBytes, undefined)
    expect(insertMarkdownAtCursor).toHaveBeenCalledWith('![设计草图](assets/paste-20270101-120500.png)')
  })

  it('无标题文档用户取消保存时释放暂存、不落盘且给出温和提示', async () => {
    const file = makeImageFile('image.png', 'image/png')
    const candidate = extractClipboardImageCandidate(makeClipboardWithItem(file))!

    const savePastedImage = vi.fn()
    const insertMarkdownAtCursor = vi.fn()
    const showToast = vi.fn()

    const result = await handleMarkdownImagePasteFlow({
      docId: 'doc-cancel',
      candidate,
      deps: {
        savePastedImage,
        requestDocumentSave: vi.fn().mockResolvedValue('cancelled'),
        getDocumentBoundPath: () => null,
        insertMarkdownAtCursor,
        showToast,
      },
    })

    expect(result.status).toBe('cancelled')
    expect(savePastedImage).not.toHaveBeenCalled()
    expect(insertMarkdownAtCursor).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith('已取消保存，剪贴板图片未落盘')
  })

  it('超过 20MB 体积上限时前端快速拦截并提示错误', async () => {
    const fakeHugeBlob = {
      size: MAX_CLIENT_PASTE_IMAGE_BYTES + 1,
      type: 'image/png',
    } as unknown as Blob
    const showToast = vi.fn()
    const savePastedImage = vi.fn()

    const res = await handleMarkdownImagePasteFlow({
      docId: 'doc-big',
      candidate: { blob: fakeHugeBlob, mimeType: 'image/png', suggestedAlt: '' },
      deps: {
        savePastedImage,
        requestDocumentSave: vi.fn(),
        getDocumentBoundPath: () => '/tmp/a.md',
        insertMarkdownAtCursor: vi.fn(),
        showToast,
      },
    })

    expect(res.status).toBe('failed')
    expect(savePastedImage).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith('图片体积超过安全上限（最大 20 MB），已取消粘贴', true)
    expect(formatMarkdownImageSyntax('assets/my shot.png', '预览')).toBe(
      '![预览](assets/my%20shot.png)',
    )
  })

  it('外层父容器捕获阶段优先拦截图片并彻底阻止向 Monaco 传播，普通文本完全放行', () => {
    const pngFile = makeImageFile('screenshot.png', 'image/png')
    const mockHost = { contains: () => true }

    // 1. 命中图片（含 macOS Finder 复制图片时附带的同名 text/plain = screenshot.png）时阻断传播
    const imgEv: PasteInterceptEventLike = {
      clipboardData: makeClipboardWithItem(pngFile, 'screenshot.png'),
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    }
    const intercepted = interceptEditorContainerImagePaste({
      ev: imgEv,
      editorHostEl: mockHost,
      languageId: 'markdown',
      title: 'demo.md',
    })
    expect(intercepted).not.toBeNull()
    expect(imgEv.preventDefault).toHaveBeenCalledTimes(1)
    expect(imgEv.stopPropagation).toHaveBeenCalledTimes(1)
    expect(imgEv.stopImmediatePropagation).toHaveBeenCalledTimes(1)

    // 2. 纯文本粘贴绝不阻止传播，直通 Monaco CopyPasteController
    const textEv: PasteInterceptEventLike = {
      clipboardData: {
        items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
        files: [],
        getData: () => 'hello markdown',
      },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    }
    expect(
      interceptEditorContainerImagePaste({
        ev: textEv,
        editorHostEl: mockHost,
        languageId: 'markdown',
        title: 'demo.md',
      }),
    ).toBeNull()
    expect(textEv.preventDefault).not.toHaveBeenCalled()
    expect(textEv.stopPropagation).not.toHaveBeenCalled()
    expect(textEv.stopImmediatePropagation).not.toHaveBeenCalled()

    // 3. Diff 视图或只读大文件禁用时不拦截
    const disabledEv: PasteInterceptEventLike = {
      clipboardData: makeClipboardWithItem(pngFile),
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    }
    expect(
      interceptEditorContainerImagePaste({
        ev: disabledEv,
        editorHostEl: mockHost,
        languageId: 'markdown',
        title: 'demo.md',
        disabled: true,
      }),
    ).toBeNull()
    expect(disabledEv.stopPropagation).not.toHaveBeenCalled()
  })
})
