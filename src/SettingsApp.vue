<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import Icon from './components/Icon.vue'
import SpringSegmentedControl from './components/SpringSegmentedControl.vue'
import { THEME_PRESETS, getThemePreset } from './styles/themes'
import { useSettingsStore, createDefaultSettings } from './stores/settings'
import { useUpdaterStore } from './stores/updater'
import { useCompanionStore } from './stores/companion'
import { ipc, parseIpcError } from './ipc/bridge'
import {
  buildEffectiveBindings,
  captureKeyStepFromEvent,
  DEFAULT_SHORTCUTS,
  formatShortcutLabel,
  serializeShortcutSteps,
} from './commands/keymap'
import { SUPPORTED_LANGUAGES, getLanguageLabel } from './editor/languages'
import {
  getPinnedSaveFormats,
  getSaveFormatById,
  normalizeClientExtension,
  SAVE_FORMAT_CATEGORY_LABELS,
  SAVE_FORMATS,
  type SaveFormatCategory,
} from './editor/formats'
import type {
  EncodingSpec,
  FavoriteFolder,
  LanguageCapability,
  LineEnding,
  NamingRule,
  QuickExtFilePreviewResponse,
  StartupBehavior,
  ThemeOverride,
  ThemePreference,
  ThemePresetId,
} from './types/models'

type SettingsTab = 'general' | 'save' | 'appearance' | 'keymap'

function resolveInitialSettingsTab(): SettingsTab {
  if (typeof window === 'undefined') return 'save'
  const raw = new URLSearchParams(window.location.search).get('tab')
  if (raw === 'general' || raw === 'save' || raw === 'appearance' || raw === 'keymap') {
    return raw
  }
  return 'save'
}

const settingsStore = useSettingsStore()
const updaterStore = useUpdaterStore()
const companionStore = useCompanionStore()
const activeTab = ref<SettingsTab>(resolveInitialSettingsTab())
let unlistenSettingsTab: UnlistenFn | null = null
const searchQuery = ref('')
const nextPathPreview = ref('')
const importPreview = ref<QuickExtFilePreviewResponse | null>(null)
const statusBanner = ref<{ text: string; isError: boolean } | null>(null)
const capabilities = ref<LanguageCapability[]>([])
const advancedSaveExpanded = ref(false)

// 排除规则、词典、代码片段表单状态
const excludeInput = ref('')
const dictWordInput = ref('')
const newSnippetPrefix = ref('')
const newSnippetLang = ref('typescript')
const newSnippetLabel = ref('')
const newSnippetBody = ref('')

// 快捷键录制状态
const recordingCommandId = ref<string | null>(null)

const isMac = computed(() => settingsStore.isMac)
const s = computed(() => settingsStore.settings)
const effectiveDark = computed(() => settingsStore.resolveEffectiveDark('plaintext'))

const SHORTCUT_DESCRIPTIONS: Record<string, string> = {
  'file.new': '新建文档',
  'window.new': '新建窗口',
  'file.open': '打开文件',
  'file.openFolder': '打开文件夹',
  'file.save': '保存文档',
  'file.saveAs': '另存为',
  'file.saveAll': '全部保存',
  'file.closeTab': '关闭标签',
  'file.reopenClosed': '恢复关闭的标签',
  'app.settings': '打开手记设置',
  'app.commandPalette': '命令面板',
  'nav.quickOpen': '快速打开文件',
  'nav.gotoSymbol': '跳转到当前文件符号',
  'nav.gotoProjectSymbol': '跳转到项目符号',
  'nav.gotoDefinition': '跳转到定义 / 定义侧览',
  'nav.findReferences': '查找符号全部引用',
  'nav.gotoLine': '跳转到指定行',
  'nav.toggleBookmark': '切换当前行书签',
  'nav.nextBookmark': '跳转到下一个书签',
  'nav.prevBookmark': '跳转到上一个书签',
  'nav.jumpBack': '后退导航',
  'nav.jumpForward': '前进导航',
  'find.open': '当前文件查找',
  'find.incremental': '增量查找',
  'find.replace': '当前文件替换',
  'find.inProject': '在项目中查找与批量替换',
  'view.toggleSidebar': '显示或隐藏侧栏',
  'view.toggleSplit': '切换左右分栏',
  'view.toggleTheme': '切换白日 / 夜晚模式',
  'view.toggleMarkdownPreview': '切换 Markdown 实时预览',
  'view.zoomIn': '增大字号',
  'view.zoomOut': '减小字号',
  'view.zoomReset': '重置字号',
  'edit.softUndo': '软撤销（含光标选区）',
  'edit.softRedo': '软重做（含光标选区）',
  'edit.pasteHistory': '从历史剪贴板粘贴',
  'mark.set': '设置光标标记',
  'mark.selectTo': '选中至标记位置',
  'mark.swap': '交换光标与标记位置',
  'mark.deleteTo': '删除至标记位置',
  'mark.clear': '清除当前标记',
  'macro.toggleRecord': '开始/停止录制宏',
  'macro.playback': '回放录制的宏',
  'edit.selectNextMatch': '选中下一个相同内容',
  'edit.skipNextMatch': '跳过当前并选中下一个',
  'edit.splitSelectionLines': '按行拆分选区',
  'edit.duplicateLine': '复制当前行',
  'edit.joinLines': '合并行',
  'edit.toggleComment': '切换注释',
}

const effectiveBindings = computed(() =>
  buildEffectiveBindings(settingsStore.settings.keymapOverrides),
)

const filteredShortcuts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return DEFAULT_SHORTCUTS.filter((b) => SHORTCUT_DESCRIPTIONS[b.commandId])
    .map((b) => {
      const active = effectiveBindings.value.find((e) => e.commandId === b.commandId) ?? b
      const customized = Boolean(settingsStore.settings.keymapOverrides[b.commandId])
      return {
        id: b.commandId,
        label: SHORTCUT_DESCRIPTIONS[b.commandId],
        keys: formatShortcutLabel(active.steps, isMac.value),
        customized,
      }
    })
    .filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.keys.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q),
    )
})

const languageOverrideEntries = computed(() =>
  Object.entries(s.value.appearance.languageOverrides),
)

const pinnedSaveFormats = computed(() => getPinnedSaveFormats())

const groupedSaveFormats = computed(() => {
  const pinnedIds = new Set(pinnedSaveFormats.value.map((f) => f.id))
  const order: SaveFormatCategory[] = ['writing', 'data', 'markup_config', 'web', 'source', 'ops']
  return order
    .map((key) => ({
      key,
      label: SAVE_FORMAT_CATEGORY_LABELS[key],
      items: SAVE_FORMATS.filter((f) => f.category === key && !pinnedIds.has(f.id)),
    }))
    .filter((g) => g.items.length > 0)
})

const selectedDefaultFormatId = computed(() => {
  if (s.value.defaultFormatId) return s.value.defaultFormatId
  const ext = normalizeClientExtension(s.value.defaultExtension).toLowerCase()
  const matched = SAVE_FORMATS.find((f) => f.preferredExt.toLowerCase() === ext)
  return matched ? matched.id : 'custom'
})

const autoSaveSelectValue = computed(() => {
  const m = s.value.autoSaveBoundFiles
  if (m.mode === 'off') return 'off'
  if (m.mode === 'on_window_blur') return 'blur'
  return 'delay'
})

function notify(text: string, isError = false): void {
  statusBanner.value = { text, isError }
  setTimeout(() => {
    if (statusBanner.value?.text === text) {
      statusBanner.value = null
    }
  }, 3200)
}

async function refreshPreview(): Promise<void> {
  try {
    nextPathPreview.value = await ipc.previewNextPath(settingsStore.settings)
  } catch {
    nextPathPreview.value = settingsStore.effectiveDefaultSaveDir
  }
}

const GLOBAL_THEME_OPTIONS = [
  { value: 'light', label: '白日', title: '固定白日浅色外观' },
  { value: 'system', label: '跟随系统', title: '自动跟随操作系统外观' },
  { value: 'dark', label: '夜晚', title: '固定夜晚深色外观' },
]

const SCENE_THEME_OPTIONS = [
  { value: 'inherit', label: '跟随全局', title: '跟随全局外观设置' },
  { value: 'light', label: '浅色', title: '固定浅色外观' },
  { value: 'dark', label: '深色', title: '固定深色外观' },
]

const currentThemePreset = computed<ThemePresetId>(
  () => s.value.appearance.themePreset || 'classic',
)

const activePresetSpec = computed(() => getThemePreset(currentThemePreset.value))

