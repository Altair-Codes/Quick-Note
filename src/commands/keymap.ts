export interface KeyChordStep {
  mod?: boolean // macOS: Meta (⌘), Windows/Linux: Ctrl
  ctrl?: boolean // 显式 Ctrl（例如 macOS ⌃G / ⌃Q / ⌃-）
  shift?: boolean
  alt?: boolean
  key: string // 小写按键名，如 's', 'p', 'k', 'b', 'f2', 'f12', 'escape', ' ', '\\', '=', '-', '0'
}

export interface ShortcutBinding {
  commandId: string
  steps: KeyChordStep[]
  /** 为 true 时在 macOS 上由原生菜单栏接管，前端 keydown 不重复触发，彻底杜绝双触发 */
  macMenuOwned?: boolean
  platform?: 'all' | 'macos' | 'windows'
}

export function formatShortcutLabel(steps: KeyChordStep[], isMac: boolean): string {
  return steps
    .map((step) => {
      if (isMac) {
        let s = ''
        if (step.ctrl) s += '⌃'
        if (step.alt) s += '⌥'
        if (step.shift) s += '⇧'
        if (step.mod) s += '⌘'
        s += formatKeyToken(step.key, true)
        return s
      } else {
        const parts: string[] = []
        if (step.mod || step.ctrl) parts.push('Ctrl')
        if (step.alt) parts.push('Alt')
        if (step.shift) parts.push('Shift')
        parts.push(formatKeyToken(step.key, false))
        return parts.join('+')
      }
    })
    .join(' ')
}

export function serializeShortcutSteps(steps: KeyChordStep[]): string {
  return steps
    .map((step) => {
      const parts: string[] = []
      if (step.mod) parts.push('Mod')
      if (step.ctrl) parts.push('Ctrl')
      if (step.alt) parts.push('Alt')
      if (step.shift) parts.push('Shift')
      parts.push(step.key === ' ' ? 'Space' : step.key.toUpperCase())
      return parts.join('+')
    })
    .join(' ')
}

export function parseShortcutString(raw: string): KeyChordStep[] | null {
  const chunks = raw.trim().split(/\s+/).filter(Boolean)
  if (chunks.length === 0 || chunks.length > 2) return null

  const steps: KeyChordStep[] = []
  for (const chunk of chunks) {
    const tokens = chunk.split('+').filter(Boolean)
    if (tokens.length === 0) return null
    const step: KeyChordStep = { key: '' }
    for (const tok of tokens) {
      const lower = tok.toLowerCase()
      if (lower === 'mod' || lower === 'cmd' || lower === 'meta' || lower === 'super') {
        step.mod = true
      } else if (lower === 'ctrl' || lower === 'control') {
        step.ctrl = true
      } else if (lower === 'shift') {
        step.shift = true
      } else if (lower === 'alt' || lower === 'opt' || lower === 'option') {
        step.alt = true
      } else if (lower === 'space') {
        step.key = ' '
      } else {
        step.key = lower
      }
    }
    if (!step.key) return null
    steps.push(step)
  }
  return steps
}

export function buildEffectiveBindings(
  overrides: Record<string, string> | undefined,
): ShortcutBinding[] {
  if (!overrides || Object.keys(overrides).length === 0) {
    return DEFAULT_SHORTCUTS
  }
  const map = new Map<string, ShortcutBinding>()
  for (const b of DEFAULT_SHORTCUTS) {
    map.set(b.commandId, b)
  }
  for (const [commandId, spec] of Object.entries(overrides)) {
    const parsed = parseShortcutString(spec)
    if (parsed) {
      // 用户自定义覆写时由前端统一接管，确保立即生效
      map.set(commandId, {
        commandId,
        steps: parsed,
        macMenuOwned: false,
      })
    }
  }
  return Array.from(map.values())
}

export function captureKeyStepFromEvent(ev: KeyboardEvent, isMac: boolean): KeyChordStep | null {
  if (['Meta', 'Control', 'Shift', 'Alt'].includes(ev.key)) return null
  const key = normalizeEventKey(ev)
  if (!key) return null
  return {
    mod: isMac ? ev.metaKey : ev.ctrlKey,
    ctrl: isMac ? ev.ctrlKey : false,
    shift: ev.shiftKey,
    alt: ev.altKey,
    key,
  }
}

function formatKeyToken(key: string, isMac: boolean): string {
  switch (key) {
    case 'escape':
      return 'Esc'
    case 'arrowup':
      return '↑'
    case 'arrowdown':
      return '↓'
    case 'enter':
      return isMac ? '↩' : 'Enter'
    case ' ':
      return 'Space'
    default:
      return key.length === 1 || /^f\d{1,2}$/.test(key) ? key.toUpperCase() : key
  }
}

