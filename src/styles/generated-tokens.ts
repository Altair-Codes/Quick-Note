// =============================================================================
// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY
// Source: design-tokens/design-tokens.json
// Generator: python3 scripts/generate_design_tokens.py
// =============================================================================

export type GeneratedThemePresetId = 'classic' | 'paper-basalt' | 'moss-pine' | 'glacier-tide'
export type GeneratedThemeMode = 'light' | 'dark'
export type GeneratedGlassTier = 'capsule' | 'sidebar' | 'popover'
export type GeneratedSpringPresetName = 'snappy' | 'gentle' | 'bouncy'
export type GeneratedSemanticTone = 'success' | 'warning' | 'danger' | 'info'

export interface GeneratedSemanticColor {
  readonly fg: string
  readonly bg: string
  readonly bgOpacity: number
  readonly border: string
}

export interface GeneratedSemanticPalette {
  readonly success: GeneratedSemanticColor
  readonly warning: GeneratedSemanticColor
  readonly danger: GeneratedSemanticColor
  readonly info: GeneratedSemanticColor
}

export interface GeneratedGlassSurfaceTokens {
  readonly bg: string
  readonly solidBg: string
  readonly innerBorderWidth: number
  readonly border: string
  readonly solidBorder: string
  readonly highContrastBorder: string
  readonly highlight: string
  readonly rimHighlight: string
  readonly sheen: string
  readonly shadow: string
  readonly backdropFilter: string
}

export interface GeneratedGlassTriad {
  readonly capsule: GeneratedGlassSurfaceTokens
  readonly sidebar: GeneratedGlassSurfaceTokens
  readonly popover: GeneratedGlassSurfaceTokens
}

export interface GeneratedIslandTokens {
  readonly bg: string
  readonly solidBg: string
  readonly border: string
  readonly highlight: string
  readonly text: string
  readonly shadow: string
}

export interface GeneratedModePalette {
  readonly canvas: string
  readonly surface: string
  readonly elevated: string
  readonly sidebar: string
  readonly titlebar: string
  readonly statusbar: string
  readonly control: string
  readonly accent: string
  readonly accentHover: string
  readonly onAccent: string
  readonly text: string
  readonly textSecondary: string
  readonly muted: string
  readonly ambientPrimary: string
  readonly ambientSecondary: string
  readonly ambientOpacityPrimary: number
  readonly ambientOpacitySecondary: number
  readonly workspaceBackdrop: string
  readonly borderHairline: string
  readonly borderControl: string
  readonly borderPopover: string
  readonly hover: string
  readonly selectedNeutral: string
  readonly activeTab: string
  readonly badgeNeutralBg: string
  readonly selectionBg: string
  readonly selectionFg: string
  readonly selectionIndicator: string
  readonly scrollbarTrack: string
  readonly scrollbarThumb: string
  readonly scrollbarThumbHover: string
  readonly semantic: GeneratedSemanticPalette
  readonly glass: GeneratedGlassTriad
  readonly island: GeneratedIslandTokens
  readonly shadow: {
    readonly popover: string
    readonly dialog: string
  }
}

export interface GeneratedThemePreset {
  readonly id: GeneratedThemePresetId
  readonly name: string
  readonly englishName: string
  readonly description: string
  readonly light: GeneratedModePalette
  readonly dark: GeneratedModePalette
}

export interface GeneratedGlassTierMeta {
  readonly role: string
  readonly blurPx: number
  readonly saturatePercent: number
  readonly innerBorderWidth: number
  readonly backdropFilter: string
  readonly lightTintOpacity: number
  readonly darkTintOpacity: number
  readonly lightRimHighlightOpacity: number
  readonly darkRimHighlightOpacity: number
}

export interface GeneratedSpringPreset {
  readonly usage: string
  readonly duration: number
  readonly bounce: number
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
}

export const GENERATED_TOKEN_VERSION = "2.1.0" as const
export const GENERATED_DEFAULT_PRESET_ID: GeneratedThemePresetId = "classic"

