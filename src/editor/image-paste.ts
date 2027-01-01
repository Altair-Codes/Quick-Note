import { isMarkdownDocument } from './markdown'
import type { SavedImageAsset } from '../types/models'

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
])

const SUPPORTED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i

export const MAX_CLIENT_PASTE_IMAGE_BYTES = 20 * 1024 * 1024

export interface ClipboardImageCandidate {
  blob: Blob
  mimeType: string
  suggestedAlt: string
  filenamePrefix?: string
}

export interface MarkdownImagePasteDeps {
  savePastedImage: (
    documentPath: string,
    bytes: Uint8Array,
    filenamePrefix?: string | null,
  ) => Promise<SavedImageAsset>
  requestDocumentSave: (docId: string) => Promise<'saved' | 'cancelled' | 'failed'>
  getDocumentBoundPath: (docId: string) => string | null
  insertMarkdownAtCursor: (markdown: string) => boolean
  showToast: (text: string, isError?: boolean) => void
  parseErrorMessage?: (err: unknown) => string
}

export interface MarkdownImagePasteResult {
  status: 'inserted' | 'cancelled' | 'failed'
  markdown?: string
  asset?: SavedImageAsset
  errorMessage?: string
}

export interface ClipboardDataLike {
  items?: ArrayLike<{
    kind: string
    type: string
    getAsFile: () => File | null
  }> | null
  files?: ArrayLike<File> | null
  getData?: (format: string) => string
}

function isSupportedImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = (file.type || '').trim().toLowerCase()
  if (SUPPORTED_IMAGE_MIME_TYPES.has(mime)) {
    return true
  }
  if (!mime && file.name && SUPPORTED_IMAGE_EXT_RE.test(file.name.trim())) {
    return true
  }
  return false
}

function deriveAltFromFilename(name?: string): string {
  if (!name) return ''
  const trimmed = name.trim()
  if (!trimmed) return ''
  // 屏蔽系统剪贴板通用占位名（如 image.png），让生成的语法更清爽
  if (/^(image|clipboard|pasted-image|screenshot)\.(png|jpe?g|webp|gif)$/i.test(trimmed)) {
    return ''
  }
  const stem = trimmed.replace(SUPPORTED_IMAGE_EXT_RE, '').trim()
  // 避免换行或未转义中括号破坏 Markdown 图片语法
  return stem.replace(/[\r\n[\]]+/g, ' ').trim()
}

/**
 * 从浏览器/WebView 的 `ClipboardEvent.clipboardData` 提取受支持图片（PNG / JPEG / WebP / GIF）。
 * 同时兼容 macOS 截图直接粘贴（`items` 中的 `image/png` Blob）与从 Finder 复制图片文件（`files`）。
 * 若剪贴板仅含纯文本/代码则返回 `null`，完全不干扰普通文本粘贴。
 */
export function extractClipboardImageCandidate(
  clipboardData: ClipboardDataLike | null | undefined,
): ClipboardImageCandidate | null {
  if (!clipboardData) return null

  // 兼容：若用户从 IDE/网页复制的是富文本代码（同时含 text/plain 与预览截图），仅当无纯文本或纯文本仅是图片文件名/路径时按图片处理
  const plainText =
    typeof clipboardData.getData === 'function' ? clipboardData.getData('text/plain').trim() : ''

  const isFilenameOrPathPlainText = (text: string, fileName: string): boolean => {
    if (!text) return true
    if (text === fileName) return true
    if (SUPPORTED_IMAGE_EXT_RE.test(text)) return true
    // macOS Finder 复制图片时偶发返回不含后缀的文件名 stem
    const stem = fileName.replace(SUPPORTED_IMAGE_EXT_RE, '').trim()
    if (stem && text === stem) return true
    return false
  }

  const tryAcceptFile = (file: File, fallbackMime: string): ClipboardImageCandidate | null => {
    if (!isSupportedImageFile(file)) return null
    // 若同时存在明显非文件名的纯文本正文，保持普通文本粘贴体验不强抢
    if (plainText && !isFilenameOrPathPlainText(plainText, file.name)) {
      return null
    }
    return {
      blob: file,
      mimeType: file.type || fallbackMime || 'image/png',
      suggestedAlt: deriveAltFromFilename(file.name),
    }
  }

  const items = clipboardData.items
  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (!item || item.kind !== 'file') continue
      const mime = (item.type || '').trim().toLowerCase()
      if (mime && !SUPPORTED_IMAGE_MIME_TYPES.has(mime)) continue
      const file = item.getAsFile()
      if (file) {
        const accepted = tryAcceptFile(file, mime)
        if (accepted) return accepted
      }
    }
  }

  const files = clipboardData.files
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      if (file) {
        const accepted = tryAcceptFile(file, file.type)
        if (accepted) return accepted
      }
    }
  }

  return null
}

/**
 * 判断当前文档与粘贴事件是否应触发 Markdown 图片粘贴拦截。
 */
export function shouldInterceptMarkdownImagePaste(
  languageId: string,
  title: string,
  clipboardData: ClipboardDataLike | null | undefined,
): ClipboardImageCandidate | null {
  if (!isMarkdownDocument(languageId, title)) {
    return null
  }
  return extractClipboardImageCandidate(clipboardData)
}

export interface PasteInterceptEventLike {
  target?: EventTarget | null
  clipboardData?: ClipboardDataLike | null
  preventDefault: () => void
  stopPropagation: () => void
  stopImmediatePropagation: () => void
}