export function matchesKeyStep(ev: KeyboardEvent, step: KeyChordStep, isMac: boolean): boolean {
  const key = normalizeEventKey(ev)
  if (key !== step.key) return false

  const expectMeta = isMac ? Boolean(step.mod) : false
  const expectCtrl = isMac ? Boolean(step.ctrl) : Boolean(step.mod || step.ctrl)
  const expectShift = Boolean(step.shift)
  const expectAlt = Boolean(step.alt)

  return (
    ev.metaKey === expectMeta &&
    ev.ctrlKey === expectCtrl &&
    ev.shiftKey === expectShift &&
    ev.altKey === expectAlt
  )
}

function normalizeEventKey(ev: KeyboardEvent): string {
  if (ev.code.startsWith('Key') && ev.code.length === 4) {
    return ev.code[3].toLowerCase()
  }
  if (ev.code.startsWith('Digit') && ev.code.length === 6) {
    return ev.code[5]
  }
  if (ev.code === 'Space') return ' '
  if (ev.code === 'Comma') return ','
  if (ev.code === 'Period') return '.'
  if (ev.code === 'Slash') return '/'
  if (ev.code === 'Backslash') return '\\'
  if (ev.code === 'BracketLeft') return '['
  if (ev.code === 'BracketRight') return ']'
  if (ev.code === 'Equal') return '='
  if (ev.code === 'Minus') return '-'
  return ev.key.toLowerCase()
}

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { commandId: 'file.new', steps: [{ mod: true, key: 'n' }], macMenuOwned: true },
  { commandId: 'window.new', steps: [{ mod: true, shift: true, key: 'n' }], macMenuOwned: true },
  { commandId: 'file.open', steps: [{ mod: true, key: 'o' }], macMenuOwned: true },
  { commandId: 'file.openFolder', steps: [{ mod: true, shift: true, key: 'o' }], macMenuOwned: true },
  { commandId: 'file.save', steps: [{ mod: true, key: 's' }], macMenuOwned: true },
  { commandId: 'file.saveAs', steps: [{ mod: true, shift: true, key: 's' }], macMenuOwned: true },
  { commandId: 'file.saveAll', steps: [{ mod: true, alt: true, key: 's' }], macMenuOwned: true },
  { commandId: 'file.closeTab', steps: [{ mod: true, key: 'w' }], macMenuOwned: true },
  { commandId: 'file.reopenClosed', steps: [{ mod: true, shift: true, key: 't' }], macMenuOwned: true },
  { commandId: 'app.settings', steps: [{ mod: true, key: ',' }], macMenuOwned: true },

  { commandId: 'app.commandPalette', steps: [{ mod: true, shift: true, key: 'p' }], macMenuOwned: true },
  { commandId: 'nav.quickOpen', steps: [{ mod: true, key: 'p' }], macMenuOwned: true },
  { commandId: 'nav.gotoSymbol', steps: [{ mod: true, key: 'r' }], macMenuOwned: true },
  { commandId: 'nav.gotoProjectSymbol', steps: [{ mod: true, shift: true, key: 'r' }], macMenuOwned: true },
  { commandId: 'nav.gotoDefinition', steps: [{ key: 'f12' }], macMenuOwned: true },
  { commandId: 'nav.findReferences', steps: [{ shift: true, key: 'f12' }], macMenuOwned: true },
  { commandId: 'nav.gotoLine', steps: [{ ctrl: true, key: 'g' }], macMenuOwned: true },
  { commandId: 'nav.toggleBookmark', steps: [{ mod: true, key: 'f2' }], macMenuOwned: true },
  { commandId: 'nav.nextBookmark', steps: [{ key: 'f2' }], macMenuOwned: true },
  { commandId: 'nav.prevBookmark', steps: [{ shift: true, key: 'f2' }], macMenuOwned: true },
  { commandId: 'nav.jumpBack', steps: [{ ctrl: true, key: '-' }], macMenuOwned: true },
  { commandId: 'nav.jumpForward', steps: [{ ctrl: true, shift: true, key: '-' }], macMenuOwned: true },

  { commandId: 'find.open', steps: [{ mod: true, key: 'f' }], macMenuOwned: true },
  { commandId: 'find.incremental', steps: [{ mod: true, key: 'i' }], macMenuOwned: true },
  { commandId: 'find.replace', steps: [{ mod: true, alt: true, key: 'f' }], macMenuOwned: true },
  { commandId: 'find.inProject', steps: [{ mod: true, shift: true, key: 'f' }], macMenuOwned: true },

  // Sublime 经典 ⌘K 和弦系列（侧栏 / 跳过匹配 / 历史粘贴 / 标记操作）
  {
    commandId: 'view.toggleSidebar',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'b' },
    ],
  },
  {
    commandId: 'edit.skipNextMatch',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'd' },
    ],
  },
  {
    commandId: 'edit.pasteHistory',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'v' },
    ],
  },
  {
    commandId: 'mark.set',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: ' ' },
    ],
  },
  {
    commandId: 'mark.selectTo',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'a' },
    ],
  },
  {
    commandId: 'mark.swap',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'x' },
    ],
  },
  {
    commandId: 'mark.deleteTo',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'w' },
    ],
  },
  {
    commandId: 'mark.clear',
    steps: [
      { mod: true, key: 'k' },
      { mod: true, key: 'g' },
    ],
  },

  { commandId: 'view.toggleSplit', steps: [{ mod: true, key: '\\' }], macMenuOwned: true },
  { commandId: 'view.toggleTheme', steps: [{ mod: true, alt: true, key: 't' }], macMenuOwned: true },
  { commandId: 'view.toggleMarkdownPreview', steps: [{ mod: true, shift: true, key: 'v' }], macMenuOwned: true },
  { commandId: 'view.zoomIn', steps: [{ mod: true, key: '=' }], macMenuOwned: true },
  { commandId: 'view.zoomOut', steps: [{ mod: true, key: '-' }], macMenuOwned: true },
  { commandId: 'view.zoomReset', steps: [{ mod: true, key: '0' }], macMenuOwned: true },

  // 软撤销、宏与编辑多光标
  { commandId: 'edit.softUndo', steps: [{ mod: true, key: 'u' }], macMenuOwned: true },
  { commandId: 'edit.softRedo', steps: [{ mod: true, shift: true, key: 'u' }], macMenuOwned: true },
  { commandId: 'macro.toggleRecord', steps: [{ ctrl: true, key: 'q' }], macMenuOwned: true },
  { commandId: 'macro.playback', steps: [{ ctrl: true, shift: true, key: 'q' }], macMenuOwned: true },

  { commandId: 'edit.selectNextMatch', steps: [{ mod: true, key: 'd' }] },
  { commandId: 'edit.splitSelectionLines', steps: [{ mod: true, shift: true, key: 'l' }] },
  { commandId: 'edit.duplicateLine', steps: [{ mod: true, shift: true, key: 'd' }], macMenuOwned: true },
  { commandId: 'edit.joinLines', steps: [{ mod: true, key: 'j' }], macMenuOwned: true },
  { commandId: 'edit.toggleComment', steps: [{ mod: true, key: '/' }], macMenuOwned: true },

  ...Array.from({ length: 9 }, (_, i) => ({
    commandId: `nav.tab.${i + 1}`,
    steps: [{ mod: true, key: String(i + 1) }] as KeyChordStep[],
  })),
]