export const GENERATED_THEME_PRESETS: readonly GeneratedThemePreset[] = [
  {
    "id": "classic",
    "name": "经典极简",
    "englishName": "Classic Minimal",
    "description": "克制白日柔灰纸面与两档分层炭灰夜晚，配 Quick 家族专属青蓝",
    "light": {
      "canvas": "#F5F5F7",
      "surface": "#EAECEF",
      "elevated": "#FFFFFF",
      "sidebar": "#ECEEF2",
      "titlebar": "#F1F3F6",
      "statusbar": "#F0F2F5",
      "control": "#FFFFFF",
      "accent": "#066698",
      "accentHover": "#05537C",
      "onAccent": "#FFFFFF",
      "text": "#1D1D1F",
      "textSecondary": "#525864",
      "muted": "#616875",
      "ambientPrimary": "#066698",
      "ambientSecondary": "#2F8FA3",
      "ambientOpacityPrimary": 0.11,
      "ambientOpacitySecondary": 0.08,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(6, 102, 152, 0.11) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(47, 143, 163, 0.08) 0%, transparent 52%), linear-gradient(155deg, #E7ECF1 0%, #ECF0F3 52%, #F5F5F7 100%)",
      "borderHairline": "rgba(15, 23, 42, 0.08)",
      "borderControl": "rgba(15, 23, 42, 0.145)",
      "borderPopover": "rgba(15, 23, 42, 0.12)",
      "hover": "rgba(15, 23, 42, 0.055)",
      "selectedNeutral": "rgba(15, 23, 42, 0.085)",
      "activeTab": "rgba(255, 255, 255, 0.92)",
      "badgeNeutralBg": "rgba(15, 23, 42, 0.065)",
      "selectionBg": "rgba(6, 102, 152, 0.12)",
      "selectionFg": "#066698",
      "selectionIndicator": "#066698",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(15, 23, 42, 0.16)",
      "scrollbarThumbHover": "rgba(15, 23, 42, 0.28)",
      "semantic": {
        "success": {
          "fg": "#15663E",
          "bg": "rgba(21, 102, 62, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(21, 102, 62, 0.24)"
        },
        "warning": {
          "fg": "#8A4F04",
          "bg": "rgba(138, 79, 4, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(138, 79, 4, 0.24)"
        },
        "danger": {
          "fg": "#B82531",
          "bg": "rgba(184, 37, 49, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(184, 37, 49, 0.24)"
        },
        "info": {
          "fg": "#066698",
          "bg": "rgba(6, 102, 152, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(6, 102, 152, 0.24)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(255, 255, 255, 0.62)",
          "solidBg": "#FFFFFF",
          "innerBorderWidth": 1,
          "border": "rgba(15, 23, 42, 0.13)",
          "solidBorder": "rgba(15, 23, 42, 0.18)",
          "highContrastBorder": "rgba(15, 23, 42, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.56)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.68) 0%, rgba(255, 255, 255, 0.13) 46%, rgba(15, 23, 42, 0.025) 100%)",
          "shadow": "0 2px 10px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.045)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(236, 238, 242, 0.74)",
          "solidBg": "#ECEEF2",
          "innerBorderWidth": 1,
          "border": "rgba(15, 23, 42, 0.137)",
          "solidBorder": "rgba(15, 23, 42, 0.16)",
          "highContrastBorder": "rgba(15, 23, 42, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.52)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.11) 46%, rgba(15, 23, 42, 0.03) 100%)",
          "shadow": "0 12px 32px rgba(15, 23, 42, 0.1), 0 2px 8px rgba(15, 23, 42, 0.05)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(255, 255, 255, 0.88)",
          "solidBg": "#FFFFFF",
          "innerBorderWidth": 1,
          "border": "rgba(15, 23, 42, 0.12)",
          "solidBorder": "rgba(15, 23, 42, 0.2)",
          "highContrastBorder": "rgba(15, 23, 42, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.92)",
          "rimHighlight": "rgba(255, 255, 255, 0.42)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0.06) 46%, rgba(15, 23, 42, 0.02) 100%)",
          "shadow": "0 16px 40px rgba(15, 23, 42, 0.14), 0 3px 10px rgba(15, 23, 42, 0.06)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(23, 26, 33, 0.9)",
        "solidBg": "#171A21",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.22)",
        "text": "#F5F7FA",
        "shadow": "0 14px 36px rgba(15, 23, 42, 0.28), 0 3px 10px rgba(15, 23, 42, 0.16)"
      },
      "shadow": {
        "popover": "0 14px 36px rgba(15, 23, 42, 0.13), 0 2px 8px rgba(15, 23, 42, 0.06)",
        "dialog": "0 22px 54px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08)"
      }
    },
    "dark": {
      "canvas": "#121418",
      "surface": "#1C1F26",
      "elevated": "#252932",
      "sidebar": "#1D2129",
      "titlebar": "#1A1E26",
      "statusbar": "#161920",
      "control": "#252932",
      "accent": "#4DC4F0",
      "accentHover": "#6DD0F5",
      "onAccent": "#07141D",
      "text": "#E8ECF2",
      "textSecondary": "#A1A9B8",
      "muted": "#8790A1",
      "ambientPrimary": "#4DC4F0",
      "ambientSecondary": "#2B7A9E",
      "ambientOpacityPrimary": 0.13,
      "ambientOpacitySecondary": 0.1,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(77, 196, 240, 0.13) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(43, 122, 158, 0.1) 0%, transparent 52%), linear-gradient(155deg, #17242B 0%, #141A20 52%, #121418 100%)",
      "borderHairline": "rgba(255, 255, 255, 0.085)",
      "borderControl": "rgba(255, 255, 255, 0.155)",
      "borderPopover": "rgba(255, 255, 255, 0.14)",
      "hover": "rgba(255, 255, 255, 0.07)",
      "selectedNeutral": "rgba(255, 255, 255, 0.11)",
      "activeTab": "rgba(255, 255, 255, 0.11)",
      "badgeNeutralBg": "rgba(255, 255, 255, 0.1)",
      "selectionBg": "rgba(77, 196, 240, 0.12)",
      "selectionFg": "#4DC4F0",
      "selectionIndicator": "#4DC4F0",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(255, 255, 255, 0.18)",
      "scrollbarThumbHover": "rgba(255, 255, 255, 0.32)",
      "semantic": {
        "success": {
          "fg": "#58D69B",
          "bg": "rgba(88, 214, 155, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(88, 214, 155, 0.28)"
        },
        "warning": {
          "fg": "#F3B958",
          "bg": "rgba(243, 185, 88, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(243, 185, 88, 0.28)"
        },
        "danger": {
          "fg": "#FC8B94",
          "bg": "rgba(252, 139, 148, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(252, 139, 148, 0.28)"
        },
        "info": {
          "fg": "#4DC4F0",
          "bg": "rgba(77, 196, 240, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(77, 196, 240, 0.28)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(37, 41, 50, 0.6)",
          "solidBg": "#252932",
          "innerBorderWidth": 1,
          "border": "rgba(255, 255, 255, 0.156)",
          "solidBorder": "rgba(255, 255, 255, 0.2)",
          "highContrastBorder": "rgba(255, 255, 255, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.28)",
          "rimHighlight": "rgba(255, 255, 255, 0.17)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(0, 0, 0, 0.14) 100%)",
          "shadow": "0 3px 12px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.24)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(29, 33, 41, 0.74)",
          "solidBg": "#1D2129",
          "innerBorderWidth": 1,
          "border": "rgba(255, 255, 255, 0.15)",
          "solidBorder": "rgba(255, 255, 255, 0.18)",
          "highContrastBorder": "rgba(255, 255, 255, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.24)",
          "rimHighlight": "rgba(255, 255, 255, 0.15)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.03) 46%, rgba(0, 0, 0, 0.15) 100%)",
          "shadow": "0 16px 40px rgba(0, 0, 0, 0.44), 0 3px 10px rgba(0, 0, 0, 0.26)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(37, 41, 50, 0.88)",
          "solidBg": "#252932",
          "innerBorderWidth": 1,
          "border": "rgba(255, 255, 255, 0.14)",
          "solidBorder": "rgba(255, 255, 255, 0.24)",
          "highContrastBorder": "rgba(255, 255, 255, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.22)",
          "rimHighlight": "rgba(255, 255, 255, 0.12)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 46%, rgba(0, 0, 0, 0.16) 100%)",
          "shadow": "0 20px 52px rgba(0, 0, 0, 0.56), 0 4px 12px rgba(0, 0, 0, 0.32)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(26, 30, 38, 0.92)",
        "solidBg": "#1A1E26",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.24)",
        "text": "#F2F5FA",
        "shadow": "0 16px 42px rgba(0, 0, 0, 0.56), 0 3px 10px rgba(0, 0, 0, 0.34)"
      },
      "shadow": {
        "popover": "0 16px 40px rgba(0, 0, 0, 0.52), 0 3px 10px rgba(0, 0, 0, 0.3)",
        "dialog": "0 24px 60px rgba(0, 0, 0, 0.6), 0 4px 14px rgba(0, 0, 0, 0.36)"
      }
    }
  },
  {
    "id": "paper-basalt",
    "name": "暖纸玄武",
    "englishName": "Paper & Basalt",
    "description": "护眼暖白桦木纸面与温润玄武深夜，适合长文阅读与沉浸写作",
    "light": {
      "canvas": "#FAF8F2",
      "surface": "#EFEADC",
      "elevated": "#FFFDF8",
      "sidebar": "#F3EFE4",
      "titlebar": "#F6F2E8",
      "statusbar": "#F4EFE4",
      "control": "#FFFDF8",
      "accent": "#7A5D0F",
      "accentHover": "#634B0B",
      "onAccent": "#FFFFFF",
      "text": "#23211B",
      "textSecondary": "#575245",
      "muted": "#6B6455",
      "ambientPrimary": "#8E6B18",
      "ambientSecondary": "#B07B4B",
      "ambientOpacityPrimary": 0.11,
      "ambientOpacitySecondary": 0.08,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(142, 107, 24, 0.11) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(176, 123, 75, 0.08) 0%, transparent 52%), linear-gradient(155deg, #F4F0E5 0%, #F7F2EA 52%, #FAF8F2 100%)",
      "borderHairline": "rgba(35, 33, 27, 0.08)",
      "borderControl": "rgba(35, 33, 27, 0.145)",
      "borderPopover": "rgba(35, 33, 27, 0.12)",
      "hover": "rgba(35, 33, 27, 0.055)",
      "selectedNeutral": "rgba(35, 33, 27, 0.085)",
      "activeTab": "rgba(255, 253, 248, 0.92)",
      "badgeNeutralBg": "rgba(35, 33, 27, 0.065)",
      "selectionBg": "rgba(122, 93, 15, 0.12)",
      "selectionFg": "#7A5D0F",
      "selectionIndicator": "#7A5D0F",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(35, 33, 27, 0.16)",
      "scrollbarThumbHover": "rgba(35, 33, 27, 0.28)",
      "semantic": {
        "success": {
          "fg": "#386332",
          "bg": "rgba(56, 99, 50, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(56, 99, 50, 0.24)"
        },
        "warning": {
          "fg": "#8E4B11",
          "bg": "rgba(142, 75, 17, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(142, 75, 17, 0.24)"
        },
        "danger": {
          "fg": "#A63229",
          "bg": "rgba(166, 50, 41, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(166, 50, 41, 0.24)"
        },
        "info": {
          "fg": "#285F73",
          "bg": "rgba(40, 95, 115, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(40, 95, 115, 0.24)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(255, 253, 248, 0.62)",
          "solidBg": "#FFFDF8",
          "innerBorderWidth": 1,
          "border": "rgba(35, 33, 27, 0.13)",
          "solidBorder": "rgba(35, 33, 27, 0.18)",
          "highContrastBorder": "rgba(35, 33, 27, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.56)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.68) 0%, rgba(255, 255, 255, 0.13) 46%, rgba(35, 33, 27, 0.025) 100%)",
          "shadow": "0 2px 10px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.045)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(243, 239, 228, 0.74)",
          "solidBg": "#F3EFE4",
          "innerBorderWidth": 1,
          "border": "rgba(35, 33, 27, 0.137)",
          "solidBorder": "rgba(35, 33, 27, 0.16)",
          "highContrastBorder": "rgba(35, 33, 27, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.52)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.11) 46%, rgba(35, 33, 27, 0.03) 100%)",
          "shadow": "0 12px 32px rgba(15, 23, 42, 0.1), 0 2px 8px rgba(15, 23, 42, 0.05)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(255, 253, 248, 0.88)",
          "solidBg": "#FFFDF8",
          "innerBorderWidth": 1,
          "border": "rgba(35, 33, 27, 0.12)",
          "solidBorder": "rgba(35, 33, 27, 0.2)",
          "highContrastBorder": "rgba(35, 33, 27, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.92)",
          "rimHighlight": "rgba(255, 255, 255, 0.42)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0.06) 46%, rgba(35, 33, 27, 0.02) 100%)",
          "shadow": "0 16px 40px rgba(15, 23, 42, 0.14), 0 3px 10px rgba(15, 23, 42, 0.06)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(29, 27, 23, 0.9)",
        "solidBg": "#1D1B17",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.22)",
        "text": "#FBF8F1",
        "shadow": "0 14px 36px rgba(15, 23, 42, 0.28), 0 3px 10px rgba(15, 23, 42, 0.16)"
      },
      "shadow": {
        "popover": "0 14px 36px rgba(15, 23, 42, 0.13), 0 2px 8px rgba(15, 23, 42, 0.06)",
        "dialog": "0 22px 54px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08)"
      }
    },
    "dark": {
      "canvas": "#121417",
      "surface": "#1B1F24",
      "elevated": "#242930",
      "sidebar": "#171A1F",
      "titlebar": "#16191E",
      "statusbar": "#15181C",
      "control": "#242930",
      "accent": "#F0915A",
      "accentHover": "#F5A576",
      "onAccent": "#1A120D",
      "text": "#E8EAED",
      "textSecondary": "#A5AAB2",
      "muted": "#8A909A",
      "ambientPrimary": "#F0915A",
      "ambientSecondary": "#9E6A4E",
      "ambientOpacityPrimary": 0.13,
      "ambientOpacitySecondary": 0.09,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(240, 145, 90, 0.13) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(158, 106, 78, 0.09) 0%, transparent 52%), linear-gradient(155deg, #261F1D 0%, #1A191A 52%, #121417 100%)",
      "borderHairline": "rgba(232, 234, 237, 0.085)",
      "borderControl": "rgba(232, 234, 237, 0.155)",
      "borderPopover": "rgba(232, 234, 237, 0.14)",
      "hover": "rgba(232, 234, 237, 0.07)",
      "selectedNeutral": "rgba(232, 234, 237, 0.11)",
      "activeTab": "rgba(255, 255, 255, 0.11)",
      "badgeNeutralBg": "rgba(232, 234, 237, 0.1)",
      "selectionBg": "rgba(240, 145, 90, 0.12)",
      "selectionFg": "#F0915A",
      "selectionIndicator": "#F0915A",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(232, 234, 237, 0.18)",
      "scrollbarThumbHover": "rgba(232, 234, 237, 0.32)",
      "semantic": {
        "success": {
          "fg": "#82CE8E",
          "bg": "rgba(130, 206, 142, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(130, 206, 142, 0.28)"
        },
        "warning": {
          "fg": "#EEBC6F",
          "bg": "rgba(238, 188, 111, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(238, 188, 111, 0.28)"
        },
        "danger": {
          "fg": "#F5948B",
          "bg": "rgba(245, 148, 139, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(245, 148, 139, 0.28)"
        },
        "info": {
          "fg": "#80C0DC",
          "bg": "rgba(128, 192, 220, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(128, 192, 220, 0.28)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(36, 41, 48, 0.6)",
          "solidBg": "#242930",
          "innerBorderWidth": 1,
          "border": "rgba(232, 234, 237, 0.156)",
          "solidBorder": "rgba(232, 234, 237, 0.2)",
          "highContrastBorder": "rgba(232, 234, 237, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.28)",
          "rimHighlight": "rgba(255, 255, 255, 0.17)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(0, 0, 0, 0.14) 100%)",
          "shadow": "0 3px 12px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.24)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(23, 26, 31, 0.74)",
          "solidBg": "#171A1F",
          "innerBorderWidth": 1,
          "border": "rgba(232, 234, 237, 0.15)",
          "solidBorder": "rgba(232, 234, 237, 0.18)",
          "highContrastBorder": "rgba(232, 234, 237, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.24)",
          "rimHighlight": "rgba(255, 255, 255, 0.15)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.03) 46%, rgba(0, 0, 0, 0.15) 100%)",
          "shadow": "0 16px 40px rgba(0, 0, 0, 0.44), 0 3px 10px rgba(0, 0, 0, 0.26)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(36, 41, 48, 0.88)",
          "solidBg": "#242930",
          "innerBorderWidth": 1,
          "border": "rgba(232, 234, 237, 0.14)",
          "solidBorder": "rgba(232, 234, 237, 0.24)",
          "highContrastBorder": "rgba(232, 234, 237, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.22)",
          "rimHighlight": "rgba(255, 255, 255, 0.12)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 46%, rgba(0, 0, 0, 0.16) 100%)",
          "shadow": "0 20px 52px rgba(0, 0, 0, 0.56), 0 4px 12px rgba(0, 0, 0, 0.32)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(28, 31, 36, 0.92)",
        "solidBg": "#1C1F24",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.24)",
        "text": "#F5F2EC",
        "shadow": "0 16px 42px rgba(0, 0, 0, 0.56), 0 3px 10px rgba(0, 0, 0, 0.34)"
      },
      "shadow": {
        "popover": "0 16px 40px rgba(0, 0, 0, 0.52), 0 3px 10px rgba(0, 0, 0, 0.3)",
        "dialog": "0 24px 60px rgba(0, 0, 0, 0.6), 0 4px 14px rgba(0, 0, 0, 0.36)"
      }
    }
  },
  {
    "id": "moss-pine",
    "name": "青苔松夜",
    "englishName": "Moss & Pine",
    "description": "季风青苔笔记绿与松林静谧深夜，适合日常记录与代码开发",
    "light": {
      "canvas": "#F3F6EE",
      "surface": "#E4EBDA",
      "elevated": "#FAFDF7",
      "sidebar": "#EAF0E2",
      "titlebar": "#EDF2E6",
      "statusbar": "#EBF0E3",
      "control": "#FAFDF7",
      "accent": "#34672B",
      "accentHover": "#285221",
      "onAccent": "#FFFFFF",
      "text": "#1C2B1A",
      "textSecondary": "#485C45",
      "muted": "#5A6E57",
      "ambientPrimary": "#34672B",
      "ambientSecondary": "#3E7A66",
      "ambientOpacityPrimary": 0.11,
      "ambientOpacitySecondary": 0.08,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(52, 103, 43, 0.11) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(62, 122, 102, 0.08) 0%, transparent 52%), linear-gradient(155deg, #E8EDE2 0%, #EBF0E8 52%, #F3F6EE 100%)",
      "borderHairline": "rgba(28, 43, 26, 0.08)",
      "borderControl": "rgba(28, 43, 26, 0.145)",
      "borderPopover": "rgba(28, 43, 26, 0.12)",
      "hover": "rgba(28, 43, 26, 0.055)",
      "selectedNeutral": "rgba(28, 43, 26, 0.085)",
      "activeTab": "rgba(250, 253, 247, 0.92)",
      "badgeNeutralBg": "rgba(28, 43, 26, 0.065)",
      "selectionBg": "rgba(52, 103, 43, 0.12)",
      "selectionFg": "#34672B",
      "selectionIndicator": "#34672B",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(28, 43, 26, 0.16)",
      "scrollbarThumbHover": "rgba(28, 43, 26, 0.28)",
      "semantic": {
        "success": {
          "fg": "#266134",
          "bg": "rgba(38, 97, 52, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(38, 97, 52, 0.24)"
        },
        "warning": {
          "fg": "#83510C",
          "bg": "rgba(131, 81, 12, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(131, 81, 12, 0.24)"
        },
        "danger": {
          "fg": "#A82E38",
          "bg": "rgba(168, 46, 56, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(168, 46, 56, 0.24)"
        },
        "info": {
          "fg": "#1E606B",
          "bg": "rgba(30, 96, 107, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(30, 96, 107, 0.24)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(250, 253, 247, 0.62)",
          "solidBg": "#FAFDF7",
          "innerBorderWidth": 1,
          "border": "rgba(28, 43, 26, 0.13)",
          "solidBorder": "rgba(28, 43, 26, 0.18)",
          "highContrastBorder": "rgba(28, 43, 26, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.56)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.68) 0%, rgba(255, 255, 255, 0.13) 46%, rgba(28, 43, 26, 0.025) 100%)",
          "shadow": "0 2px 10px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.045)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(234, 240, 226, 0.74)",
          "solidBg": "#EAF0E2",
          "innerBorderWidth": 1,
          "border": "rgba(28, 43, 26, 0.137)",
          "solidBorder": "rgba(28, 43, 26, 0.16)",
          "highContrastBorder": "rgba(28, 43, 26, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.52)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.11) 46%, rgba(28, 43, 26, 0.03) 100%)",
          "shadow": "0 12px 32px rgba(15, 23, 42, 0.1), 0 2px 8px rgba(15, 23, 42, 0.05)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(250, 253, 247, 0.88)",
          "solidBg": "#FAFDF7",
          "innerBorderWidth": 1,
          "border": "rgba(28, 43, 26, 0.12)",
          "solidBorder": "rgba(28, 43, 26, 0.2)",
          "highContrastBorder": "rgba(28, 43, 26, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.92)",
          "rimHighlight": "rgba(255, 255, 255, 0.42)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0.06) 46%, rgba(28, 43, 26, 0.02) 100%)",
          "shadow": "0 16px 40px rgba(15, 23, 42, 0.14), 0 3px 10px rgba(15, 23, 42, 0.06)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(21, 33, 24, 0.9)",
        "solidBg": "#152118",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.22)",
        "text": "#F2F8F3",
        "shadow": "0 14px 36px rgba(15, 23, 42, 0.28), 0 3px 10px rgba(15, 23, 42, 0.16)"
      },
      "shadow": {
        "popover": "0 14px 36px rgba(15, 23, 42, 0.13), 0 2px 8px rgba(15, 23, 42, 0.06)",
        "dialog": "0 22px 54px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08)"
      }
    },
    "dark": {
      "canvas": "#0C1411",
      "surface": "#15221D",
      "elevated": "#1F302A",
      "sidebar": "#111C18",
      "titlebar": "#101A16",
      "statusbar": "#0F1915",
      "control": "#1F302A",
      "accent": "#5FC79A",
      "accentHover": "#77D4AC",
      "onAccent": "#081711",
      "text": "#E3EEE8",
      "textSecondary": "#9BB3A7",
      "muted": "#809A8D",
      "ambientPrimary": "#5FC79A",
      "ambientSecondary": "#2D7A6E",
      "ambientOpacityPrimary": 0.13,
      "ambientOpacitySecondary": 0.1,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(95, 199, 154, 0.13) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(45, 122, 110, 0.1) 0%, transparent 52%), linear-gradient(155deg, #13241D 0%, #0E1A17 52%, #0C1411 100%)",
      "borderHairline": "rgba(227, 238, 232, 0.085)",
      "borderControl": "rgba(227, 238, 232, 0.155)",
      "borderPopover": "rgba(227, 238, 232, 0.14)",
      "hover": "rgba(227, 238, 232, 0.07)",
      "selectedNeutral": "rgba(227, 238, 232, 0.11)",
      "activeTab": "rgba(255, 255, 255, 0.11)",
      "badgeNeutralBg": "rgba(227, 238, 232, 0.1)",
      "selectionBg": "rgba(95, 199, 154, 0.12)",
      "selectionFg": "#5FC79A",
      "selectionIndicator": "#5FC79A",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(227, 238, 232, 0.18)",
      "scrollbarThumbHover": "rgba(227, 238, 232, 0.32)",
      "semantic": {
        "success": {
          "fg": "#65CCA0",
          "bg": "rgba(101, 204, 160, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(101, 204, 160, 0.28)"
        },
        "warning": {
          "fg": "#EEBE66",
          "bg": "rgba(238, 190, 102, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(238, 190, 102, 0.28)"
        },
        "danger": {
          "fg": "#F78E96",
          "bg": "rgba(247, 142, 150, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(247, 142, 150, 0.28)"
        },
        "info": {
          "fg": "#70C9D5",
          "bg": "rgba(112, 201, 213, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(112, 201, 213, 0.28)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(31, 48, 42, 0.6)",
          "solidBg": "#1F302A",
          "innerBorderWidth": 1,
          "border": "rgba(227, 238, 232, 0.156)",
          "solidBorder": "rgba(227, 238, 232, 0.2)",
          "highContrastBorder": "rgba(227, 238, 232, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.28)",
          "rimHighlight": "rgba(255, 255, 255, 0.17)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(0, 0, 0, 0.14) 100%)",
          "shadow": "0 3px 12px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.24)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(17, 28, 24, 0.74)",
          "solidBg": "#111C18",
          "innerBorderWidth": 1,
          "border": "rgba(227, 238, 232, 0.15)",
          "solidBorder": "rgba(227, 238, 232, 0.18)",
          "highContrastBorder": "rgba(227, 238, 232, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.24)",
          "rimHighlight": "rgba(255, 255, 255, 0.15)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.03) 46%, rgba(0, 0, 0, 0.15) 100%)",
          "shadow": "0 16px 40px rgba(0, 0, 0, 0.44), 0 3px 10px rgba(0, 0, 0, 0.26)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(31, 48, 42, 0.88)",
          "solidBg": "#1F302A",
          "innerBorderWidth": 1,
          "border": "rgba(227, 238, 232, 0.14)",
          "solidBorder": "rgba(227, 238, 232, 0.24)",
          "highContrastBorder": "rgba(227, 238, 232, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.22)",
          "rimHighlight": "rgba(255, 255, 255, 0.12)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 46%, rgba(0, 0, 0, 0.16) 100%)",
          "shadow": "0 20px 52px rgba(0, 0, 0, 0.56), 0 4px 12px rgba(0, 0, 0, 0.32)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(21, 34, 29, 0.92)",
        "solidBg": "#15221D",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.24)",
        "text": "#EDF7F2",
        "shadow": "0 16px 42px rgba(0, 0, 0, 0.56), 0 3px 10px rgba(0, 0, 0, 0.34)"
      },
      "shadow": {
        "popover": "0 16px 40px rgba(0, 0, 0, 0.52), 0 3px 10px rgba(0, 0, 0, 0.3)",
        "dialog": "0 24px 60px rgba(0, 0, 0, 0.6), 0 4px 14px rgba(0, 0, 0, 0.36)"
      }
    }
  },
  {
    "id": "glacier-tide",
    "name": "冰岩深潮",
    "englishName": "Glacier & Tide",
    "description": "清透冰岩浅蓝与深海暗潮蓝调，冷静克制的专注工具台",
    "light": {
      "canvas": "#F2F6F9",
      "surface": "#E1EAF0",
      "elevated": "#FAFDFF",
      "sidebar": "#E8F0F5",
      "titlebar": "#ECF3F7",
      "statusbar": "#E9F1F6",
      "control": "#FAFDFF",
      "accent": "#1A6580",
      "accentHover": "#135066",
      "onAccent": "#FFFFFF",
      "text": "#142A36",
      "textSecondary": "#435D6C",
      "muted": "#506978",
      "ambientPrimary": "#1A6580",
      "ambientSecondary": "#367F88",
      "ambientOpacityPrimary": 0.11,
      "ambientOpacitySecondary": 0.08,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(26, 101, 128, 0.11) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(54, 127, 136, 0.08) 0%, transparent 52%), linear-gradient(155deg, #E5EDF2 0%, #EAF1F4 52%, #F2F6F9 100%)",
      "borderHairline": "rgba(20, 42, 54, 0.08)",
      "borderControl": "rgba(20, 42, 54, 0.145)",
      "borderPopover": "rgba(20, 42, 54, 0.12)",
      "hover": "rgba(20, 42, 54, 0.055)",
      "selectedNeutral": "rgba(20, 42, 54, 0.085)",
      "activeTab": "rgba(250, 253, 255, 0.92)",
      "badgeNeutralBg": "rgba(20, 42, 54, 0.065)",
      "selectionBg": "rgba(26, 101, 128, 0.12)",
      "selectionFg": "#1A6580",
      "selectionIndicator": "#1A6580",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(20, 42, 54, 0.16)",
      "scrollbarThumbHover": "rgba(20, 42, 54, 0.28)",
      "semantic": {
        "success": {
          "fg": "#186650",
          "bg": "rgba(24, 102, 80, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(24, 102, 80, 0.24)"
        },
        "warning": {
          "fg": "#894F09",
          "bg": "rgba(137, 79, 9, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(137, 79, 9, 0.24)"
        },
        "danger": {
          "fg": "#B0283D",
          "bg": "rgba(176, 40, 61, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(176, 40, 61, 0.24)"
        },
        "info": {
          "fg": "#1A6580",
          "bg": "rgba(26, 101, 128, 0.12)",
          "bgOpacity": 0.12,
          "border": "rgba(26, 101, 128, 0.24)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(250, 253, 255, 0.62)",
          "solidBg": "#FAFDFF",
          "innerBorderWidth": 1,
          "border": "rgba(20, 42, 54, 0.13)",
          "solidBorder": "rgba(20, 42, 54, 0.18)",
          "highContrastBorder": "rgba(20, 42, 54, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.56)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.68) 0%, rgba(255, 255, 255, 0.13) 46%, rgba(20, 42, 54, 0.025) 100%)",
          "shadow": "0 2px 10px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.045)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(232, 240, 245, 0.74)",
          "solidBg": "#E8F0F5",
          "innerBorderWidth": 1,
          "border": "rgba(20, 42, 54, 0.137)",
          "solidBorder": "rgba(20, 42, 54, 0.16)",
          "highContrastBorder": "rgba(20, 42, 54, 0.35)",
          "highlight": "rgba(255, 255, 255, 1)",
          "rimHighlight": "rgba(255, 255, 255, 0.52)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.11) 46%, rgba(20, 42, 54, 0.03) 100%)",
          "shadow": "0 12px 32px rgba(15, 23, 42, 0.1), 0 2px 8px rgba(15, 23, 42, 0.05)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(250, 253, 255, 0.88)",
          "solidBg": "#FAFDFF",
          "innerBorderWidth": 1,
          "border": "rgba(20, 42, 54, 0.12)",
          "solidBorder": "rgba(20, 42, 54, 0.2)",
          "highContrastBorder": "rgba(20, 42, 54, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.92)",
          "rimHighlight": "rgba(255, 255, 255, 0.42)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0.06) 46%, rgba(20, 42, 54, 0.02) 100%)",
          "shadow": "0 16px 40px rgba(15, 23, 42, 0.14), 0 3px 10px rgba(15, 23, 42, 0.06)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(17, 32, 43, 0.9)",
        "solidBg": "#11202B",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.22)",
        "text": "#F0F7FC",
        "shadow": "0 14px 36px rgba(15, 23, 42, 0.28), 0 3px 10px rgba(15, 23, 42, 0.16)"
      },
      "shadow": {
        "popover": "0 14px 36px rgba(15, 23, 42, 0.13), 0 2px 8px rgba(15, 23, 42, 0.06)",
        "dialog": "0 22px 54px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08)"
      }
    },
    "dark": {
      "canvas": "#0A141E",
      "surface": "#132232",
      "elevated": "#1D3146",
      "sidebar": "#0F1C2A",
      "titlebar": "#0E1A27",
      "statusbar": "#0D1824",
      "control": "#1D3146",
      "accent": "#5BC0E3",
      "accentHover": "#78CEEB",
      "onAccent": "#07141E",
      "text": "#E2EDF4",
      "textSecondary": "#98B2C5",
      "muted": "#7E9AB0",
      "ambientPrimary": "#5BC0E3",
      "ambientSecondary": "#2A6B8F",
      "ambientOpacityPrimary": 0.13,
      "ambientOpacitySecondary": 0.1,
      "workspaceBackdrop": "radial-gradient(circle at 14% 12%, rgba(91, 192, 227, 0.13) 0%, transparent 48%), radial-gradient(circle at 86% 84%, rgba(42, 107, 143, 0.1) 0%, transparent 52%), linear-gradient(155deg, #112330 0%, #0C1925 52%, #0A141E 100%)",
      "borderHairline": "rgba(226, 237, 244, 0.085)",
      "borderControl": "rgba(226, 237, 244, 0.155)",
      "borderPopover": "rgba(226, 237, 244, 0.14)",
      "hover": "rgba(226, 237, 244, 0.07)",
      "selectedNeutral": "rgba(226, 237, 244, 0.11)",
      "activeTab": "rgba(255, 255, 255, 0.11)",
      "badgeNeutralBg": "rgba(226, 237, 244, 0.1)",
      "selectionBg": "rgba(91, 192, 227, 0.12)",
      "selectionFg": "#5BC0E3",
      "selectionIndicator": "#5BC0E3",
      "scrollbarTrack": "transparent",
      "scrollbarThumb": "rgba(226, 237, 244, 0.18)",
      "scrollbarThumbHover": "rgba(226, 237, 244, 0.32)",
      "semantic": {
        "success": {
          "fg": "#5FD2AF",
          "bg": "rgba(95, 210, 175, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(95, 210, 175, 0.28)"
        },
        "warning": {
          "fg": "#F2C268",
          "bg": "rgba(242, 194, 104, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(242, 194, 104, 0.28)"
        },
        "danger": {
          "fg": "#FA909E",
          "bg": "rgba(250, 144, 158, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(250, 144, 158, 0.28)"
        },
        "info": {
          "fg": "#5BC0E3",
          "bg": "rgba(91, 192, 227, 0.14)",
          "bgOpacity": 0.14,
          "border": "rgba(91, 192, 227, 0.28)"
        }
      },
      "glass": {
        "capsule": {
          "bg": "rgba(29, 49, 70, 0.6)",
          "solidBg": "#1D3146",
          "innerBorderWidth": 1,
          "border": "rgba(226, 237, 244, 0.156)",
          "solidBorder": "rgba(226, 237, 244, 0.2)",
          "highContrastBorder": "rgba(226, 237, 244, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.28)",
          "rimHighlight": "rgba(255, 255, 255, 0.17)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(0, 0, 0, 0.14) 100%)",
          "shadow": "0 3px 12px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.24)",
          "backdropFilter": "blur(18px) saturate(180%)"
        },
        "sidebar": {
          "bg": "rgba(15, 28, 42, 0.74)",
          "solidBg": "#0F1C2A",
          "innerBorderWidth": 1,
          "border": "rgba(226, 237, 244, 0.15)",
          "solidBorder": "rgba(226, 237, 244, 0.18)",
          "highContrastBorder": "rgba(226, 237, 244, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.24)",
          "rimHighlight": "rgba(255, 255, 255, 0.15)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0.03) 46%, rgba(0, 0, 0, 0.15) 100%)",
          "shadow": "0 16px 40px rgba(0, 0, 0, 0.44), 0 3px 10px rgba(0, 0, 0, 0.26)",
          "backdropFilter": "blur(26px) saturate(185%)"
        },
        "popover": {
          "bg": "rgba(29, 49, 70, 0.88)",
          "solidBg": "#1D3146",
          "innerBorderWidth": 1,
          "border": "rgba(226, 237, 244, 0.14)",
          "solidBorder": "rgba(226, 237, 244, 0.24)",
          "highContrastBorder": "rgba(226, 237, 244, 0.35)",
          "highlight": "rgba(255, 255, 255, 0.22)",
          "rimHighlight": "rgba(255, 255, 255, 0.12)",
          "sheen": "linear-gradient(160deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 46%, rgba(0, 0, 0, 0.16) 100%)",
          "shadow": "0 20px 52px rgba(0, 0, 0, 0.56), 0 4px 12px rgba(0, 0, 0, 0.32)",
          "backdropFilter": "blur(34px) saturate(195%)"
        }
      },
      "island": {
        "bg": "rgba(18, 33, 48, 0.92)",
        "solidBg": "#122130",
        "border": "rgba(255, 255, 255, 0.16)",
        "highlight": "rgba(255, 255, 255, 0.24)",
        "text": "#EDF5FB",
        "shadow": "0 16px 42px rgba(0, 0, 0, 0.56), 0 3px 10px rgba(0, 0, 0, 0.34)"
      },
      "shadow": {
        "popover": "0 16px 40px rgba(0, 0, 0, 0.52), 0 3px 10px rgba(0, 0, 0, 0.3)",
        "dialog": "0 24px 60px rgba(0, 0, 0, 0.6), 0 4px 14px rgba(0, 0, 0, 0.36)"
      }
    }
  }
] as const

