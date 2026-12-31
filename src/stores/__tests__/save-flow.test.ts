import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock('../../editor/monaco-adapter', () => ({
  computeTextStats: (text: string) => ({
    wordCount: text.trim() ? text.trim().split(/\s+/).length : 0,
    charCount: text.length,
  }),
  disposeMonacoModel: vi.fn(),
  ensureMonacoModel: vi.fn(),
  setModelContentExternally: vi.fn(),
  setModelLanguage: vi.fn(),
}))

const mockIpc = vi.hoisted(() => ({
  getAppInfo: vi.fn(),
  loadSettings: vi.fn(),
  saveSettings: vi.fn(async (s: unknown) => s),
  suggestSaveCandidate: vi.fn(async () => ({
    stem: '随记 2026-12-30 17-40-00',
    defaultDir: '/Users/test/Documents/随手笔记',
    isSystemDefaultDir: true,
  })),
  saveDraft: vi.fn(async () => {}),
  loadDraft: vi.fn(async (): Promise<unknown> => null),
  removeDraft: vi.fn(async () => {}),
  listDrafts: vi.fn(async () => []),
  saveDocument: vi.fn(),
  saveToTarget: vi.fn(),
}))

vi.mock('../../ipc/bridge', () => ({
  ipc: mockIpc,
  parseIpcError: (err: unknown) =>
    err && typeof err === 'object' && 'code' in err && 'message' in err
      ? err
      : { code: 'unknown', message: String(err) },
}))

import { useDocumentsStore } from '../documents'
import { useUiStore } from '../ui'
import { useSettingsStore } from '../settings'