export class ChordKeymapMatcher {
  private pendingStep: KeyChordStep | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  reset() {
    this.pendingStep = null
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  match(
    ev: KeyboardEvent,
    isMac: boolean,
    bindings: ShortcutBinding[] = DEFAULT_SHORTCUTS,
  ): string | null {
    if (this.pendingStep) {
      const first = this.pendingStep
      this.reset()
      for (const b of bindings) {
        if (b.steps.length === 2 && stepsEqual(b.steps[0], first) && matchesKeyStep(ev, b.steps[1], isMac)) {
          return b.commandId
        }
      }
    }

    for (const b of bindings) {
      if (b.steps.length === 2 && matchesKeyStep(ev, b.steps[0], isMac)) {
        this.pendingStep = b.steps[0]
        this.timer = setTimeout(() => this.reset(), 950)
        return '__CHORD_PENDING__'
      }
    }

    for (const b of bindings) {
      if (b.steps.length !== 1) continue
      if (isMac && b.macMenuOwned) continue
      if (matchesKeyStep(ev, b.steps[0], isMac)) {
        return b.commandId
      }
    }

    return null
  }
}

function stepsEqual(a: KeyChordStep, b: KeyChordStep): boolean {
  return (
    Boolean(a.mod) === Boolean(b.mod) &&
    Boolean(a.ctrl) === Boolean(b.ctrl) &&
    Boolean(a.shift) === Boolean(b.shift) &&
    Boolean(a.alt) === Boolean(b.alt) &&
    a.key === b.key
  )
}