export const GENERATED_GLASS_TIERS: Readonly<Record<GeneratedGlassTier, GeneratedGlassTierMeta>> = {
  "capsule": {
    "role": "顶栏操作胶囊、居中标题胶囊、分段胶囊外框（最透）",
    "blurPx": 18,
    "saturatePercent": 180,
    "innerBorderWidth": 1,
    "backdropFilter": "blur(18px) saturate(180%)",
    "lightTintOpacity": 0.62,
    "darkTintOpacity": 0.6,
    "lightRimHighlightOpacity": 0.56,
    "darkRimHighlightOpacity": 0.17
  },
  "sidebar": {
    "role": "悬浮毛玻璃侧栏壳体、工作台大面板背景（次之）",
    "blurPx": 26,
    "saturatePercent": 185,
    "innerBorderWidth": 1,
    "backdropFilter": "blur(26px) saturate(185%)",
    "lightTintOpacity": 0.74,
    "darkTintOpacity": 0.74,
    "lightRimHighlightOpacity": 0.52,
    "darkRimHighlightOpacity": 0.15
  },
  "popover": {
    "role": "弹出菜单、Popover、命令面板、Sheet 模态玻璃层（最实）",
    "blurPx": 34,
    "saturatePercent": 195,
    "innerBorderWidth": 1,
    "backdropFilter": "blur(34px) saturate(195%)",
    "lightTintOpacity": 0.88,
    "darkTintOpacity": 0.88,
    "lightRimHighlightOpacity": 0.42,
    "darkRimHighlightOpacity": 0.12
  }
} as const

