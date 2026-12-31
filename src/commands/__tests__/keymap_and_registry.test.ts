import { describe, expect, it, beforeEach } from 'vitest'
import {
  buildEffectiveBindings,
  ChordKeymapMatcher,
  DEFAULT_SHORTCUTS,
  formatShortcutLabel,
  parseShortcutString,
  serializeShortcutSteps,
} from '../keymap'
import { clearCommandRegistry, executeCommand, registerCommands, searchCommands } from '../registry'
import { toPinyinInitials } from '../pinyin'

function fakeKeyEvent(init: {
  key: string
  code?: string
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}): KeyboardEvent {
  return {
    key: init.key,
    code: init.code ?? '',
    metaKey: Boolean(init.metaKey),
    ctrlKey: Boolean(init.ctrlKey),
    shiftKey: Boolean(init.shiftKey),
    altKey: Boolean(init.altKey),
  } as KeyboardEvent
}

describe('双端快捷键与和弦匹配', () => {
  it('按平台正确格式化快捷键标签', () => {
    const saveBinding = DEFAULT_SHORTCUTS.find((b) => b.commandId === 'file.save')!
    expect(formatShortcutLabel(saveBinding.steps, true)).toBe('⌘S')
    expect(formatShortcutLabel(saveBinding.steps, false)).toBe('Ctrl+S')

    const sidebarChord = DEFAULT_SHORTCUTS.find((b) => b.commandId === 'view.toggleSidebar')!
    expect(formatShortcutLabel(sidebarChord.steps, true)).toBe('⌘K ⌘B')
    expect(formatShortcutLabel(sidebarChord.steps, false)).toBe('Ctrl+K Ctrl+B')
  })

  it('macOS 菜单自有快捷键不在前端重复触发，Windows 正常触发', () => {
    const matcher = new ChordKeymapMatcher()
    const macCmdS = fakeKeyEvent({ key: 's', code: 'KeyS', metaKey: true })
    expect(matcher.match(macCmdS, true)).toBeNull()

    const winCtrlS = fakeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true })
    expect(matcher.match(winCtrlS, false)).toBe('file.save')
  })

  it('支持 Sublime 经典两步和弦 ⌘K ⌘B 与 Ctrl+K Ctrl+B', () => {
    const matcher = new ChordKeymapMatcher()
    expect(matcher.match(fakeKeyEvent({ key: 'k', code: 'KeyK', metaKey: true }), true)).toBe(
      '__CHORD_PENDING__',
    )
    expect(matcher.match(fakeKeyEvent({ key: 'b', code: 'KeyB', metaKey: true }), true)).toBe(
      'view.toggleSidebar',
    )

    expect(matcher.match(fakeKeyEvent({ key: 'k', code: 'KeyK', ctrlKey: true }), false)).toBe(
      '__CHORD_PENDING__',
    )
    expect(matcher.match(fakeKeyEvent({ key: 'b', code: 'KeyB', ctrlKey: true }), false)).toBe(
      'view.toggleSidebar',
    )
  })

  it('支持自定义快捷键覆写解析、序列化与实时匹配生效', () => {
    const steps = parseShortcutString('Mod+Shift+M')!
    expect(steps).toHaveLength(1)
    expect(serializeShortcutSteps(steps)).toBe('Mod+Shift+M')
    expect(formatShortcutLabel(steps, true)).toBe('⇧⌘M')
    expect(formatShortcutLabel(steps, false)).toBe('Ctrl+Shift+M')

    const customBindings = buildEffectiveBindings({ 'file.save': 'Mod+Alt+K' })
    const matcher = new ChordKeymapMatcher()
    const hit = matcher.match(
      fakeKeyEvent({ key: 'k', code: 'KeyK', metaKey: true, altKey: true }),
      true,
      customBindings,
    )
    expect(hit).toBe('file.save')
  })

  it('支持 Sublime ⌘K 标记与历史粘贴和弦键', () => {
    const matcher = new ChordKeymapMatcher()
    expect(matcher.match(fakeKeyEvent({ key: 'k', code: 'KeyK', metaKey: true }), true)).toBe(
      '__CHORD_PENDING__',
    )
    expect(matcher.match(fakeKeyEvent({ key: 'v', code: 'KeyV', metaKey: true }), true)).toBe(
      'edit.pasteHistory',
    )

    expect(matcher.match(fakeKeyEvent({ key: 'k', code: 'KeyK', metaKey: true }), true)).toBe(
      '__CHORD_PENDING__',
    )
    expect(matcher.match(fakeKeyEvent({ key: ' ', code: 'Space', metaKey: true }), true)).toBe(
      'mark.set',
    )
  })

  it('支持切换白日/夜晚主题与 Markdown 预览默认键位及自定义覆写', () => {
    const themeBinding = DEFAULT_SHORTCUTS.find((b) => b.commandId === 'view.toggleTheme')!
    const previewBinding = DEFAULT_SHORTCUTS.find(
      (b) => b.commandId === 'view.toggleMarkdownPreview',
    )!
    expect(themeBinding).toBeDefined()
    expect(previewBinding).toBeDefined()

    expect(formatShortcutLabel(themeBinding.steps, true)).toBe('⌥⌘T')
    expect(formatShortcutLabel(themeBinding.steps, false)).toBe('Ctrl+Alt+T')
    expect(formatShortcutLabel(previewBinding.steps, true)).toBe('⇧⌘V')
    expect(formatShortcutLabel(previewBinding.steps, false)).toBe('Ctrl+Shift+V')

    const matcher = new ChordKeymapMatcher()
    // macOS 原生菜单接管不重复触发，Windows 端直接触发
    expect(
      matcher.match(fakeKeyEvent({ key: 't', code: 'KeyT', metaKey: true, altKey: true }), true),
    ).toBeNull()
    expect(
      matcher.match(fakeKeyEvent({ key: 't', code: 'KeyT', ctrlKey: true, altKey: true }), false),
    ).toBe('view.toggleTheme')
    expect(
      matcher.match(fakeKeyEvent({ key: 'v', code: 'KeyV', ctrlKey: true, shiftKey: true }), false),
    ).toBe('view.toggleMarkdownPreview')

    // 自定义覆写后在 macOS 上立即由前端接管生效
    const overridden = buildEffectiveBindings({
      'view.toggleTheme': 'Mod+Alt+D',
      'view.toggleMarkdownPreview': 'Mod+Alt+V',
    })
    expect(
      matcher.match(
        fakeKeyEvent({ key: 'd', code: 'KeyD', metaKey: true, altKey: true }),
        true,
        overridden,
      ),
    ).toBe('view.toggleTheme')
    expect(
      matcher.match(
        fakeKeyEvent({ key: 'v', code: 'KeyV', metaKey: true, altKey: true }),
        true,
        overridden,
      ),
    ).toBe('view.toggleMarkdownPreview')
  })
})

describe('统一命令面板与拼音检索', () => {
  beforeEach(() => {
    clearCommandRegistry()
    registerCommands([
      {
        id: 'view.toggleWordWrap',
        titleZh: '切换自动换行',
        titleEn: 'Toggle Word Wrap',
        category: '视图',
        keywords: ['wrap', '换行'],
        run: () => {},
      },
      {
        id: 'view.toggleSplit',
        titleZh: '切换左右分栏对照',
        titleEn: 'Toggle Split View',
        category: '视图',
        keywords: ['split'],
        run: () => {},
      },
    ])
  })

  it('中文、英文与拼音首字母均能精准命中并优先排序最近命令', async () => {
    expect(toPinyinInitials('切换自动换行')).toContain('zdh')
    expect(searchCommands('换行', true)[0]?.command.id).toBe('view.toggleWordWrap')
    expect(searchCommands('wrap', true)[0]?.command.id).toBe('view.toggleWordWrap')
    expect(searchCommands('qhzdhh', true)[0]?.command.id).toBe('view.toggleWordWrap')

    await executeCommand('view.toggleSplit')
    expect(searchCommands('', true)[0]?.command.id).toBe('view.toggleSplit')
  })
})