watch(
  [
    effectiveDark,
    isMac,
    () => settingsStore.reducedTransparency,
    () => s.value.appearance.themePreset,
    () => s.value.customTheme,
  ],
  () => {
    document.documentElement.dataset.platform = isMac.value ? 'macos' : 'windows'
    settingsStore.applyCustomThemeCss(effectiveDark.value)
  },
  { immediate: true, deep: true },
)

watch(
  () => [
    s.value.defaultSaveDir,
    s.value.namingRule,
    s.value.namingPrefix,
    s.value.namingDateFormat,
    s.value.defaultFormatId,
    s.value.defaultExtension,
  ],
  () => void refreshPreview(),
)

function onCaptureShortcutKeydown(ev: KeyboardEvent): void {
  const cmdId = recordingCommandId.value
  if (!cmdId) return
  ev.preventDefault()
  ev.stopPropagation()

  if (ev.key === 'Escape') {
    recordingCommandId.value = null
    return
  }

  const step = captureKeyStepFromEvent(ev, isMac.value)
  if (!step) return

  // 除 F1-F12 外，单字符按键必须带至少一个修饰键，避免把普通输入字母覆写成快捷键
  const isFnKey = /^f\d{1,2}$/.test(step.key)
  if (!isFnKey && !step.mod && !step.ctrl && !step.alt) {
    notify('自定义键位请配合 ⌘ / Ctrl / Alt 或使用 F1–F12 功能键', true)
    return
  }

  const serialized = serializeShortcutSteps([step])
  recordingCommandId.value = null
  void settingsStore
    .updateSettings((d) => {
      d.keymapOverrides[cmdId] = serialized
    })
    .then(() => {
      notify(`已将「${SHORTCUT_DESCRIPTIONS[cmdId] ?? cmdId}」绑定为 ${formatShortcutLabel([step], isMac.value)}`)
    })
}

onMounted(async () => {
  await settingsStore.init()
  await updaterStore.init()
  void companionStore.refreshQuickExtStatus()
  await refreshPreview()
  excludeInput.value = s.value.excludePatterns.join(', ')
  try {
    capabilities.value = await ipc.getLanguageCapabilities()
  } catch {
    capabilities.value = []
  }
  try {
    unlistenSettingsTab = await listen<string>('frostnote:settings-tab', (ev) => {
      const next = ev.payload
      if (next === 'general' || next === 'save' || next === 'appearance' || next === 'keymap') {
        activeTab.value = next
      }
    })
  } catch {
    // non-Tauri environment
  }
  window.addEventListener('keydown', onCaptureShortcutKeydown, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onCaptureShortcutKeydown, true)
  if (unlistenSettingsTab) {
    unlistenSettingsTab()
    unlistenSettingsTab = null
  }
  updaterStore.dispose()
  settingsStore.dispose()
})

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatCheckedTime(ms: number | null): string {
  if (!ms) return ''
  try {
    return new Date(ms).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

async function toggleAutoCheckUpdates(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.autoCheckUpdates = !d.autoCheckUpdates
  })
}

async function triggerManualUpdateCheck(): Promise<void> {
  const res = await updaterStore.checkForUpdates(false)
  if (res?.phase === 'up_to_date') {
    notify(`当前已是最新版本 v${res.currentVersion}`)
  } else if (res?.phase === 'available' && res.availableVersion) {
    notify(`发现新版本 v${res.availableVersion}，可直接在下方下载并重启更新`)
  }
}

async function triggerDownloadAndInstall(): Promise<void> {
  const ok = await updaterStore.downloadAndInstallUpdate()
  if (ok) {
    notify('更新校验通过，正在保存草稿并重启替换…')
  }
}

async function pickDefaultDirectory(): Promise<void> {
  const chosen = await ipc.pickFolder(
    '选择默认保存目录',
    settingsStore.effectiveDefaultSaveDir || undefined,
  )
  if (!chosen) return
  await settingsStore.updateSettings((d) => {
    d.defaultSaveDir = chosen
  })
  notify('已更新默认保存目录（仅影响未指定位置的新文档）')
}

async function resetDefaultDirectory(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.defaultSaveDir = null
  })
  notify('已恢复为系统文稿默认目录')
}

async function revealDefaultDirectory(): Promise<void> {
  const dir = settingsStore.effectiveDefaultSaveDir
  if (!dir) return
  try {
    await ipc.revealInFileManager(dir)
  } catch (err) {
    notify(parseIpcError(err).message + '（首次实际保存时将自动创建默认目录）', true)
  }
}

async function toggleAlwaysShowSavePanel(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.alwaysShowSavePanel = !d.alwaysShowSavePanel
  })
}

async function setNamingRule(val: NamingRule): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.namingRule = val
  })
}

async function setDefaultFormatId(nextId: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.defaultFormatId = nextId
    if (nextId === 'exact') {
      d.defaultExtension = ''
    } else if (nextId !== 'custom') {
      const meta = getSaveFormatById(nextId)
      if (meta) {
        d.defaultExtension = meta.preferredExt
      }
    }
  })
  notify('已更新默认格式（仅影响后续新文档的预选格式，不会改动已打开或已保存文档）')
}

async function setDefaultExtension(ext: string): Promise<void> {
  const clean = normalizeClientExtension(ext)
  await settingsStore.updateSettings((d) => {
    d.defaultFormatId = 'custom'
    d.defaultExtension = clean || 'txt'
  })
}

async function setDefaultEncoding(enc: EncodingSpec): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.defaultEncoding = enc
  })
}

async function setDefaultLineEnding(eol: LineEnding): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.defaultLineEnding = eol
  })
}

async function toggleKeepDrafts(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.keepDrafts = !d.keepDrafts
  })
}

async function setAutoSaveMode(val: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    if (val === 'blur') {
      d.autoSaveBoundFiles = { mode: 'on_window_blur' }
    } else if (val === 'delay') {
      d.autoSaveBoundFiles = { mode: 'after_delay', delay_ms: 2000 }
    } else {
      d.autoSaveBoundFiles = { mode: 'off' }
    }
  })
}

async function toggleShowQuickExtFavorites(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.quickExtensions.showFavoriteFolders = !d.quickExtensions.showFavoriteFolders
  })
}

async function chooseQuickExtImportFile(): Promise<void> {
  const path = await ipc.pickJsonFile('选择快捷扩展导出的设置 JSON 文件')
  if (!path) return
  try {
    importPreview.value = await ipc.previewQuickExtImport(path)
  } catch (err) {
    notify(parseIpcError(err).message, true)
  }
}

async function syncFromInstalledQuickExt(): Promise<void> {
  const st = await companionStore.refreshQuickExtStatus()
  if (!st.installed) {
    notify('未检测到已安装的「快捷扩展 (QuickExtensions)」', true)
    return
  }
  try {
    importPreview.value = await ipc.previewInstalledQuickExtFavorites()
  } catch (err) {
    notify(parseIpcError(err).message, true)
  }
}

async function launchInstalledQuickExt(): Promise<void> {
  try {
    await ipc.launchQuickExtensions()
  } catch (err) {
    notify(parseIpcError(err).message, true)
  }
}

async function openQuickExtDownloadPage(): Promise<void> {
  const url = companionStore.quickExt.releasesUrl
  try {
    await ipc.openReleasesPage(url)
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

async function confirmQuickExtImport(): Promise<void> {
  if (!importPreview.value) return
  const folders: FavoriteFolder[] = importPreview.value.items.map((x) => x.folder)
  await settingsStore.updateSettings((d) => {
    d.quickExtensions.importedFavorites = folders
    d.quickExtensions.showFavoriteFolders = true
    d.quickExtensions.lastImportedAt = new Date().toLocaleString('zh-CN')
  })
  importPreview.value = null
  notify(`已一次性导入 ${folders.length} 个常用目录`)
}

async function clearQuickExtImported(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.quickExtensions.importedFavorites = []
    d.quickExtensions.showFavoriteFolders = false
    d.quickExtensions.lastImportedAt = null
  })
  notify('已移除导入的快捷扩展目录列表')
}

async function addLocalFavoriteFolder(): Promise<void> {
  const chosen = await ipc.pickFolder('添加本地常用目录')
  if (!chosen) return
  const normalized = chosen.replace(/[\\/]+$/, '')
  const name = normalized.split(/[/\\]/).pop() || chosen
  await settingsStore.updateSettings((d) => {
    if (!d.quickExtensions.localFavorites.some((f) => f.path === chosen)) {
      d.quickExtensions.localFavorites.push({
        id: `local-${Date.now()}`,
        displayName: name,
        path: chosen,
        source: 'local',
      })
    }
  })
}