export const GENERATED_TYPOGRAPHY = {
  "tiers": {
    "caption": {
      "size": 11,
      "lineHeight": 1.35,
      "weight": 500
    },
    "body": {
      "size": 13,
      "lineHeight": 1.5,
      "weight": 400
    },
    "title": {
      "size": 15,
      "lineHeight": 1.35,
      "weight": 600
    }
  },
  "pageTitle": {
    "size": 20,
    "lineHeight": 1.2,
    "weight": 600
  },
  "mono": {
    "size": 12,
    "lineHeight": 1.5,
    "weight": 400
  },
  "weights": {
    "regular": 400,
    "medium": 500,
    "semibold": 600
  },
  "tabularNumerals": true
} as const

export const GENERATED_RADII = {
  "shell": 14,
  "panel": 12,
  "item": 8,
  "sm": 6,
  "pill": 999
} as const

export const GENERATED_GEOMETRY = {
  "titlebarHeight": 48,
  "trafficLightCenterY": 24,
  "trafficLightSafeLeading": 74,
  "capsuleHeight": 32,
  "capsuleButtonSize": 28,
  "statusbarHeight": 28,
  "sidebarWidth": 224,
  "sidebarInset": 8,
  "formLabelWidth": 96,
  "formControlHeight": 32
} as const

