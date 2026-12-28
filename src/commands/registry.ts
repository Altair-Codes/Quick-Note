import { DEFAULT_SHORTCUTS, formatShortcutLabel } from './keymap'
import { fuzzyMatchScore, toPinyinInitials } from './pinyin'

export interface CommandDefinition {
  id: string
  titleZh: string
  titleEn: string
  category: '文件' | '编辑' | '选择' | '查找' | '视图' | '导航' | '偏好'
  keywords?: string[]
  run: () => void | Promise<void>
}

export interface CommandPaletteItem {
  command: CommandDefinition
  shortcutLabel: string
  score: number
}

const commandMap = new Map<string, CommandDefinition>()
const recentCommandIds: string[] = []
const MAX_RECENT_COMMANDS = 12
let onExecutedHook: ((commandId: string) => void) | null = null

export function setCommandExecutionHook(hook: ((commandId: string) => void) | null): void {
  onExecutedHook = hook
}

export function registerCommands(defs: CommandDefinition[]): void {
  for (const def of defs) {
    commandMap.set(def.id, def)
  }
}

export function clearCommandRegistry(): void {
  commandMap.clear()
}

export function getAllCommands(): CommandDefinition[] {
  return Array.from(commandMap.values())
}

export function getShortcutDisplay(commandId: string, isMac: boolean): string {
  const binding = DEFAULT_SHORTCUTS.find((b) => b.commandId === commandId)
  if (!binding) return ''
  return formatShortcutLabel(binding.steps, isMac)
}

export async function executeCommand(commandId: string): Promise<boolean> {
  const def = commandMap.get(commandId)
  if (!def) return false

  const existingIdx = recentCommandIds.indexOf(commandId)
  if (existingIdx >= 0) {
    recentCommandIds.splice(existingIdx, 1)
  }
  recentCommandIds.unshift(commandId)
  if (recentCommandIds.length > MAX_RECENT_COMMANDS) {
    recentCommandIds.length = MAX_RECENT_COMMANDS
  }

  onExecutedHook?.(commandId)
  await def.run()
  return true
}

export function searchCommands(query: string, isMac: boolean): CommandPaletteItem[] {
  const trimmed = query.trim()
  const results: CommandPaletteItem[] = []

  for (const command of commandMap.values()) {
    const shortcutLabel = getShortcutDisplay(command.id, isMac)
    const recentRank = recentCommandIds.indexOf(command.id)
    const recentBonus = recentRank >= 0 ? 500 - recentRank * 25 : 0

    if (!trimmed) {
      results.push({
        command,
        shortcutLabel,
        score: recentBonus,
      })
      continue
    }

    const targets = [
      command.titleZh,
      command.titleEn,
      toPinyinInitials(command.titleZh),
      command.category,
      command.id,
      ...(command.keywords ?? []),
    ]

    const match = fuzzyMatchScore(trimmed, targets)
    if (match !== null) {
      results.push({
        command,
        shortcutLabel,
        score: match + recentBonus,
      })
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.command.titleZh.localeCompare(b.command.titleZh, 'zh-CN')
  })
  return results
}
