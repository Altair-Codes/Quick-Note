import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { ipc } from '../ipc/bridge'
import { isPlainTextLanguage } from '../editor/languages'
import { DEFAULT_THEME_PRESET_ID, isValidThemePresetId } from '../styles/themes'
import type {
  AppEnvironmentInfo,
  AppSettings,
  LanguageViewOverride,
  ThemeOverride,
  ThemePreference,
  ThemePresetId,
} from '../types/models'

export function createDefaultSettings(): AppSettings {
  return {
    schemaVersion: 2,
    defaultSaveDir: null,
    firstSaveMode: 'save_panel',
    alwaysShowSavePanel: false,
    legacyFirstSaveMode: null,
    savePanelUpgradeNoticePending: false,
    namingRule: 'timestamp',
    namingPrefix: '随记',
    namingDateFormat: '%Y-%m-%d %H-%M-%S',
    defaultFormatId: 'plaintext',
    defaultExtension: 'txt',
    defaultEncoding: 'utf8',
    defaultLineEnding: 'lf',
    keepDrafts: true,
    autoSaveBoundFiles: { mode: 'off' },
    startupBehavior: 'restore_session',
    appearance: {
      globalTheme: 'system',
      themePreset: DEFAULT_THEME_PRESET_ID,
      plainTextTheme: 'inherit',
      codeTheme: 'inherit',
      plainTextFontSize: 16,
      codeFontSize: 14,
      lineHeight: 1.7,
      plainTextWordWrap: true,
      plainTextLineNumbers: false,
      plainTextMinimap: false,
      codeWordWrap: false,
      codeLineNumbers: true,
      codeMinimap: false,
      tabSize: 2,
      languageOverrides: {},
    },
    quickExtensions: {
      showFavoriteFolders: false,
      importedFavorites: [],
      localFavorites: [],
      lastImportedAt: null,
    },
    keymapOverrides: {},
    sidebarUserPreference: null,
    sidebarWidth: 224,
    recentFiles: [],
    recentFolders: [],
    customTheme: {
      accent: null,
      lightCanvas: null,
      darkCanvas: null,
      lightText: null,
      darkText: null,
    },
    excludePatterns: ['.git', 'node_modules', 'target', 'dist', '__pycache__', '.DS_Store', 'Thumbs.db'],
    spellCheckEnabled: false,
    spellUserDictionary: [],
    userSnippets: [],
    autoCheckUpdates: true,
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const env = ref<AppEnvironmentInfo>({
    appName: 'QuickNote',
    displayNameZh: '快捷笔记',
    version: '0.1.11',
    platform: navigator.platform.toLowerCase().includes('mac') ? 'macos' : 'windows',
    fileManagerName: navigator.platform.toLowerCase().includes('mac') ? 'Finder' : '资源管理器',
    documentsDir: '',
    systemDefaultSaveDir: '',
    appDataDir: '',
  })

  const settings = ref<AppSettings>(createDefaultSettings())
  const systemDark = ref<boolean>(
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  )
  const loaded = ref(false)
  let unlistenSettings: UnlistenFn | null = null

  const isMac = computed(() => env.value.platform === 'macos')

  const effectiveDefaultSaveDir = computed(() => {
    const custom = settings.value.defaultSaveDir?.trim()
    return custom && custom.length > 0 ? custom : env.value.systemDefaultSaveDir
  })

  const effectiveDefaultSaveDirName = computed(() => {
    const full = effectiveDefaultSaveDir.value
    if (!full) return '随手笔记'
    const normalized = full.replace(/[\\/]+$/, '')
    const parts = normalized.split(/[/\\]/)
    return parts[parts.length - 1] || full
  })

  function resolveEffectiveDark(languageId: string): boolean {
    const app = settings.value.appearance
    const override: ThemeOverride = isPlainTextLanguage(languageId)
      ? app.plainTextTheme
      : app.codeTheme

    if (override === 'dark') return true
    if (override === 'light') return false

    const globalPref: ThemePreference = app.globalTheme
    if (globalPref === 'dark') return true
    if (globalPref === 'light') return false
    return systemDark.value
  }

  function applyCustomThemeCss(isDark: boolean): void {
    const rootStyle = document.documentElement.style
    const ct = settings.value.customTheme
    if (!ct) return

    if (ct.accent && /^#[0-9a-fA-F]{6}$/.test(ct.accent)) {
      rootStyle.setProperty('--accent', ct.accent)
      rootStyle.setProperty('--accent-hover', ct.accent)
      rootStyle.setProperty('--accent-soft', `${ct.accent}28`)
    } else {
      rootStyle.removeProperty('--accent')
      rootStyle.removeProperty('--accent-hover')
      rootStyle.removeProperty('--accent-soft')
    }

    const canvas = isDark ? ct.darkCanvas : ct.lightCanvas
    if (canvas && /^#[0-9a-fA-F]{6}$/.test(canvas)) {
      rootStyle.setProperty('--bg-canvas', canvas)
    } else {
      rootStyle.removeProperty('--bg-canvas')
    }

    const text = isDark ? ct.darkText : ct.lightText
    if (text && /^#[0-9a-fA-F]{6}$/.test(text)) {
      rootStyle.setProperty('--text-primary', text)
    } else {
      rootStyle.removeProperty('--text-primary')
    }
  }

  function resolveViewOptionsForLanguage(languageId: string) {
    const app = settings.value.appearance
    const isPlain = isPlainTextLanguage(languageId)
    const ov = app.languageOverrides[languageId]

    return {
      wordWrap: ov?.wordWrap ?? (isPlain ? app.plainTextWordWrap : app.codeWordWrap),
      lineNumbers: ov?.lineNumbers ?? (isPlain ? app.plainTextLineNumbers : app.codeLineNumbers),
      minimap: ov?.minimap ?? (isPlain ? app.plainTextMinimap : app.codeMinimap),
      tabSize: ov?.tabSize ?? app.tabSize,
      fontSize: isPlain ? app.plainTextFontSize : app.codeFontSize,
      lineHeight: app.lineHeight,
      isPlainText: isPlain,
    }
  }

  function mergeWithDefaults(persisted?: Partial<AppSettings> | null): AppSettings {
    const defaults = createDefaultSettings()
    if (!persisted) return defaults
    const mergedAppearance = {
      ...defaults.appearance,
      ...(persisted.appearance ?? {}),
    }
    if (!isValidThemePresetId(mergedAppearance.themePreset)) {
      mergedAppearance.themePreset = DEFAULT_THEME_PRESET_ID
    }
    return {
      ...defaults,
      ...persisted,
      appearance: mergedAppearance,
      quickExtensions: {
        ...defaults.quickExtensions,
        ...(persisted.quickExtensions ?? {}),
      },
      customTheme: {
        ...defaults.customTheme,
        ...(persisted.customTheme ?? {}),
      },
    }
  }

  async function init(): Promise<void> {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      systemDark.value = mq.matches
      mq.addEventListener('change', (ev) => {
        systemDark.value = ev.matches
      })
    }

    try {
      const [appInfo, persisted] = await Promise.all([ipc.getAppInfo(), ipc.loadSettings()])
      env.value = appInfo
      settings.value = mergeWithDefaults(persisted)
    } catch (err) {
      console.error('初始化应用设置失败:', err)
    } finally {
      loaded.value = true
    }

    if (!unlistenSettings) {
      unlistenSettings = await listen<AppSettings>('frostnote:settings-changed', (ev) => {
        settings.value = mergeWithDefaults(ev.payload)
      })
    }
  }

  async function updateSettings(mutator: (draft: AppSettings) => void): Promise<void> {
    const clone: AppSettings = JSON.parse(JSON.stringify(settings.value))
    mutator(clone)
    const saved = await ipc.saveSettings(clone)
    settings.value = mergeWithDefaults(saved)
  }

  async function toggleDayNightTheme(currentLanguageId: string): Promise<'light' | 'dark'> {
    const currentlyDark = resolveEffectiveDark(currentLanguageId)
    const nextTheme: 'light' | 'dark' = currentlyDark ? 'light' : 'dark'
    const isPlain = isPlainTextLanguage(currentLanguageId)

    await updateSettings((draft) => {
      draft.appearance.globalTheme = nextTheme
      if (isPlain) {
        if (draft.appearance.plainTextTheme !== 'inherit' && draft.appearance.plainTextTheme !== nextTheme) {
          draft.appearance.plainTextTheme = 'inherit'
        }
      } else if (draft.appearance.codeTheme !== 'inherit' && draft.appearance.codeTheme !== nextTheme) {
        draft.appearance.codeTheme = 'inherit'
      }
    })

    return nextTheme
  }

  async function resetThemeToSystem(): Promise<void> {
    await updateSettings((draft) => {
      draft.appearance.globalTheme = 'system'
      draft.appearance.plainTextTheme = 'inherit'
      draft.appearance.codeTheme = 'inherit'
    })
  }

  async function setThemePreset(preset: ThemePresetId): Promise<void> {
    const safePreset = isValidThemePresetId(preset) ? preset : DEFAULT_THEME_PRESET_ID
    await updateSettings((draft) => {
      draft.appearance.themePreset = safePreset
    })
  }

  async function updateLanguageOverride(
    languageId: string,
    patch: Partial<LanguageViewOverride>,
  ): Promise<void> {
    await updateSettings((draft) => {
      const prev = draft.appearance.languageOverrides[languageId] ?? {}
      draft.appearance.languageOverrides[languageId] = { ...prev, ...patch }
    })
  }

  async function addWordToSpellDictionary(word: string): Promise<void> {
    const w = word.trim()
    if (!w) return
    await updateSettings((draft) => {
      if (!draft.spellUserDictionary.some((x) => x.toLowerCase() === w.toLowerCase())) {
        draft.spellUserDictionary.push(w)
      }
    })
  }

  async function recordRecentFile(path: string): Promise<void> {
    if (!path) return
    await updateSettings((draft) => {
      draft.recentFiles = [path, ...draft.recentFiles.filter((p) => p !== path)].slice(0, 30)
    })
  }

  async function recordRecentFolder(path: string): Promise<void> {
    if (!path) return
    await updateSettings((draft) => {
      draft.recentFolders = [path, ...draft.recentFolders.filter((p) => p !== path)].slice(0, 12)
    })
  }

  function dispose(): void {
    if (unlistenSettings) {
      unlistenSettings()
      unlistenSettings = null
    }
  }

  return {
    env,
    settings,
    systemDark,
    loaded,
    isMac,
    effectiveDefaultSaveDir,
    effectiveDefaultSaveDirName,
    resolveEffectiveDark,
    applyCustomThemeCss,
    resolveViewOptionsForLanguage,
    init,
    updateSettings,
    toggleDayNightTheme,
    resetThemeToSystem,
    setThemePreset,
    updateLanguageOverride,
    addWordToSpellDictionary,
    recordRecentFile,
    recordRecentFolder,
    dispose,
  }
})