export const GENERATED_SPRINGS: Readonly<Record<GeneratedSpringPresetName, GeneratedSpringPreset>> = {
  "snappy": {
    "usage": "按钮按压回弹、悬停微反馈、开关切换、校验轻抖恢复",
    "duration": 0.22,
    "bounce": 0.1,
    "stiffness": 815.67,
    "damping": 51.41,
    "mass": 1
  },
  "gentle": {
    "usage": "分段胶囊滑块、侧栏选中态滑动、悬浮侧栏进出、标签 FLIP、树折叠展开",
    "duration": 0.35,
    "bounce": 0.14,
    "stiffness": 322.27,
    "damping": 30.88,
    "mass": 1
  },
  "bouncy": {
    "usage": "灵动岛形态伸展、成功对勾弹性弹出、拖放区悬停回弹、图标工坊放大",
    "duration": 0.42,
    "bounce": 0.22,
    "stiffness": 223.8,
    "damping": 23.34,
    "mass": 1
  }
} as const

export const GENERATED_MOTION = {
  "easeAppleOut": "cubic-bezier(0.22, 1, 0.36, 1)",
  "openMs": 180,
  "closeMs": 125,
  "pressScale": 0.96,
  "errorShakePx": 4,
  "errorShakeCount": 2
} as const

