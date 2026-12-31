import type { ThemePresetId } from '../types/models'

export interface ThemePresetPalette {
  canvas: string
  surface: string
  sidebar: string
  titlebar: string
  accent: string
  accentHover: string
  text: string
  textSecondary: string
  muted: string
}

export interface ThemePresetSpec {
  id: ThemePresetId
  name: string
  description: string
  light: ThemePresetPalette
  dark: ThemePresetPalette
}

export const DEFAULT_THEME_PRESET_ID: ThemePresetId = 'classic'

export const THEME_PRESETS: readonly ThemePresetSpec[] = [
  {
    id: 'classic',
    name: '经典极简',
    description: '纯净白日纸感与深邃炭灰夜晚，默认苹果工作台基调',
    light: {
      canvas: '#FFFFFF',
      surface: '#F3F4F6',
      sidebar: '#F4F5F8',
      titlebar: '#F7F8FA',
      accent: '#007AFF',
      accentHover: '#0066D6',
      text: '#1D1D1F',
      textSecondary: '#5A616C',
      muted: '#868D98',
    },
    dark: {
      canvas: '#181A1E',
      surface: '#22252C',
      sidebar: '#1E2026',
      titlebar: '#202228',
      accent: '#4DA3FF',
      accentHover: '#6BB3FF',
      text: '#E7EAF0',
      textSecondary: '#A1A8B5',
      muted: '#757C8A',
    },
  },
  {
    id: 'paper-basalt',
    name: '暖纸玄武',
    description: '护眼暖白桦木纸面与温润玄武深夜，适合长文阅读写作',
    light: {
      canvas: '#FAF8F2',
      surface: '#EFEADC',
      sidebar: '#F3EFE4',
      titlebar: '#F6F2E8',
      accent: '#7A5D0F',
      accentHover: '#644C0C',
      text: '#23211B',
      textSecondary: '#5D584B',
      muted: '#8A8374',
    },
    dark: {
      canvas: '#15171A',
      surface: '#1F2328',
      sidebar: '#1B1E23',
      titlebar: '#1C2025',
      accent: '#F0915A',
      accentHover: '#F5A576',
      text: '#E8EAED',
      textSecondary: '#A3A8B0',
      muted: '#777D87',
    },
  },
  {
    id: 'moss-pine',
    name: '青苔松夜',
    description: '季风青苔笔记绿与松林静谧深夜，适合日常记录与开发',
    light: {
      canvas: '#F3F6EE',
      surface: '#E4EBDA',
      sidebar: '#EAF0E2',
      titlebar: '#EDF2E6',
      accent: '#386C2E',
      accentHover: '#2C5724',
      text: '#1C2B1A',
      textSecondary: '#4D614A',
      muted: '#788C75',
    },
    dark: {
      canvas: '#0E1714',
      surface: '#172420',
      sidebar: '#131F1B',
      titlebar: '#14201C',
      accent: '#5FC79A',
      accentHover: '#77D4AC',
      text: '#E3EEE8',
      textSecondary: '#98B0A4',
      muted: '#6C8478',
    },
  },
  {
    id: 'glacier-tide',
    name: '冰岩深潮',
    description: '清透冰岩浅蓝与深海暗潮蓝调，冷静克制的专注氛围',
    light: {
      canvas: '#F2F6F9',
      surface: '#E1EAF0',
      sidebar: '#E8F0F5',
      titlebar: '#ECF3F7',
      accent: '#1F6F8B',
      accentHover: '#175A72',
      text: '#142A36',
      textSecondary: '#496372',
      muted: '#768E9C',
    },
    dark: {
      canvas: '#0B1622',
      surface: '#132434',
      sidebar: '#101E2C',
      titlebar: '#11202F',
      accent: '#4FB3D9',
      accentHover: '#6BC2E2',
      text: '#E2EDF4',
      textSecondary: '#94AEC1',
      muted: '#698397',
    },
  },
] as const

const PRESET_MAP = new Map<string, ThemePresetSpec>(
  THEME_PRESETS.map((preset) => [preset.id, preset]),
)

export function isValidThemePresetId(id: unknown): id is ThemePresetId {
  return typeof id === 'string' && PRESET_MAP.has(id)
}

export function getThemePreset(id?: string | null): ThemePresetSpec {
  if (id && PRESET_MAP.has(id)) {
    return PRESET_MAP.get(id)!
  }
  return THEME_PRESETS[0]
}