async function removeLocalFavorite(id: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.quickExtensions.localFavorites = d.quickExtensions.localFavorites.filter((f) => f.id !== id)
  })
}

async function setStartupBehavior(val: StartupBehavior): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.startupBehavior = val
  })
}

async function saveExcludePatterns(): Promise<void> {
  const parsed = excludeInput.value
    .split(/[,，\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
  await settingsStore.updateSettings((d) => {
    d.excludePatterns = parsed
  })
  notify('已更新工作区排除规则')
}

async function addSpellWord(): Promise<void> {
  const w = dictWordInput.value.trim()
  if (!w) return
  await settingsStore.addWordToSpellDictionary(w)
  dictWordInput.value = ''
}

async function removeSpellWord(word: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.spellUserDictionary = d.spellUserDictionary.filter((w) => w !== word)
  })
}

async function addUserSnippet(): Promise<void> {
  const prefix = newSnippetPrefix.value.trim()
  const body = newSnippetBody.value
  if (!prefix || !body.trim()) {
    notify('请填写代码片段触发词与模板正文', true)
    return
  }
  await settingsStore.updateSettings((d) => {
    d.userSnippets.push({
      id: `snip-${Date.now()}`,
      prefix,
      label: newSnippetLabel.value.trim() || prefix,
      language: newSnippetLang.value,
      body,
    })
  })
  newSnippetPrefix.value = ''
  newSnippetLabel.value = ''
  newSnippetBody.value = ''
  notify('已添加自定义代码片段（编辑器内输入触发词即可补全）')
}

async function removeUserSnippet(id: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.userSnippets = d.userSnippets.filter((sn) => sn.id !== id)
  })
}

async function setGlobalTheme(val: ThemePreference): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.appearance.globalTheme = val
  })
}

async function setPlainTheme(val: ThemeOverride): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.appearance.plainTextTheme = val
  })
}

async function setCodeTheme(val: ThemeOverride): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.appearance.codeTheme = val
  })
}

async function selectThemePreset(presetId: ThemePresetId): Promise<void> {
  await settingsStore.setThemePreset(presetId)
}

async function updateCustomColor(
  key: 'accent' | 'lightCanvas' | 'darkCanvas' | 'lightText' | 'darkText',
  value: string,
): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.customTheme[key] = value || null
  })
}

async function resetCustomTheme(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.customTheme = {
      accent: null,
      lightCanvas: null,
      darkCanvas: null,
      lightText: null,
      darkText: null,
    }
  })
  notify('自定义配色已恢复默认')
}

async function removeLanguageOverride(langId: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    delete d.appearance.languageOverrides[langId]
  })
}

async function resetAppearance(): Promise<void> {
  const defaults = createDefaultSettings()
  await settingsStore.updateSettings((d) => {
    d.appearance = defaults.appearance
    d.customTheme = defaults.customTheme
  })
  notify('外观与主题选项已恢复默认')
}

async function resetSingleShortcut(cmdId: string): Promise<void> {
  await settingsStore.updateSettings((d) => {
    delete d.keymapOverrides[cmdId]
  })
}

async function resetAllShortcuts(): Promise<void> {
  await settingsStore.updateSettings((d) => {
    d.keymapOverrides = {}
  })
  notify('全部快捷键已恢复 Sublime Text 4 默认键位')
}

async function closeSettingsWindow(): Promise<void> {
  await getCurrentWindow().close()
}
</script>