export const GENERATED_SELECTION_CONTRACT = {
  "backgroundOpacity": 0.12,
  "accentText": true,
  "indicatorWidth": 3,
  "indicatorRadius": 2,
  "indicatorVerticalInset": 6,
  "fullRowSolidFillForbidden": true
} as const

export const GENERATED_BADGE_CONTRACT = {
  "exceptionsOnly": true,
  "forbiddenForNormalState": true,
  "forbiddenForCounts": true,
  "countStyle": "monospaced-plain-text",
  "allowedKinds": [
    "warning",
    "danger",
    "update-dot"
  ]
} as const

const GENERATED_PRESET_MAP = new Map<string, GeneratedThemePreset>(
  GENERATED_THEME_PRESETS.map((preset) => [preset.id, preset]),
)

export function getGeneratedThemePreset(id?: string | null): GeneratedThemePreset {
  if (id && GENERATED_PRESET_MAP.has(id)) {
    return GENERATED_PRESET_MAP.get(id)!
  }
  return GENERATED_THEME_PRESETS[0]
}

export function buildStaticCssVariables(): Record<string, string> {
  return {
    '--font-size-caption': `${GENERATED_TYPOGRAPHY.tiers.caption.size}px`,
    '--font-size-body': `${GENERATED_TYPOGRAPHY.tiers.body.size}px`,
    '--font-size-title': `${GENERATED_TYPOGRAPHY.tiers.title.size}px`,
    '--font-size-page-title': `${GENERATED_TYPOGRAPHY.pageTitle.size}px`,
    '--font-size-mono': `${GENERATED_TYPOGRAPHY.mono.size}px`,
    '--line-height-caption': String(GENERATED_TYPOGRAPHY.tiers.caption.lineHeight),
    '--line-height-body': String(GENERATED_TYPOGRAPHY.tiers.body.lineHeight),
    '--line-height-title': String(GENERATED_TYPOGRAPHY.tiers.title.lineHeight),
    '--line-height-page-title': String(GENERATED_TYPOGRAPHY.pageTitle.lineHeight),
    '--line-height-mono': String(GENERATED_TYPOGRAPHY.mono.lineHeight),
    '--radius-shell': `${GENERATED_RADII.shell}px`,
    '--radius-panel': `${GENERATED_RADII.panel}px`,
    '--radius-item': `${GENERATED_RADII.item}px`,
    '--radius-sm': `${GENERATED_RADII.sm}px`,
    '--radius-pill': `${GENERATED_RADII.pill}px`,
    '--radius-md': `${GENERATED_RADII.panel}px`,
    '--radius-lg': `${GENERATED_RADII.shell}px`,
    '--titlebar-height': `${GENERATED_GEOMETRY.titlebarHeight}px`,
    '--statusbar-height': `${GENERATED_GEOMETRY.statusbarHeight}px`,
    '--sidebar-width': `${GENERATED_GEOMETRY.sidebarWidth}px`,
    '--glass-capsule-blur': `${GENERATED_GLASS_TIERS.capsule.blurPx}px`,
    '--glass-sidebar-blur': `${GENERATED_GLASS_TIERS.sidebar.blurPx}px`,
    '--glass-popover-blur': `${GENERATED_GLASS_TIERS.popover.blurPx}px`,
    '--glass-capsule-border-width': `${GENERATED_GLASS_TIERS.capsule.innerBorderWidth}px`,
    '--glass-sidebar-border-width': `${GENERATED_GLASS_TIERS.sidebar.innerBorderWidth}px`,
    '--glass-popover-border-width': `${GENERATED_GLASS_TIERS.popover.innerBorderWidth}px`,
    '--glass-capsule-filter': GENERATED_GLASS_TIERS.capsule.backdropFilter,
    '--glass-sidebar-filter': GENERATED_GLASS_TIERS.sidebar.backdropFilter,
    '--glass-popover-filter': GENERATED_GLASS_TIERS.popover.backdropFilter,
    '--glass-blur': `${GENERATED_GLASS_TIERS.sidebar.blurPx}px`,
    '--glass-saturate': `${GENERATED_GLASS_TIERS.sidebar.saturatePercent}%`,
    '--selection-indicator-width': `${GENERATED_SELECTION_CONTRACT.indicatorWidth}px`,
    '--selection-indicator-radius': `${GENERATED_SELECTION_CONTRACT.indicatorRadius}px`,
    '--selection-bg-opacity': String(GENERATED_SELECTION_CONTRACT.backgroundOpacity),
    '--ease-apple-out': GENERATED_MOTION.easeAppleOut,
    '--dur-open': `${GENERATED_MOTION.openMs}ms`,
    '--dur-close': `${GENERATED_MOTION.closeMs}ms`,
  }
}

