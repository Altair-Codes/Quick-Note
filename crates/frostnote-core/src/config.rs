use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::encoding::{EncodingSpec, LineEnding};

pub const DEFAULT_NOTES_FOLDER_NAME: &str = "随手笔记";
pub const DEFAULT_NAMING_PREFIX: &str = "随记";
pub const DEFAULT_NAMING_DATE_FORMAT: &str = "%Y-%m-%d %H-%M-%S";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FirstSaveMode {
    #[default]
    AutoNameDirect,
    PromptFileName,
    SystemSaveDialog,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NamingRule {
    #[default]
    Timestamp,
    FirstNonEmptyLine,
    CustomTemplate,
    Sequential,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum AutoSaveMode {
    #[default]
    Off,
    AfterDelay {
        delay_ms: u64,
    },
    OnWindowBlur,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupBehavior {
    #[default]
    RestoreSession,
    NewBlankDocument,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreference {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeOverride {
    #[default]
    Inherit,
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LanguageViewOverride {
    pub word_wrap: Option<bool>,
    pub line_numbers: Option<bool>,
    pub minimap: Option<bool>,
    pub tab_size: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub global_theme: ThemePreference,
    pub plain_text_theme: ThemeOverride,
    pub code_theme: ThemeOverride,
    pub plain_text_font_size: u16,
    pub code_font_size: u16,
    pub line_height: f32,
    pub plain_text_word_wrap: bool,
    pub plain_text_line_numbers: bool,
    pub plain_text_minimap: bool,
    pub code_word_wrap: bool,
    pub code_line_numbers: bool,
    pub code_minimap: bool,
    pub tab_size: u8,
    #[serde(default)]
    pub language_overrides: HashMap<String, LanguageViewOverride>,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            global_theme: ThemePreference::System,
            plain_text_theme: ThemeOverride::Inherit,
            code_theme: ThemeOverride::Inherit,
            plain_text_font_size: 16,
            code_font_size: 14,
            line_height: 1.7,
            plain_text_word_wrap: true,
            plain_text_line_numbers: false,
            plain_text_minimap: false,
            code_word_wrap: false,
            code_line_numbers: true,
            code_minimap: false,
            tab_size: 2,
            language_overrides: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FavoriteSource {
    QuickExtensions,
    Local,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteFolder {
    pub id: String,
    pub display_name: String,
    pub path: String,
    pub source: FavoriteSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuickExtSettings {
    /// 首次使用默认关闭，用户主动开启后在保存菜单展示已导入的快捷扩展常用目录
    pub show_favorite_folders: bool,
    #[serde(default)]
    pub imported_favorites: Vec<FavoriteFolder>,
    #[serde(default)]
    pub local_favorites: Vec<FavoriteFolder>,
    pub last_imported_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeColors {
    pub accent: Option<String>,
    pub light_canvas: Option<String>,
    pub dark_canvas: Option<String>,
    pub light_text: Option<String>,
    pub dark_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetItem {
    pub id: String,
    pub prefix: String,
    pub label: String,
    pub language: String,
    pub body: String,
}

pub fn default_exclude_patterns() -> Vec<String> {
    vec![
        ".git".to_string(),
        "node_modules".to_string(),
        "target".to_string(),
        "dist".to_string(),
        "__pycache__".to_string(),
        ".DS_Store".to_string(),
        "Thumbs.db".to_string(),
    ]
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub schema_version: u32,
    /// 为 None 时自动解析为 <系统文稿>/随手笔记
    pub default_save_dir: Option<String>,
    pub first_save_mode: FirstSaveMode,
    pub naming_rule: NamingRule,
    pub naming_prefix: String,
    pub naming_date_format: String,
    pub default_extension: String,
    pub default_encoding: EncodingSpec,
    pub default_line_ending: LineEnding,
    pub keep_drafts: bool,
    pub auto_save_bound_files: AutoSaveMode,
    pub startup_behavior: StartupBehavior,
    pub appearance: AppearanceSettings,
    #[serde(default)]
    pub quick_extensions: QuickExtSettings,
    #[serde(default)]
    pub keymap_overrides: HashMap<String, String>,
    pub sidebar_user_preference: Option<bool>,
    #[serde(default)]
    pub recent_files: Vec<String>,
    #[serde(default)]
    pub recent_folders: Vec<String>,
    #[serde(default)]
    pub custom_theme: CustomThemeColors,
    #[serde(default = "default_exclude_patterns")]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub spell_check_enabled: bool,
    #[serde(default)]
    pub spell_user_dictionary: Vec<String>,
    #[serde(default)]
    pub user_snippets: Vec<SnippetItem>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: 1,
            default_save_dir: None,
            first_save_mode: FirstSaveMode::AutoNameDirect,
            naming_rule: NamingRule::Timestamp,
            naming_prefix: DEFAULT_NAMING_PREFIX.to_string(),
            naming_date_format: DEFAULT_NAMING_DATE_FORMAT.to_string(),
            default_extension: "txt".to_string(),
            default_encoding: EncodingSpec::Utf8,
            default_line_ending: LineEnding::Lf,
            keep_drafts: true,
            auto_save_bound_files: AutoSaveMode::Off,
            startup_behavior: StartupBehavior::RestoreSession,
            appearance: AppearanceSettings::default(),
            quick_extensions: QuickExtSettings::default(),
            keymap_overrides: HashMap::new(),
            sidebar_user_preference: None,
            recent_files: Vec::new(),
            recent_folders: Vec::new(),
            custom_theme: CustomThemeColors::default(),
            exclude_patterns: default_exclude_patterns(),
            spell_check_enabled: false,
            spell_user_dictionary: Vec::new(),
            user_snippets: Vec::new(),
        }
    }
}

impl AppSettings {
    pub fn effective_default_save_dir(&self, system_documents_dir: &Path) -> PathBuf {
        match &self.default_save_dir {
            Some(custom) if !custom.trim().is_empty() => PathBuf::from(custom.trim()),
            _ => system_documents_dir.join(DEFAULT_NOTES_FOLDER_NAME),
        }
    }

    pub fn is_using_system_default_dir(&self) -> bool {
        self.default_save_dir
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
    }

    pub fn sanitized(mut self) -> Self {
        self.schema_version = 1;
        if self.naming_prefix.trim().is_empty() {
            self.naming_prefix = DEFAULT_NAMING_PREFIX.to_string();
        }
        if self.naming_date_format.trim().is_empty() {
            self.naming_date_format = DEFAULT_NAMING_DATE_FORMAT.to_string();
        }
        self.appearance.plain_text_font_size = self.appearance.plain_text_font_size.clamp(11, 36);
        self.appearance.code_font_size = self.appearance.code_font_size.clamp(10, 32);
        self.appearance.line_height = self.appearance.line_height.clamp(1.2, 2.4);
        self.appearance.tab_size = self.appearance.tab_size.clamp(2, 8);
        if let AutoSaveMode::AfterDelay { delay_ms } = self.auto_save_bound_files {
            self.auto_save_bound_files = AutoSaveMode::AfterDelay {
                delay_ms: delay_ms.clamp(500, 60_000),
            };
        }
        self.recent_files.truncate(30);
        self.recent_folders.truncate(12);
        self
    }
}