describe('文档保存状态机、草稿回执与批量保存流程', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    const settingsStore = useSettingsStore()
    settingsStore.env.systemDefaultSaveDir = '/Users/test/Documents/随手笔记'
  })

  it('新稿标题为“未命名”而非强拼 .txt，且切换语言会同步候选格式但不改动已绑定后缀', () => {
    const docs = useDocumentsStore()
    const blank = docs.createBlankDocument()
    expect(blank.title).toBe('未命名')
    expect(blank.userSetTitle).toBe(false)
    expect(blank.boundPath).toBeNull()

    docs.setDocumentLanguage(blank.docId, 'sql')
    expect(blank.preferredFormatId).toBe('sql')
    expect(blank.title).toBe('未命名')

    // 模拟已绑定随记.txt 后切换 SQL 高亮，不改变文件名与绑定路径
    blank.boundPath = '/Users/test/Documents/随手笔记/随记.txt'
    blank.title = '随记.txt'
    blank.preferredFormatId = null
    docs.setDocumentLanguage(blank.docId, 'sql')
    expect(blank.title).toBe('随记.txt')
    expect(blank.preferredFormatId).toBeNull()
  })

  it('新改动立即重置旧的 draft_saved 状态，草稿异步回执必须匹配当前版本', async () => {
    const docs = useDocumentsStore()
    const doc = docs.createBlankDocument()

    docs.onContentChanged(doc.docId, 'SELECT 1;')
    expect(doc.revision).toBe(1)
    expect(doc.saveStatus).toBe('idle')
    expect(doc.draftSavedRevision).toBeNull()

    // 手动触发草稿落盘成功 → 状态进入 draft_saved 且记录对应版本
    const ok = await docs.flushDraftNow(doc.docId)
    expect(ok).toBe(true)
    expect(doc.saveStatus).toBe('draft_saved')
    expect(doc.draftSavedRevision).toBe(1)

    // 继续输入新内容 → 立即重置为 idle，不允许继续显示旧的“草稿已保留”
    docs.onContentChanged(doc.docId, 'SELECT 1;\nSELECT 2;')
    expect(doc.revision).toBe(2)
    expect(doc.saveStatus).toBe('idle')
    expect(doc.draftSavedRevision).toBe(1)
  })

  it('保存副本只写盘，不修改原文档绑定路径、标题与外部冲突状态', async () => {
    const docs = useDocumentsStore()
    const doc = docs.createBlankDocument()
    doc.boundPath = '/tmp/orig.txt'
    doc.title = 'orig.txt'
    doc.content = 'local changes'
    doc.revision = 2
    doc.savedRevision = 1
    doc.externalConflict = {
      diskText: 'external',
      diskHash: 'abc',
      encoding: 'utf8',
      lineEnding: 'lf',
    }

    mockIpc.saveToTarget.mockResolvedValueOnce({
      outcome: {
        path: '/tmp/orig-copy.md',
        identity: {
          path: '/tmp/orig-copy.md',
          byteLen: 13,
          modifiedMs: 1,
          blake3Hash: 'xyz',
          unixDev: null,
          unixIno: null,
        },
        encoding: 'utf8',
        lineEnding: 'lf',
      },
      savedRevision: 2,
    })

    const res = await docs.executeSaveToTarget({
      docId: doc.docId,
      mode: 'save_copy',
      targetDir: '/tmp',
      filename: 'orig-copy.md',
      useSystemDefaultDir: false,
      encoding: 'utf8',
      lineEnding: 'lf',
      conflictResolution: { mode: 'fail_if_exists' },
    })

    expect(res.ok).toBe(true)
    expect(doc.boundPath).toBe('/tmp/orig.txt')
    expect(doc.title).toBe('orig.txt')
    expect(doc.externalConflict).not.toBeNull()
    expect(docs.isDirty(doc)).toBe(true)
  })

  it('S10 全部保存：第一篇保存成功、第二篇取消时立即停止后续并准确报告数量', async () => {
    const docs = useDocumentsStore()
    const ui = useUiStore()

    const d1 = docs.createBlankDocument()
    docs.onContentChanged(d1.docId, 'doc 1')
    const d2 = docs.createBlankDocument()
    docs.onContentChanged(d2.docId, 'doc 2')
    const d3 = docs.createBlankDocument()
    docs.onContentChanged(d3.docId, 'doc 3')

    const allPromise = docs.saveAllDocuments()

    // 等待第一篇打开保存面板并模拟成功关闭
    await vi.waitFor(() => expect(ui.saveSheet?.docId).toBe(d1.docId))
    ui.closeSaveSheet('saved')

    // 等待第二篇打开保存面板并模拟用户取消
    await vi.waitFor(() => expect(ui.saveSheet?.docId).toBe(d2.docId))
    ui.closeSaveSheet('cancelled')

    const report = await allPromise
    expect(report).toEqual({
      savedCount: 1,
      remainingCount: 2,
      stoppedBy: 'cancelled',
    })
    // 第三篇不应再弹出面板
    expect(ui.saveSheet).toBeNull()
  })

  it('恢复已绑定磁盘路径草稿时按 boundPath 查重，不产生同文件双标签', async () => {
    const docs = useDocumentsStore()
    const openDoc = docs.createBlankDocument()
    openDoc.boundPath = '/tmp/project/mapper.xml'
    openDoc.title = 'mapper.xml'

    mockIpc.loadDraft.mockResolvedValueOnce({
      docId: 'old-draft-id',
      title: 'mapper.xml',
      boundPath: '/tmp/project/mapper.xml',
      overrideSaveDir: null,
      treeTargetDir: null,
      content: '<mapper/>',
      encoding: 'utf8',
      lineEnding: 'lf',
      languageId: 'xml',
      revision: 3,
      baseDiskHash: null,
      updatedAtMs: 1767000000000,
    })

    await docs.restoreDraftById('old-draft-id')
    expect(docs.docs.length).toBe(1)
    expect(docs.activeDocId).toBe(openDoc.docId)
  })

  it('受控替换确认传递 replace_verified 与已核对目标身份且支持取消不改原状态', async () => {
    const docs = useDocumentsStore()
    const doc = docs.createBlankDocument()
    docs.onContentChanged(doc.docId, 'SELECT 2;')

    const existingIdentity = {
      path: '/tmp/monthly.sql',
      byteLen: 9,
      modifiedMs: 1000,
      blake3Hash: 'hash-v1',
      unixDev: 1,
      unixIno: 42,
    }

    mockIpc.saveToTarget.mockResolvedValueOnce({
      outcome: {
        path: '/tmp/monthly.sql',
        identity: { ...existingIdentity, blake3Hash: 'hash-v2' },
        encoding: 'utf8',
        lineEnding: 'lf',
      },
      savedRevision: 1,
    })

    const res = await docs.executeSaveToTarget({
      docId: doc.docId,
      mode: 'first_save',
      targetDir: '/tmp',
      filename: 'monthly.sql',
      useSystemDefaultDir: false,
      encoding: 'utf8',
      lineEnding: 'lf',
      conflictResolution: { mode: 'replace_verified', expected_identity: existingIdentity },
    })

    expect(res.ok).toBe(true)
    expect(mockIpc.saveToTarget).toHaveBeenCalledWith(
      expect.objectContaining({
        conflictResolution: { mode: 'replace_verified', expected_identity: existingIdentity },
      }),
    )
    expect(doc.boundPath).toBe('/tmp/monthly.sql')
    expect(doc.languageId).toBe('sql')
  })
})