export interface BuildThemeCssOptions {
  reducedTransparency?: boolean
}

export function buildThemeCssVariables(
  presetId: string | null | undefined,
  mode: GeneratedThemeMode,
  options: BuildThemeCssOptions = {},
): Record<string, string> {
  const preset = getGeneratedThemePreset(presetId)
  const p = preset[mode]
  const solid = options.reducedTransparency === true
  const capsule = p.glass.capsule
  const sidebar = p.glass.sidebar
  const popover = p.glass.popover

  return {
    ...buildStaticCssVariables(),
    '--accent': p.accent,
    '--accent-hover': p.accentHover,
    '--accent-soft': p.selectionBg,
    '--success': p.semantic.success.fg,
    '--success-soft': p.semantic.success.bg,
    '--success-border': p.semantic.success.border,
    '--warning': p.semantic.warning.fg,
    '--warning-soft': p.semantic.warning.bg,
    '--warning-border': p.semantic.warning.border,
    '--danger': p.semantic.danger.fg,
    '--danger-soft': p.semantic.danger.bg,
    '--danger-border': p.semantic.danger.border,
    '--info': p.semantic.info.fg,
    '--info-soft': p.semantic.info.bg,
    '--info-border': p.semantic.info.border,

    '--bg-canvas': p.canvas,
    '--bg-surface': p.surface,
    '--bg-elevated': p.elevated,
    '--bg-card': p.elevated,
    '--bg-sidebar': p.sidebar,
    '--bg-titlebar': p.titlebar,
    '--bg-statusbar': p.statusbar,
    '--bg-settings-sidebar': p.sidebar,
    '--bg-settings-pane': p.canvas,
    '--bg-control': p.control,
    '--bg-popover': solid ? popover.solidBg : popover.bg,
    '--bg-hover': p.hover,
    '--bg-selected-neutral': p.selectedNeutral,
    '--bg-active-tab': p.activeTab,
    '--bg-badge': p.badgeNeutralBg,
    '--bg-tree-selected': p.selectionBg,

    '--selection-bg': p.selectionBg,
    '--selection-fg': p.selectionFg,
    '--selection-indicator': p.selectionIndicator,

    '--text-primary': p.text,
    '--text-secondary': p.textSecondary,
    '--text-muted': p.muted,
    '--text-on-accent': p.onAccent,

    '--border-hairline': p.borderHairline,
    '--border-control': p.borderControl,
    '--border-popover': p.borderPopover,

    '--scrollbar-track': p.scrollbarTrack,
    '--scrollbar-thumb': p.scrollbarThumb,
    '--scrollbar-thumb-hover': p.scrollbarThumbHover,

    '--ambient-primary': p.ambientPrimary,
    '--ambient-secondary': p.ambientSecondary,
    '--workspace-backdrop': p.workspaceBackdrop,

    '--glass-capsule-bg': solid ? capsule.solidBg : capsule.bg,
    '--glass-capsule-solid': capsule.solidBg,
    '--glass-capsule-border': solid ? capsule.solidBorder : capsule.border,
    '--glass-capsule-highlight': solid ? 'transparent' : capsule.highlight,
    '--glass-capsule-rim': solid ? 'transparent' : capsule.rimHighlight,
    '--glass-capsule-sheen': solid ? 'none' : capsule.sheen,
    '--glass-capsule-shadow': capsule.shadow,

    '--glass-sidebar-bg': solid ? sidebar.solidBg : sidebar.bg,
    '--glass-sidebar-solid': sidebar.solidBg,
    '--glass-sidebar-border': solid ? sidebar.solidBorder : sidebar.border,
    '--glass-sidebar-highlight': solid ? 'transparent' : sidebar.highlight,
    '--glass-sidebar-rim': solid ? 'transparent' : sidebar.rimHighlight,
    '--glass-sidebar-sheen': solid ? 'none' : sidebar.sheen,
    '--glass-sidebar-shadow': sidebar.shadow,

    '--glass-popover-bg': solid ? popover.solidBg : popover.bg,
    '--glass-popover-solid': popover.solidBg,
    '--glass-popover-border': solid ? popover.solidBorder : popover.border,
    '--glass-popover-highlight': solid ? 'transparent' : popover.highlight,
    '--glass-popover-rim': solid ? 'transparent' : popover.rimHighlight,
    '--glass-popover-sheen': solid ? 'none' : popover.sheen,
    '--glass-popover-shadow': popover.shadow,

    '--glass-bg': solid ? sidebar.solidBg : sidebar.bg,
    '--glass-bg-capsule': solid ? capsule.solidBg : capsule.bg,
    '--glass-bg-sidebar': solid ? sidebar.solidBg : sidebar.bg,
    '--glass-bg-elevated': solid ? popover.solidBg : popover.bg,
    '--glass-border': solid ? sidebar.solidBorder : sidebar.border,
    '--glass-highlight': solid ? 'transparent' : sidebar.highlight,
    '--glass-rim': solid ? 'transparent' : sidebar.rimHighlight,
    '--glass-sheen': solid ? 'none' : sidebar.sheen,
    '--glass-shadow': sidebar.shadow,

    '--island-bg': solid ? p.island.solidBg : p.island.bg,
    '--island-solid-bg': p.island.solidBg,
    '--island-border': p.island.border,
    '--island-highlight': solid ? 'transparent' : p.island.highlight,
    '--island-text': p.island.text,
    '--island-shadow': p.island.shadow,

    '--shadow-popover': p.shadow.popover,
    '--shadow-dialog': p.shadow.dialog,
  }
}

export function applyThemeCssVariables(
  target: HTMLElement | CSSStyleDeclaration,
  presetId: string | null | undefined,
  mode: GeneratedThemeMode,
  options: BuildThemeCssOptions = {},
): Record<string, string> {
  const vars = buildThemeCssVariables(presetId, mode, options)
  const style = 'style' in target ? target.style : target
  for (const [key, value] of Object.entries(vars)) {
    style.setProperty(key, value)
  }
  return vars
}