<template>
  <div class="settings-shell">
    <aside class="settings-sidebar glass-sidebar" data-tauri-drag-region>
      <div class="sidebar-top-space" data-tauri-drag-region />

      <div class="sidebar-search">
        <input v-model="searchQuery" type="search" placeholder="搜索设置与快捷键…" />
      </div>

      <nav class="settings-nav">
        <button
          class="nav-item"
          :class="{ active: activeTab === 'general' }"
          @click="activeTab = 'general'"
        >
          <Icon name="sliders" :size="15" />
          <span>通用</span>
          <span v-if="updaterStore.hasUpdate" class="nav-update-dot" aria-hidden="true" />
        </button>
        <button
          class="nav-item"
          :class="{ active: activeTab === 'save' }"
          @click="activeTab = 'save'"
        >
          <Icon name="folder" :size="15" />
          <span>文件与保存</span>
        </button>
        <button
          class="nav-item"
          :class="{ active: activeTab === 'appearance' }"
          @click="activeTab = 'appearance'"
        >
          <Icon name="palette" :size="15" />
          <span>外观</span>
        </button>
        <button
          class="nav-item"
          :class="{ active: activeTab === 'keymap' }"
          @click="activeTab = 'keymap'"
        >
          <Icon name="keyboard" :size="15" />
          <span>快捷键</span>
        </button>
      </nav>
    </aside>

    <main class="settings-main">
      <header class="settings-header" data-tauri-drag-region>
        <h1 class="settings-title" data-tauri-drag-region>快捷笔记设置</h1>
        <button
          v-if="!isMac"
          class="icon-btn"
          title="关闭设置"
          aria-label="关闭设置"
          @click="closeSettingsWindow"
        >
          <Icon name="close" :size="14" />
        </button>
      </header>

      <Transition name="glass-pop">
        <div v-if="statusBanner" class="settings-banner" :class="{ error: statusBanner.isError }">
          {{ statusBanner.text }}
        </div>
      </Transition>

      <div class="settings-scroll">
        <!-- 1. 文件与保存（首屏精简 4 项主设置 + 可展开编码/换行/命名高级区） -->
        <template v-if="activeTab === 'save'">
          <h2 class="group-heading">文件与保存</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">默认目录</div>
              <div class="pref-control">
                <span class="folder-pill" :title="settingsStore.effectiveDefaultSaveDir">
                  <Icon name="folder" :size="14" class="accent-icon" />
                  <span>{{ settingsStore.effectiveDefaultSaveDirName }}</span>
                </span>
                <button class="btn-quiet" @click="pickDefaultDirectory">更改…</button>
                <button class="btn-quiet" @click="revealDefaultDirectory">
                  在 {{ settingsStore.env.fileManagerName }} 中显示
                </button>
                <button v-if="s.defaultSaveDir" class="btn-quiet" @click="resetDefaultDirectory">
                  恢复默认
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">
                <span>首次保存</span>
                <span class="muted-text">新稿按 {{ isMac ? '⌘S' : 'Ctrl+S' }} 时先确认名称、位置与格式</span>
              </div>
              <div class="pref-control">
                <label class="inline-switch-label">
                  <span>每次手动保存都显示格式</span>
                  <button
                    role="switch"
                    :aria-checked="s.alwaysShowSavePanel"
                    class="native-switch"
                    :class="{ checked: s.alwaysShowSavePanel }"
                    @click="toggleAlwaysShowSavePanel"
                  >
                    <span class="native-switch-thumb" />
                  </button>
                </label>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">默认格式</div>
              <div class="pref-control">
                <select
                  :value="selectedDefaultFormatId"
                  @change="setDefaultFormatId(($event.target as HTMLSelectElement).value)"
                >
                  <optgroup label="常用格式">
                    <option v-for="fmt in pinnedSaveFormats" :key="fmt.id" :value="fmt.id">
                      {{ fmt.label }} (.{{ fmt.preferredExt }})
                    </option>
                  </optgroup>
                  <optgroup v-for="grp in groupedSaveFormats" :key="grp.key" :label="grp.label">
                    <option v-for="fmt in grp.items" :key="fmt.id" :value="fmt.id">
                      {{ fmt.label }} ({{ fmt.preferredExt ? `.${fmt.preferredExt}` : fmt.exactFilenames?.[0] || '' }})
                    </option>
                  </optgroup>
                  <optgroup label="其他">
                    <option value="custom">自定义扩展名…</option>
                    <option value="exact">保留完整文件名（不补后缀）</option>
                  </optgroup>
                </select>
                <input
                  v-if="selectedDefaultFormatId === 'custom'"
                  type="text"
                  :value="s.defaultExtension"
                  style="width: 86px"
                  placeholder="如 abc"
                  title="自定义默认扩展名"
                  @change="setDefaultExtension(($event.target as HTMLInputElement).value)"
                />
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">保留草稿</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.keepDrafts"
                  class="native-switch"
                  :class="{ checked: s.keepDrafts }"
                  @click="toggleKeepDrafts"
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>
          </section>

          <p class="group-caption">
            新稿预填路径示例：<code class="preview-path">{{ nextPathPreview }}</code>
            · 修改默认格式仅决定后续新稿保存面板的预选项，不会批量改变已打开文档。
            <span v-if="!s.keepDrafts" class="warn-caption">
              · 已关闭本地草稿保留：意外退出时无法恢复未保存修改。
            </span>
          </p>

          <!-- 可展开高级保存区：编码、换行、候选命名与自动写回 -->
          <div class="disclosure-wrap">
            <button
              type="button"
              class="disclosure-toggle"
              @click="advancedSaveExpanded = !advancedSaveExpanded"
            >
              <Icon :name="advancedSaveExpanded ? 'chevron-down' : 'chevron-right'" :size="12" />
              <span>编码、换行、命名与高级保存选项</span>
            </button>

            <section v-if="advancedSaveExpanded" class="grouped-card elevated-card" style="margin-top: 8px">
              <div class="pref-row">
                <div class="pref-label">默认编码与换行符</div>
                <div class="pref-control">
                  <select
                    :value="s.defaultEncoding"
                    title="默认编码"
                    @change="setDefaultEncoding(($event.target as HTMLSelectElement).value as EncodingSpec)"
                  >
                    <option value="utf8">UTF-8</option>
                    <option value="utf8_bom">UTF-8 BOM</option>
                    <option value="gb18030">GB18030</option>
                    <option value="gbk">GBK</option>
                    <option value="utf16_le">UTF-16 LE</option>
                    <option value="utf16_be">UTF-16 BE</option>
                    <option value="windows1252">Windows-1252</option>
                  </select>
                  <select
                    :value="s.defaultLineEnding"
                    title="默认换行符"
                    @change="setDefaultLineEnding(($event.target as HTMLSelectElement).value as LineEnding)"
                  >
                    <option value="lf">LF (macOS / Linux)</option>
                    <option value="crlf">CRLF (Windows)</option>
                  </select>
                </div>
              </div>

              <div class="pref-row">
                <div class="pref-label">候选文件名规则</div>
                <div class="pref-control">
                  <select
                    :value="s.namingRule"
                    @change="setNamingRule(($event.target as HTMLSelectElement).value as NamingRule)"
                  >
                    <option value="timestamp">本地时间（不泄露正文）</option>
                    <option value="first_non_empty_line">首个非空行</option>
                    <option value="custom_template">自定义前缀与日期格式</option>
                    <option value="sequential">递增编号</option>
                  </select>
                </div>
              </div>

              <div v-if="s.namingRule === 'custom_template' || s.namingRule === 'sequential'" class="pref-row">
                <div class="pref-label">前缀与格式</div>
                <div class="pref-control">
                  <input
                    type="text"
                    :value="s.namingPrefix"
                    style="width: 110px"
                    placeholder="前缀"
                    @change="
                      settingsStore.updateSettings(
                        (d) => (d.namingPrefix = ($event.target as HTMLInputElement).value),
                      )
                    "
                  />
                  <input
                    v-if="s.namingRule === 'custom_template'"
                    type="text"
                    :value="s.namingDateFormat"
                    style="width: 170px"
                    placeholder="%Y-%m-%d %H-%M-%S"
                    @change="
                      settingsStore.updateSettings(
                        (d) => (d.namingDateFormat = ($event.target as HTMLInputElement).value),
                      )
                    "
                  />
                </div>
              </div>

              <div class="pref-row">
                <div class="pref-label">已绑定文件自动写回</div>
                <div class="pref-control">
                  <select
                    :value="autoSaveSelectValue"
                    @change="setAutoSaveMode(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="off">关闭（仅手动保存）</option>
                    <option value="delay">停止输入 2 秒后自动写回</option>
                    <option value="blur">窗口失焦时自动写回</option>
                  </select>
                </div>
              </div>
            </section>
          </div>

          <h2 class="group-heading">快捷扩展与常用目录</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">
                <span>联动状态</span>
                <span
                  v-if="companionStore.quickExt.installed"
                  class="status-inline-note is-ok tabular-nums"
                >
                  已检测到快捷扩展{{
                    companionStore.quickExt.version ? ` v${companionStore.quickExt.version}` : ''
                  }}
                </span>
                <span v-else class="status-inline-note">
                  未检测到快捷扩展
                </span>
              </div>
              <div class="pref-control">
                <template v-if="companionStore.quickExt.installed">
                  <button
                    class="btn-primary"
                    :disabled="!companionStore.quickExt.configPath"
                    @click="syncFromInstalledQuickExt"
                  >
                    一键同步常用目录{{
                      companionStore.quickExt.favoriteCount
                        ? ` (${companionStore.quickExt.favoriteCount})`
                        : ''
                    }}
                  </button>
                  <button class="btn-quiet" @click="launchInstalledQuickExt">打开快捷扩展</button>
                </template>
                <template v-else>
                  <button class="btn-quiet" @click="openQuickExtDownloadPage">
                    下载快捷扩展…
                  </button>
                </template>
                <button
                  class="btn-quiet"
                  :disabled="companionStore.checking"
                  @click="companionStore.refreshQuickExtStatus()"
                >
                  {{ companionStore.checking ? '检测中…' : '重新检测' }}
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">显示常用目录</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.quickExtensions.showFavoriteFolders"
                  class="native-switch"
                  :class="{ checked: s.quickExtensions.showFavoriteFolders }"
                  @click="toggleShowQuickExtFavorites"
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">
                <span>快捷扩展导入</span>
                <span v-if="s.quickExtensions.importedFavorites.length" class="count-inline tabular-nums">
                  已导入 {{ s.quickExtensions.importedFavorites.length }} 项
                </span>
              </div>
              <div class="pref-control">
                <button class="btn-quiet" @click="chooseQuickExtImportFile">从导出 JSON 预览导入…</button>
                <button
                  v-if="s.quickExtensions.importedFavorites.length"
                  class="btn-quiet"
                  @click="clearQuickExtImported"
                >
                  移除列表
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">本地常用目录</div>
              <div class="pref-control">
                <button class="btn-quiet" @click="addLocalFavoriteFolder">添加文件夹…</button>
              </div>
            </div>

            <div
              v-for="fav in s.quickExtensions.localFavorites"
              :key="fav.id"
              class="pref-row fav-sub-row"
            >
              <div class="pref-label-sub" :title="fav.path">
                <Icon name="folder" :size="13" class="accent-icon" />
                <span>{{ fav.displayName }}</span>
                <span class="muted-path">{{ fav.path }}</span>
              </div>
              <button class="btn-quiet" @click="removeLocalFavorite(fav.id)">移除</button>
            </div>
          </section>
          <p class="group-caption">
            在保存菜单中显示快捷扩展里的常用目录（一次性导入名称与路径，不读取对方私有配置或凭据；停用后不影响独立编辑与保存）。
          </p>

          <section v-if="importPreview" class="import-preview-card elevated-card">
            <div class="preview-title">
              预览将一次性导入的常用目录（共 {{ importPreview.items.length }} 项{{
                importPreview.skippedCount ? `，已忽略 ${importPreview.skippedCount} 项无效/重复记录` : ''
              }}）
            </div>
            <div class="preview-list">
              <div v-for="entry in importPreview.items" :key="entry.folder.id" class="preview-item">
                <Icon name="folder" :size="13" class="accent-icon" />
                <strong>{{ entry.folder.displayName }}</strong>
                <span class="muted-path">{{ entry.folder.path }}</span>
                <span v-if="!entry.exists" class="missing-tag">当前不可达</span>
              </div>
            </div>
            <div class="preview-actions">
              <button class="btn-quiet" @click="importPreview = null">取消</button>
              <button class="btn-primary" @click="confirmQuickExtImport">确认导入并启用</button>
            </div>
          </section>
        </template>

        <!-- 2. 通用（应用内更新、启动、工作区排除规则、离线拼写、自定义代码片段与语言能力矩阵） -->
        <template v-else-if="activeTab === 'general'">
          <h2 class="group-heading">应用内更新（GitHub Releases）</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">
                <span>当前版本</span>
                <span class="version-inline tabular-nums">
                  v{{ updaterStore.state.currentVersion || settingsStore.env.version }}
                  <template v-if="updaterStore.state.currentArch">
                    · {{ isMac ? 'macOS' : 'Windows' }} {{ updaterStore.state.currentArch }}
                  </template>
                </span>
              </div>
              <div class="pref-control">
                <button
                  class="btn-quiet"
                  :disabled="updaterStore.isBusy"
                  @click="triggerManualUpdateCheck"
                >
                  {{ updaterStore.state.phase === 'checking' ? '正在检查…' : '检查更新' }}
                </button>
                <button class="btn-quiet" @click="updaterStore.openReleasesPage()">
                  浏览 Releases
                </button>
              </div>
            </div>

            <div class="pref-row update-status-row">
              <div class="update-status-body">
                <template v-if="updaterStore.state.phase === 'checking'">
                  <div class="update-line">
                    <span class="update-pulse" />
                    <span>正在拉取最新 <code>update-manifest.json</code> …</span>
                  </div>
                </template>

                <template v-else-if="updaterStore.state.phase === 'up_to_date'">
                  <div class="update-line ok">
                    <Icon name="check" :size="13" />
                    <span>当前已安装最新版本（v{{ updaterStore.state.currentVersion }}）。</span>
                  </div>
                </template>

                <template v-else-if="updaterStore.state.phase === 'available'">
                  <div class="update-available-box">
                    <div class="update-available-head">
                      <span class="update-available-title tabular-nums">
                        发现新版本 v{{ updaterStore.state.availableVersion }}
                      </span>
                      <span v-if="updaterStore.state.assetSizeBytes" class="muted-text tabular-nums">
                        {{ formatBytes(updaterStore.state.assetSizeBytes) }}
                      </span>
                    </div>
                    <p v-if="updaterStore.state.releaseNotes" class="update-notes">
                      {{ updaterStore.state.releaseNotes }}
                    </p>
                    <div class="update-actions">
                      <button class="btn-primary" @click="triggerDownloadAndInstall">
                        {{ isMac ? '立即下载更新并重启' : '下载新版安装程序' }}
                      </button>
                      <button class="btn-quiet" @click="updaterStore.openReleasesPage()">
                        查看发布说明
                      </button>
                    </div>
                  </div>
                </template>

                <template v-else-if="updaterStore.state.phase === 'downloading'">
                  <div class="update-progress-wrap">
                    <div class="update-progress-head tabular-nums">
                      <span>正在下载更新包…</span>
                      <span>
                        {{ Math.round(updaterStore.state.downloadProgress * 100) }}%
                        <template v-if="updaterStore.state.totalBytes > 0">
                          （{{ formatBytes(updaterStore.state.downloadedBytes) }} /
                          {{ formatBytes(updaterStore.state.totalBytes) }}）
                        </template>
                      </span>
                    </div>
                    <div class="update-progress-track">
                      <div
                        class="update-progress-fill"
                        :style="{
                          width: `${Math.min(100, Math.max(2, Math.round(updaterStore.state.downloadProgress * 100)))}%`,
                        }"
                      />
                    </div>
                  </div>
                </template>

                <template v-else-if="updaterStore.state.phase === 'verifying'">
                  <div class="update-line">
                    <span class="update-pulse" />
                    <span>正在校验 SHA-256 完整性与代码签名…</span>
                  </div>
                </template>

                <template
                  v-else-if="
                    updaterStore.state.phase === 'ready_to_install' ||
                    updaterStore.state.phase === 'installing'
                  "
                >
                  <div class="update-line ok">
                    <span class="update-pulse" />
                    <span>校验通过，正在安全保存草稿并原子替换重启…</span>
                  </div>
                </template>

                <template v-else-if="updaterStore.state.phase === 'failed'">
                  <div class="update-line err">
                    <Icon name="warning" :size="13" />
                    <span>{{ updaterStore.state.errorMessage || '检查或安装更新失败，请稍后重试。' }}</span>
                  </div>
                </template>

                <template v-else>
                  <div class="muted-text tabular-nums">
                    <template v-if="updaterStore.state.lastCheckedAtMs">
                      上次检查：{{ formatCheckedTime(updaterStore.state.lastCheckedAtMs) }}
                    </template>
                    <template v-else>
                      通过 GitHub Releases 拉取签名校验后的更新包并自动替换重启；编辑与保存仍保持 100% 本地离线。
                    </template>
                  </div>
                </template>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">启动时自动检查更新</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.autoCheckUpdates"
                  class="native-switch"
                  :class="{ checked: s.autoCheckUpdates }"
                  @click="toggleAutoCheckUpdates"
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>
          </section>
          <p class="group-caption">
            更新源：{{ updaterStore.state.releasesUrl }}（仅校验 HTTPS GitHub 官方域名、SHA-256 与 macOS Bundle 代码签名，不上传任何本机文档或用户标识）。
          </p>

          <h2 class="group-heading">启动与工作区</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">启动行为</div>
              <div class="pref-control">
                <select
                  :value="s.startupBehavior"
                  @change="setStartupBehavior(($event.target as HTMLSelectElement).value as StartupBehavior)"
                >
                  <option value="restore_session">恢复上次会话与分栏布局</option>
                  <option value="new_blank_document">总是新建空白页（仍可从草稿列表恢复）</option>
                </select>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">工作区排除规则</div>
              <div class="pref-control" style="flex: 1; max-width: 420px">
                <input
                  v-model="excludeInput"
                  type="text"
                  style="flex: 1"
                  placeholder=".git, node_modules, target, dist, *.lock"
                  @keydown.enter.prevent="saveExcludePatterns"
                />
                <button class="btn-quiet" @click="saveExcludePatterns">保存</button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">应用私有数据目录</div>
              <div class="pref-control">
                <button class="btn-quiet" @click="ipc.revealInFileManager(settingsStore.env.appDataDir)">
                  在 {{ settingsStore.env.fileManagerName }} 中打开
                </button>
              </div>
            </div>
          </section>

          <h2 class="group-heading">离线英文拼写检查</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">启用拼写检查</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.spellCheckEnabled"
                  class="native-switch"
                  :class="{ checked: s.spellCheckEnabled }"
                  @click="settingsStore.updateSettings((d) => (d.spellCheckEnabled = !d.spellCheckEnabled))"
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">个人词典词条</div>
              <div class="pref-control">
                <input
                  v-model="dictWordInput"
                  type="text"
                  placeholder="输入专有英文词"
                  style="width: 160px"
                  @keydown.enter.prevent="addSpellWord"
                />
                <button class="btn-quiet" @click="addSpellWord">添加</button>
              </div>
            </div>

            <div v-if="s.spellUserDictionary.length" class="pref-row">
              <div class="word-chips">
                <span v-for="w in s.spellUserDictionary" :key="w" class="word-chip">
                  {{ w }}
                  <button class="chip-x" @click="removeSpellWord(w)">×</button>
                </span>
              </div>
            </div>
          </section>

          <h2 class="group-heading">自定义代码片段（离线补全）</h2>
          <section class="grouped-card elevated-card">
            <div class="snippet-form">
              <div class="snippet-row">
                <input v-model="newSnippetPrefix" type="text" placeholder="触发前缀（如 log）" />
                <select v-model="newSnippetLang">
                  <option value="*">全部语言 (*)</option>
                  <option v-for="lang in SUPPORTED_LANGUAGES" :key="lang.id" :value="lang.id">
                    {{ lang.label }}
                  </option>
                </select>
                <input v-model="newSnippetLabel" type="text" placeholder="说明（可选）" />
              </div>
              <textarea
                v-model="newSnippetBody"
                class="snippet-textarea"
                rows="3"
                placeholder="模板正文，支持 $1 / ${1:placeholder} 占位符"
              />
              <div class="snippet-actions">
                <button class="btn-primary" @click="addUserSnippet">添加片段</button>
              </div>
            </div>

            <div v-for="snip in s.userSnippets" :key="snip.id" class="pref-row">
              <div class="pref-label-sub">
                <kbd class="kbd-chip">{{ snip.prefix }}</kbd>
                <span>{{ snip.label }}</span>
                <span class="muted-text">({{ snip.language }})</span>
              </div>
              <button class="btn-quiet" @click="removeUserSnippet(snip.id)">删除</button>
            </div>
          </section>

          <h2 class="group-heading">语言服务支持程度说明</h2>
          <section class="grouped-card cap-table-wrap elevated-card">
            <table class="cap-table">
              <thead>
                <tr>
                  <th>语言</th>
                  <th>高亮</th>
                  <th>补全</th>
                  <th>定义</th>
                  <th>引用</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="cap in capabilities" :key="cap.languageId">
                  <td>{{ cap.label }}</td>
                  <td>{{ cap.highlight }}</td>
                  <td>{{ cap.completion }}</td>
                  <td>{{ cap.definition }}</td>
                  <td>{{ cap.references }}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </template>

        <!-- 3. 外观（浅深色、自然主题色板、自定义主题配色与按语法覆盖项） -->
        <template v-else-if="activeTab === 'appearance'">
          <h2 class="group-heading">浅深色主题</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">全局外观</div>
              <div class="pref-control">
                <SpringSegmentedControl
                  :model-value="s.appearance.globalTheme"
                  :options="GLOBAL_THEME_OPTIONS"
                  size="md"
                  @update:model-value="setGlobalTheme($event as ThemePreference)"
                />
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">纯文本场景外观</div>
              <div class="pref-control">
                <SpringSegmentedControl
                  :model-value="s.appearance.plainTextTheme"
                  :options="SCENE_THEME_OPTIONS"
                  size="sm"
                  @update:model-value="setPlainTheme($event as ThemeOverride)"
                />
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">代码场景外观</div>
              <div class="pref-control">
                <SpringSegmentedControl
                  :model-value="s.appearance.codeTheme"
                  :options="SCENE_THEME_OPTIONS"
                  size="sm"
                  @update:model-value="setCodeTheme($event as ThemeOverride)"
                />
              </div>
            </div>
          </section>

          <h2 class="group-heading">自然主题色板</h2>
          <div class="preset-grid" role="radiogroup" aria-label="自然主题色板">
            <button
              v-for="preset in THEME_PRESETS"
              :key="preset.id"
              type="button"
              role="radio"
              :aria-checked="currentThemePreset === preset.id"
              class="preset-card elevated-card"
              :class="{ active: currentThemePreset === preset.id, inactive: currentThemePreset !== preset.id }"
              @click="selectThemePreset(preset.id)"
            >
              <!-- 右上角醒目选中对勾角标（仅选中卡弹出） -->
              <Transition name="check-pop">
                <span
                  v-if="currentThemePreset === preset.id"
                  class="preset-corner-check"
                  aria-hidden="true"
                >
                  <Icon name="check" :size="15" />
                </span>
              </Transition>

              <!-- 真实迷你界面缩略图：白日 / 夜晚成对展示（顶栏胶囊 + 侧栏选中竖条 + 画布与卡片层次） -->
              <div class="preset-preview" aria-hidden="true">
                <div
                  class="preset-half preset-half-light"
                  :style="{ background: preset.light.canvas, color: preset.light.text }"
                >
                  <div class="mini-titlebar" :style="{ background: preset.light.titlebar }">
                    <span class="mini-dots">
                      <i class="dot-r" /><i class="dot-y" /><i class="dot-g" />
                    </span>
                    <span
                      class="mini-capsule"
                      :style="{
                        background: preset.light.elevated,
                        borderColor: 'rgba(15, 23, 42, 0.1)',
                      }"
                    />
                    <span class="mini-mode-tag">日</span>
                  </div>
                  <div class="mini-body">
                    <div class="mini-sidebar" :style="{ background: preset.light.sidebar }">
                      <span
                        class="mini-sb-row is-selected"
                        :style="{
                          background: `${preset.light.accent}1F`,
                          '--mini-accent': preset.light.accent,
                        }"
                      >
                        <i class="mini-sb-bar" :style="{ background: preset.light.accent }" />
                        <i class="mini-sb-text" :style="{ background: preset.light.accent }" />
                      </span>
                      <span class="mini-sb-row">
                        <i class="mini-sb-text muted" :style="{ background: preset.light.text }" />
                      </span>
                      <span class="mini-sb-row">
                        <i class="mini-sb-text short" :style="{ background: preset.light.text }" />
                      </span>
                    </div>
                    <div class="mini-canvas">
                      <div
                        class="mini-card"
                        :style="{
                          background: preset.light.elevated,
                          borderColor: 'rgba(15, 23, 42, 0.08)',
                        }"
                      >
                        <span class="mini-card-head">
                          <i class="mini-text-line heading" :style="{ background: preset.light.text }" />
                          <i class="mini-accent-dot" :style="{ background: preset.light.accent }" />
                        </span>
                        <span class="mini-text-line long" :style="{ background: preset.light.text }" />
                        <span class="mini-text-line mid" :style="{ background: preset.light.text }" />
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  class="preset-half preset-half-dark"
                  :style="{ background: preset.dark.canvas, color: preset.dark.text }"
                >
                  <div class="mini-titlebar" :style="{ background: preset.dark.titlebar }">
                    <span
                      class="mini-capsule"
                      :style="{
                        background: preset.dark.elevated,
                        borderColor: 'rgba(255, 255, 255, 0.12)',
                      }"
                    />
                    <span class="mini-mode-tag">夜</span>
                  </div>
                  <div class="mini-body">
                    <div class="mini-sidebar" :style="{ background: preset.dark.sidebar }">
                      <span
                        class="mini-sb-row is-selected"
                        :style="{
                          background: `${preset.dark.accent}24`,
                          '--mini-accent': preset.dark.accent,
                        }"
                      >
                        <i class="mini-sb-bar" :style="{ background: preset.dark.accent }" />
                        <i class="mini-sb-text" :style="{ background: preset.dark.accent }" />
                      </span>
                      <span class="mini-sb-row">
                        <i class="mini-sb-text muted" :style="{ background: preset.dark.text }" />
                      </span>
                      <span class="mini-sb-row">
                        <i class="mini-sb-text short" :style="{ background: preset.dark.text }" />
                      </span>
                    </div>
                    <div class="mini-canvas">
                      <div
                        class="mini-card"
                        :style="{
                          background: preset.dark.elevated,
                          borderColor: 'rgba(255, 255, 255, 0.09)',
                        }"
                      >
                        <span class="mini-card-head">
                          <i class="mini-text-line heading" :style="{ background: preset.dark.text }" />
                          <i class="mini-accent-dot" :style="{ background: preset.dark.accent }" />
                        </span>
                        <span class="mini-text-line long" :style="{ background: preset.dark.text }" />
                        <span class="mini-text-line mid" :style="{ background: preset.dark.text }" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="preset-meta">
                <div class="preset-meta-text">
                  <div class="preset-name-row">
                    <span class="preset-name">{{ preset.name }}</span>
                    <span class="preset-swatches" aria-hidden="true">
                      <i class="swatch-dot" :style="{ background: preset.light.accent }" />
                      <i class="swatch-dot" :style="{ background: preset.dark.accent }" />
                    </span>
                  </div>
                  <div class="preset-desc">{{ preset.description }}</div>
                </div>
              </div>
            </button>
          </div>
          <p class="group-caption">
            每组色板均提供白日 / 夜晚成对调校，点击即刻实时同步到主工作区与编辑器语法画布。
          </p>

          <h2 class="group-heading">自定义主题配色</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">主题强调色</div>
              <div class="pref-control">
                <input
                  type="color"
                  :value="s.customTheme.accent || (effectiveDark ? activePresetSpec.dark.accent : activePresetSpec.light.accent)"
                  @input="updateCustomColor('accent', ($event.target as HTMLInputElement).value)"
                />
                <span class="muted-text">{{
                  s.customTheme.accent || (currentThemePreset === 'classic' ? '默认家族蓝' : '跟随主题色板')
                }}</span>
              </div>
            </div>
            <div class="pref-row">
              <div class="pref-label">浅色编辑画布 / 文字</div>
              <div class="pref-control">
                <input
                  type="color"
                  title="浅色背景"
                  :value="s.customTheme.lightCanvas || activePresetSpec.light.canvas"
                  @input="updateCustomColor('lightCanvas', ($event.target as HTMLInputElement).value)"
                />
                <input
                  type="color"
                  title="浅色文字"
                  :value="s.customTheme.lightText || activePresetSpec.light.text"
                  @input="updateCustomColor('lightText', ($event.target as HTMLInputElement).value)"
                />
              </div>
            </div>
            <div class="pref-row">
              <div class="pref-label">深色编辑画布 / 文字</div>
              <div class="pref-control">
                <input
                  type="color"
                  title="深色背景"
                  :value="s.customTheme.darkCanvas || activePresetSpec.dark.canvas"
                  @input="updateCustomColor('darkCanvas', ($event.target as HTMLInputElement).value)"
                />
                <input
                  type="color"
                  title="深色文字"
                  :value="s.customTheme.darkText || activePresetSpec.dark.text"
                  @input="updateCustomColor('darkText', ($event.target as HTMLInputElement).value)"
                />
                <button class="btn-quiet" @click="resetCustomTheme">恢复默认配色</button>
              </div>
            </div>
          </section>

          <h2 class="group-heading">排版与编辑器</h2>
          <section class="grouped-card elevated-card">
            <div class="pref-row">
              <div class="pref-label">纯文本字号</div>
              <div class="pref-control">
                <input
                  type="number"
                  min="11"
                  max="36"
                  style="width: 74px"
                  :value="s.appearance.plainTextFontSize"
                  @change="
                    settingsStore.updateSettings(
                      (d) =>
                        (d.appearance.plainTextFontSize = Number(
                          ($event.target as HTMLInputElement).value,
                        )),
                    )
                  "
                />
                <span class="muted-text">px</span>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">代码字号</div>
              <div class="pref-control">
                <input
                  type="number"
                  min="10"
                  max="32"
                  style="width: 74px"
                  :value="s.appearance.codeFontSize"
                  @change="
                    settingsStore.updateSettings(
                      (d) =>
                        (d.appearance.codeFontSize = Number(
                          ($event.target as HTMLInputElement).value,
                        )),
                    )
                  "
                />
                <span class="muted-text">px</span>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">纯文本默认自动换行</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.appearance.plainTextWordWrap"
                  class="native-switch"
                  :class="{ checked: s.appearance.plainTextWordWrap }"
                  @click="
                    settingsStore.updateSettings(
                      (d) => (d.appearance.plainTextWordWrap = !d.appearance.plainTextWordWrap),
                    )
                  "
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">代码默认显示行号</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.appearance.codeLineNumbers"
                  class="native-switch"
                  :class="{ checked: s.appearance.codeLineNumbers }"
                  @click="
                    settingsStore.updateSettings(
                      (d) => (d.appearance.codeLineNumbers = !d.appearance.codeLineNumbers),
                    )
                  "
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">代码默认显示缩略图</div>
              <div class="pref-control">
                <button
                  role="switch"
                  :aria-checked="s.appearance.codeMinimap"
                  class="native-switch"
                  :class="{ checked: s.appearance.codeMinimap }"
                  @click="
                    settingsStore.updateSettings(
                      (d) => (d.appearance.codeMinimap = !d.appearance.codeMinimap),
                    )
                  "
                >
                  <span class="native-switch-thumb" />
                </button>
              </div>
            </div>

            <div class="pref-row">
              <div class="pref-label">恢复外观默认</div>
              <div class="pref-control">
                <button class="btn-quiet" @click="resetAppearance">重置全部外观项</button>
              </div>
            </div>
          </section>

          <template v-if="languageOverrideEntries.length">
            <h2 class="group-heading">已记住的语法级覆盖项</h2>
            <section class="grouped-card elevated-card">
              <div v-for="[langId, ov] in languageOverrideEntries" :key="langId" class="pref-row">
                <div class="pref-label">
                  <span>{{ getLanguageLabel(langId) }}</span>
                  <span class="muted-text">
                    {{
                      [
                        ov.wordWrap != null ? `换行:${ov.wordWrap ? '开' : '关'}` : '',
                        ov.lineNumbers != null ? `行号:${ov.lineNumbers ? '开' : '关'}` : '',
                        ov.minimap != null ? `缩略图:${ov.minimap ? '开' : '关'}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    }}
                  </span>
                </div>
                <button class="btn-quiet" @click="removeLanguageOverride(langId)">清除覆盖</button>
              </div>
            </section>
          </template>
        </template>

        <!-- 4. 快捷键（支持实时按键录制、自定义覆写与单项/全部重置） -->
        <template v-else>
          <div class="keymap-header-row">
            <h2 class="group-heading" style="margin: 0">
              快捷键自定义（{{ isMac ? 'macOS · 点击“改键”后按下组合键' : 'Windows · 点击“改键”后按下组合键' }}）
            </h2>
            <button
              v-if="Object.keys(s.keymapOverrides).length > 0"
              class="btn-quiet"
              @click="resetAllShortcuts"
            >
              全部恢复默认
            </button>
          </div>
          <section class="grouped-card elevated-card" style="margin-top: 8px">
            <div v-for="item in filteredShortcuts" :key="item.id" class="pref-row">
              <div class="pref-label">
                <span>{{ item.label }}</span>
                <span v-if="item.customized" class="custom-key-note">已自定义</span>
              </div>
              <div class="pref-control">
                <kbd v-if="recordingCommandId !== item.id" class="kbd-chip tabular-nums">{{ item.keys }}</kbd>
                <span v-else class="recording-chip">请按下新组合键（Esc 取消）…</span>
                <button
                  class="btn-quiet"
                  @click="recordingCommandId = recordingCommandId === item.id ? null : item.id"
                >
                  {{ recordingCommandId === item.id ? '取消' : '改键' }}
                </button>
                <button
                  v-if="item.customized"
                  class="btn-quiet"
                  @click="resetSingleShortcut(item.id)"
                >
                  重置
                </button>
              </div>
            </div>
          </section>
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.settings-shell {
  display: flex;
  width: 100%;
  height: 100%;
  background-color: var(--bg-settings-pane, var(--bg-canvas));
  background-image: var(--workspace-backdrop);
}

.settings-sidebar {
  width: 218px;
  flex-shrink: 0;
  border-top: none;
  border-bottom: none;
  border-left: none;
  border-right: var(--glass-sidebar-border-width, 1px) solid var(--glass-sidebar-border, var(--border-hairline));
  border-radius: 0;
  box-shadow:
    inset -1px 0 0 var(--glass-sidebar-rim, var(--glass-sidebar-highlight)),
    inset 0 1px 0 var(--glass-sidebar-highlight);
  display: flex;
  flex-direction: column;
  padding: 0 12px 16px;
  z-index: 15;
}

.sidebar-top-space {
  height: var(--titlebar-height);
  flex-shrink: 0;
}

.sidebar-search {
  margin-bottom: 10px;
}

.sidebar-search input {
  width: 100%;
  height: 28px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
}

.settings-nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 11px 8px 13px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-body, 13px);
  font-weight: 500;
  color: var(--text-primary);
  text-align: left;
  transition: background-color 120ms ease, color 120ms ease, transform 120ms var(--ease-apple-out);
}

.nav-item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: var(--selection-indicator-width, 3px);
  border-radius: var(--selection-indicator-radius, 2px);
  background: var(--selection-indicator, var(--accent));
  opacity: 0;
  transform: scaleY(0.4);
  transition: opacity 140ms var(--ease-apple-out), transform 180ms var(--ease-apple-out);
}

.nav-item:hover {
  background: var(--bg-hover);
}

.nav-item:active {
  transform: scale(0.98);
}

/* 统一侧栏选中态：强调色 12% 底 + 强调色文字 + 左侧 3px 竖条 */
.nav-item.active {
  background: var(--selection-bg, var(--accent-soft));
  color: var(--selection-fg, var(--accent));
  font-weight: 600;
}

.nav-item.active::before {
  opacity: 1;
  transform: scaleY(1);
}

.settings-main {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 顶栏覆盖于滚动区之上，卡片滚动穿过顶栏下方提供真实液态玻璃「可透之物」 */
.settings-header {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--titlebar-height);
  padding: 0 24px;
  background-color: var(--bg-titlebar-glass, var(--bg-titlebar));
  backdrop-filter: var(--glass-capsule-filter);
  -webkit-backdrop-filter: var(--glass-capsule-filter);
  border-bottom: 1px solid var(--border-hairline);
  z-index: 20;
}

.settings-title {
  margin: 0;
  font-size: var(--font-size-title, 15px);
  font-weight: 600;
  color: var(--text-primary);
}

.settings-banner {
  position: relative;
  z-index: 15;
  margin: calc(var(--titlebar-height) + 10px) 24px -10px;
  padding: 7px 12px;
  border-radius: var(--radius-item, 8px);
  font-size: var(--font-size-caption, 11px);
  background: var(--accent-soft);
  color: var(--accent);
}

.settings-banner.error {
  background: var(--danger-soft);
  color: var(--danger);
}

.settings-scroll {
  flex: 1;
  overflow-y: auto;
  padding: calc(var(--titlebar-height) + 18px) 24px 28px;
}

.group-heading {
  margin: 0 0 8px 4px;
  font-size: var(--font-size-body, 13px);
  font-weight: 600;
  color: var(--text-primary);
}

.group-heading:not(:first-child) {
  margin-top: 22px;
}

.keymap-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.grouped-card {
  border-radius: var(--radius-panel, 12px);
  overflow: hidden;
}

.preset-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.preset-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 8px;
  border: 2px solid transparent;
  box-shadow: inset 0 0 0 1px var(--border-hairline);
  border-radius: var(--radius-panel, 12px);
  text-align: left;
  transition:
    border-color 160ms var(--ease-apple-out),
    box-shadow 180ms var(--ease-apple-out),
    opacity 180ms var(--ease-apple-out),
    filter 180ms var(--ease-apple-out),
    transform 140ms var(--ease-apple-out);
}

/* 未选中卡适度降对比度与饱和度，使当前生效色板一眼可辨，hover 柔和回升 */
.preset-card.inactive {
  opacity: 0.72;
  filter: saturate(0.76);
}

.preset-card.inactive:hover,
.preset-card.inactive:focus-visible {
  opacity: 0.94;
  filter: saturate(0.96);
  box-shadow: inset 0 0 0 1px var(--border-control);
}

.preset-card:active {
  transform: scale(0.985);
}

/* 选中卡：2px 强调色描边 + 轻柔光晕 + 右上角醒目放大对勾角标 */
.preset-card.active {
  opacity: 1;
  filter: none;
  border-color: var(--accent);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight),
    0 0 0 2px var(--accent-soft),
    0 8px 22px color-mix(in srgb, var(--accent) 18%, transparent);
}

.preset-card.active .preset-name {
  color: var(--accent);
}

.preset-corner-check {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-pill, 999px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent);
  color: var(--text-on-accent);
  box-shadow:
    0 0 0 2px var(--bg-elevated),
    0 3px 10px color-mix(in srgb, var(--accent) 38%, rgba(0, 0, 0, 0.25));
  pointer-events: none;
}

.preset-preview {
  display: grid;
  grid-template-columns: 1fr 1fr;
  height: 92px;
  border-radius: var(--radius-item, 8px);
  overflow: hidden;
  border: 1px solid var(--border-hairline);
}

.preset-half {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.preset-half-light {
  border-right: 1px solid rgba(128, 138, 152, 0.22);
}

.mini-titlebar {
  height: 18px;
  padding: 0 5px;
  display: flex;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid rgba(128, 138, 152, 0.14);
}

.mini-dots {
  display: inline-flex;
  gap: 2.5px;
  flex-shrink: 0;
}

.mini-dots i {
  display: block;
  width: 4px;
  height: 4px;
  border-radius: 50%;
}

.mini-dots .dot-r {
  background: #ff5f56;
  opacity: 0.78;
}

.mini-dots .dot-y {
  background: #ffbd2e;
  opacity: 0.78;
}

.mini-dots .dot-g {
  background: #27c93f;
  opacity: 0.78;
}

.mini-capsule {
  height: 9px;
  width: 34px;
  margin: 0 auto;
  border-radius: var(--radius-pill, 999px);
  border: 1px solid transparent;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.mini-mode-tag {
  font-size: 9px;
  font-weight: 600;
  opacity: 0.56;
  flex-shrink: 0;
}

.mini-body {
  flex: 1;
  display: flex;
  gap: 4px;
  padding: 4px;
  min-height: 0;
}

.mini-sidebar {
  width: 33%;
  padding: 4px 3px;
  border-radius: 5px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  border: 1px solid rgba(128, 138, 152, 0.14);
}

.mini-sb-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 3px;
  height: 9px;
  padding: 0 3px;
  border-radius: 3px;
}

.mini-sb-bar {
  display: block;
  width: 2px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

.mini-sb-text {
  display: block;
  height: 3px;
  width: 72%;
  border-radius: 2px;
  opacity: 0.85;
}

.mini-sb-text.muted {
  width: 68%;
  opacity: 0.24;
}

.mini-sb-text.short {
  width: 48%;
  opacity: 0.18;
}

.mini-canvas {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 1px;
}

.mini-card {
  flex: 1;
  border-radius: 5px;
  border: 1px solid transparent;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}

.mini-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 1px;
}

.mini-text-line {
  display: block;
  height: 3.5px;
  border-radius: 2px;
  opacity: 0.36;
}

.mini-text-line.heading {
  width: 48%;
  height: 4px;
  opacity: 0.68;
}

.mini-text-line.long {
  width: 88%;
}

.mini-text-line.mid {
  width: 62%;
  opacity: 0.22;
}

.mini-accent-dot {
  display: block;
  width: 12px;
  height: 4px;
  border-radius: var(--radius-pill, 999px);
  flex-shrink: 0;
}

.preset-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 3px 2px;
}

.preset-meta-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.preset-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.preset-name {
  font-size: var(--font-size-body, 13px);
  font-weight: 600;
  color: var(--text-primary);
}

.preset-swatches {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.swatch-dot {
  display: block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  border: 1px solid rgba(128, 138, 152, 0.25);
}

.preset-desc {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.check-pop-enter-active {
  transition:
    opacity 160ms var(--ease-apple-out),
    transform 280ms cubic-bezier(0.22, 1.48, 0.36, 1);
}

.check-pop-leave-active {
  transition: opacity 100ms ease-in, transform 120ms ease-in;
}

.check-pop-enter-from,
.check-pop-leave-to {
  opacity: 0;
  transform: scale(0.45);
}

@media (max-width: 560px) {
  .preset-grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .nav-item,
  .nav-item::before,
  .preset-card,
  .check-pop-enter-active,
  .check-pop-leave-active {
    transition: none;
  }
  .nav-item:active,
  .preset-card:active {
    transform: none;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .settings-header {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background-color: var(--bg-titlebar);
  }
}

.pref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 44px;
  padding: 8px 14px;
}

.pref-row + .pref-row {
  border-top: 1px solid var(--border-hairline);
}

.pref-label {
  font-size: 13px;
  color: var(--text-primary);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pref-label-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12.5px;
}

.pref-control {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.folder-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-primary);
}

.accent-icon {
  color: var(--accent);
  flex-shrink: 0;
}

.group-caption {
  margin: 7px 4px 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-muted);
}

.inline-switch-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.disclosure-wrap {
  margin-top: 14px;
}

.disclosure-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.disclosure-toggle:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.preview-path {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
  word-break: break-all;
}

.warn-caption {
  color: var(--warning);
}

.status-inline-note {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
}

.status-inline-note.is-ok {
  color: var(--success);
  font-weight: 500;
}

.count-inline,
.version-inline {
  font-size: var(--font-size-caption, 11px);
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.custom-key-note {
  font-size: var(--font-size-caption, 11px);
  color: var(--accent);
  font-weight: 500;
}

.muted-text {
  font-size: 12px;
  color: var(--text-muted);
}

.muted-path {
  font-size: 11px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.word-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.word-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-badge);
  font-size: 12px;
}

.chip-x {
  color: var(--text-muted);
  font-size: 13px;
}

.snippet-form {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.snippet-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
}

.snippet-textarea {
  width: 100%;
  background: var(--bg-control);
  border: 1px solid var(--border-control);
  border-radius: var(--radius-sm);
  padding: 7px 9px;
  font-family: var(--font-mono);
  font-size: 12px;
  resize: vertical;
}

.snippet-actions {
  display: flex;
  justify-content: flex-end;
}

.cap-table-wrap {
  overflow-x: auto;
}

.cap-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.cap-table th,
.cap-table td {
  padding: 7px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border-hairline);
}

.cap-table th {
  font-weight: 600;
  color: var(--text-secondary);
  background: var(--bg-statusbar);
}

.import-preview-card {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-panel, 12px);
  border-color: var(--accent);
}

.preview-title {
  font-size: 12.5px;
  font-weight: 600;
  margin-bottom: 8px;
}

.preview-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 150px;
  overflow-y: auto;
}

.preview-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
}

.missing-tag {
  margin-left: auto;
  font-size: 11px;
  color: var(--warning);
}

.preview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

.kbd-chip {
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 5px;
  background: var(--bg-badge);
  color: var(--text-primary);
}

.recording-chip {
  font-size: 11.5px;
  padding: 2px 9px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}

.nav-update-dot {
  margin-left: auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
}

.nav-item.active .nav-update-dot {
  background: var(--accent);
}

.update-status-row {
  align-items: flex-start;
}

.update-status-body {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.update-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--font-size-body, 13px);
  color: var(--text-primary);
}

.update-line.ok {
  color: var(--success);
}

.update-line.err {
  color: var(--danger);
  align-items: flex-start;
  line-height: 1.5;
}

.update-pulse {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
  animation: update-pulse-glow 1.2s ease-in-out infinite;
}

@keyframes update-pulse-glow {
  0%,
  100% {
    opacity: 0.45;
    transform: scale(0.88);
  }
  50% {
    opacity: 1;
    transform: scale(1.08);
  }
}

.update-available-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.update-available-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.update-available-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
}

.update-notes {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-secondary);
  white-space: pre-wrap;
}

.update-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.update-progress-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.update-progress-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
}

.update-progress-track {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--bg-badge);
  overflow: hidden;
}

.update-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--accent);
  transition: width 140ms var(--ease-apple-out);
}

@media (prefers-reduced-motion: reduce) {
  .update-pulse {
    animation: none;
  }

  .update-progress-fill {
    transition: none;
  }
}
</style>