/**
 * 捕获阶段图片粘贴拦截辅助函数（供外层容器绑定，严格优先于 Monaco `CopyPasteController`）：
 * - 验证事件目标位于当前编辑区容器内，且不是查找/替换等 Monaco 内部小部件输入框；
 * - 仅当当前文档为 Markdown 且剪贴板命中受支持图片时拦截并阻断传播，普通文本粘贴完全放行。
 */
export function interceptEditorContainerImagePaste(params: {
  ev: PasteInterceptEventLike
  editorHostEl: { contains: (node: Node | null) => boolean } | null
  languageId: string
  title: string
  disabled?: boolean
}): ClipboardImageCandidate | null {
  const { ev, editorHostEl, languageId, title, disabled } = params
  if (disabled || !editorHostEl) return null

  const target = ev.target
  if (typeof Node !== 'undefined' && target instanceof Node) {
    if (!editorHostEl.contains(target)) {
      return null
    }
    // 放行 Monaco 查找/替换面板等内置浮层输入框里的粘贴，不误拦截
    if (
      typeof Element !== 'undefined' &&
      target instanceof Element &&
      target.closest('.find-widget, .rename-box, .monaco-inputbox')
    ) {
      return null
    }
  }

  const candidate = shouldInterceptMarkdownImagePaste(languageId, title, ev.clipboardData)
  if (!candidate) return null

  ev.preventDefault()
  ev.stopPropagation()
  ev.stopImmediatePropagation()
  return candidate
}

/**
 * 根据落盘后的相对路径生成标准 Markdown 图片语法（必要时对含空格/括号路径做编码）。
 */
export function formatMarkdownImageSyntax(relativePath: string, alt = ''): string {
  const safeAlt = alt.replace(/[\r\n[\]]+/g, ' ').trim()
  const encodedPath = relativePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
  return `![${safeAlt}](${encodedPath})`
}

async function readBlobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buf = await blob.arrayBuffer()
    return new Uint8Array(buf)
  }
  // 兼容部分环境下无 Blob.prototype.arrayBuffer
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result))
      } else {
        reject(new Error('无法读取剪贴板图片内容'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('无法读取剪贴板图片内容'))
    reader.readAsArrayBuffer(blob)
  })
}

/**
 * 完整执行 Markdown 图片粘贴落盘流程（支持已绑定文档直接落盘 + 无标题文档暂存并拉起 SaveSheet 后自动落盘）：
 * 1. 先在前端立即把剪贴板 Blob 读成字节暂存（避免弹窗等待期间 ClipboardEvent 失效）；
 * 2. 若文档尚无 `boundPath`，温和提示用户并拉起保存流程；用户取消则释放暂存并提示；
 * 3. 文档具备磁盘路径后调用 Rust 排他落盘至同级 `assets/`，成功后在光标处插入相对路径语法并轻提示。
 */
export async function handleMarkdownImagePasteFlow(params: {
  docId: string
  candidate: ClipboardImageCandidate
  deps: MarkdownImagePasteDeps
}): Promise<MarkdownImagePasteResult> {
  const { docId, candidate, deps } = params

  if (candidate.blob.size > MAX_CLIENT_PASTE_IMAGE_BYTES) {
    const msg = '图片体积超过安全上限（最大 20 MB），已取消粘贴'
    deps.showToast(msg, true)
    return { status: 'failed', errorMessage: msg }
  }

  // 必须在事件循环同步之后尽早读取字节并暂存，防止后续等待 SaveSheet 时原剪贴板句柄失效
  let stagedBytes: Uint8Array | null = null
  try {
    stagedBytes = await readBlobToBytes(candidate.blob)
  } catch (err) {
    const msg = deps.parseErrorMessage ? deps.parseErrorMessage(err) : '读取剪贴板图片失败'
    deps.showToast(msg, true)
    return { status: 'failed', errorMessage: msg }
  }

  if (stagedBytes.byteLength === 0) {
    const msg = '剪贴板图片为空，已取消粘贴'
    deps.showToast(msg, true)
    return { status: 'failed', errorMessage: msg }
  }

  try {
    let boundPath = deps.getDocumentBoundPath(docId)
    if (!boundPath) {
      deps.showToast('请先保存文档以确定 assets/ 图片目录位置')
      const saveOutcome = await deps.requestDocumentSave(docId)
      if (saveOutcome !== 'saved') {
        if (saveOutcome === 'cancelled') {
          deps.showToast('已取消保存，剪贴板图片未落盘')
          return { status: 'cancelled' }
        }
        return { status: 'failed', errorMessage: '保存文档失败，剪贴板图片未落盘' }
      }
      boundPath = deps.getDocumentBoundPath(docId)
      if (!boundPath) {
        deps.showToast('文档尚未绑定路径，剪贴板图片未落盘', true)
        return { status: 'failed', errorMessage: '文档尚未绑定路径' }
      }
    }

    const asset = await deps.savePastedImage(boundPath, stagedBytes, candidate.filenamePrefix)
    const markdown = formatMarkdownImageSyntax(asset.relativePath, candidate.suggestedAlt)
    deps.insertMarkdownAtCursor(markdown)
    deps.showToast(`已保存图片至 ${asset.relativePath}`)
    return {
      status: 'inserted',
      markdown,
      asset,
    }
  } catch (err) {
    const msg = deps.parseErrorMessage
      ? deps.parseErrorMessage(err)
      : err instanceof Error
        ? err.message
        : '图片落盘失败'
    deps.showToast(`图片粘贴失败：${msg}`, true)
    return { status: 'failed', errorMessage: msg }
  } finally {
    // 明确释放暂存引用
    stagedBytes = null
  }
}
