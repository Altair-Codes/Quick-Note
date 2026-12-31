use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::encoding::{EncodingSpec, LineEnding};
use crate::naming::normalize_extension;

pub const CURRENT_SETTINGS_SCHEMA_VERSION: u32 = 2;
pub const DEFAULT_NOTES_FOLDER_NAME: &str = "随手笔记";
pub const DEFAULT_NAMING_PREFIX: &str = "随记";
pub const DEFAULT_NAMING_DATE_FORMAT: &str = "%Y-%m-%d %H-%M-%S";
pub const DEFAULT_SIDEBAR_WIDTH: u16 = 224;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FirstSaveMode {
    /// 统一紧凑保存与格式面板（v2 新装及升级默认）
    #[default]
    SavePanel,
    /// 旧版偏好（仅用于反序列化旧配置并自动迁移到 SavePanel）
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

fn default_theme_preset() -> String {
    "classic".to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub global_theme: ThemePreference,
    pub plain_text_theme: ThemeOverride,
    pub code_theme: ThemeOverride,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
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
            theme_preset: default_theme_preset(),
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

fn default_sidebar_width() -> u16 {
    DEFAULT_SIDEBAR_WIDTH
}

fn default_schema_version() -> u32 {
    1
}

fn default_extension_value() -> String {
    "txt".to_string()
}

fn default_naming_prefix() -> String {
    DEFAULT_NAMING_PREFIX.to_string()
}

fn default_naming_date_format() -> String {
    DEFAULT_NAMING_DATE_FORMAT.to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    /// 为 None 时自动解析为 <系统文稿>/随手笔记
    #[serde(default)]
    pub default_save_dir: Option<String>,
    #[serde(default)]
    pub first_save_mode: FirstSaveMode,
    /// 为希望每次手动 ⌘S 都确认格式的用户提供的开关（草稿和自动保存始终不弹窗）
    #[serde(default)]
    pub always_show_save_panel: bool,
    /// 升级自旧版时的历史首次保存偏好记录，便于回溯与提示
    #[serde(default)]
    pub legacy_first_save_mode: Option<FirstSaveMode>,
    /// 升级至统一保存面板后，首次打开面板展示一次简短升级说明
    #[serde(default)]
    pub save_panel_upgrade_notice_pending: bool,
    #[serde(default)]
    pub naming_rule: NamingRule,
    #[serde(default = "default_naming_prefix")]
    pub naming_prefix: String,
    #[serde(default = "default_naming_date_format")]
    pub naming_date_format: String,
    /// 与统一格式清单对齐的稳定格式 ID（如 plaintext / markdown / sql / xml / json / csv / custom / exact）
    #[serde(default)]
    pub default_format_id: Option<String>,
    #[serde(default = "default_extension_value")]
    pub default_extension: String,
    #[serde(default)]
    pub default_encoding: EncodingSpec,
    #[serde(default)]
    pub default_line_ending: LineEnding,
    #[serde(default = "default_true")]
    pub keep_drafts: bool,
    #[serde(default)]
    pub auto_save_bound_files: AutoSaveMode,
    #[serde(default)]
    pub startup_behavior: StartupBehavior,
    #[serde(default)]
    pub appearance: AppearanceSettings,
    #[serde(default)]
    pub quick_extensions: QuickExtSettings,
    #[serde(default)]
    pub keymap_overrides: HashMap<String, String>,
    #[serde(default)]
    pub sidebar_user_preference: Option<bool>,
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: u16,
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
    /// 启动时静默检查 GitHub Releases 最新更新清单（默认开启，可随时在设置中关闭）
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_SETTINGS_SCHEMA_VERSION,
            default_save_dir: None,
            first_save_mode: FirstSaveMode::SavePanel,
            always_show_save_panel: false,
            legacy_first_save_mode: None,
            save_panel_upgrade_notice_pending: false,
            naming_rule: NamingRule::Timestamp,
            naming_prefix: DEFAULT_NAMING_PREFIX.to_string(),
            naming_date_format: DEFAULT_NAMING_DATE_FORMAT.to_string(),
            default_format_id: Some("plaintext".to_string()),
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
            sidebar_width: DEFAULT_SIDEBAR_WIDTH,
            recent_files: Vec::new(),
            recent_folders: Vec::new(),
            custom_theme: CustomThemeColors::default(),
            exclude_patterns: default_exclude_patterns(),
            spell_check_enabled: false,
            spell_user_dictionary: Vec::new(),
            user_snippets: Vec::new(),
            auto_check_updates: true,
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

    /// 幂等设置版本升级：将 v1 历史三种首次保存偏好平滑迁移至统一保存与格式面板，保留所有用户配置。
    /// 返回 `(迁移并清洗后的设置, 是否发生了结构迁移)`。
    pub fn migrate_from_legacy(mut self) -> (Self, bool) {
        let mut migrated = false;
        if self.schema_version < CURRENT_SETTINGS_SCHEMA_VERSION {
            migrated = true;
            if self.first_save_mode != FirstSaveMode::SavePanel {
                if self.legacy_first_save_mode.is_none() {
                    self.legacy_first_save_mode = Some(self.first_save_mode);
                }
                self.first_save_mode = FirstSaveMode::SavePanel;
                self.save_panel_upgrade_notice_pending = true;
            }
            if self.default_format_id.is_none() {
                self.default_format_id =
                    Some(infer_format_id_from_extension(&self.default_extension));
            }
            self.schema_version = CURRENT_SETTINGS_SCHEMA_VERSION;
        } else if self.first_save_mode != FirstSaveMode::SavePanel {
            // 即使版本号已被改写，只要仍处于旧三种模式也统一归一化到 SavePanel
            migrated = true;
            if self.legacy_first_save_mode.is_none() {
                self.legacy_first_save_mode = Some(self.first_save_mode);
            }
            self.first_save_mode = FirstSaveMode::SavePanel;
            self.save_panel_upgrade_notice_pending = true;
        }
        (self.sanitized(), migrated)
    }

    pub fn sanitized(mut self) -> Self {
        if self.schema_version < CURRENT_SETTINGS_SCHEMA_VERSION {
            self.schema_version = CURRENT_SETTINGS_SCHEMA_VERSION;
        }
        if self.first_save_mode != FirstSaveMode::SavePanel {
            if self.legacy_first_save_mode.is_none() {
                self.legacy_first_save_mode = Some(self.first_save_mode);
            }
            self.first_save_mode = FirstSaveMode::SavePanel;
        }
        if self.naming_prefix.trim().is_empty() {
            self.naming_prefix = DEFAULT_NAMING_PREFIX.to_string();
        }
        if self.naming_date_format.trim().is_empty() {
            self.naming_date_format = DEFAULT_NAMING_DATE_FORMAT.to_string();
        }
        let format_id = self.default_format_id.as_deref();
        if format_id != Some("exact") && exact_filename_for_format_id(format_id).is_none() {
            let norm = normalize_extension(&self.default_extension);
            if !norm.is_empty() {
                self.default_extension = norm;
            } else if format_id != Some("custom") {
                self.default_extension = "txt".to_string();
            }
        } else if format_id == Some("exact") || exact_filename_for_format_id(format_id).is_some() {
            self.default_extension = String::new();
        }
        if self.default_format_id.is_none() {
            self.default_format_id = Some(infer_format_id_from_extension(&self.default_extension));
        }
        if self.appearance.theme_preset.trim().is_empty() {
            self.appearance.theme_preset = default_theme_preset();
        }
        self.appearance.plain_text_font_size = self.appearance.plain_text_font_size.clamp(11, 36);
        self.appearance.code_font_size = self.appearance.code_font_size.clamp(10, 32);
        self.appearance.line_height = self.appearance.line_height.clamp(1.2, 2.4);
        self.appearance.tab_size = self.appearance.tab_size.clamp(2, 8);
        self.sidebar_width = self.sidebar_width.clamp(200, 340);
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

pub fn exact_filename_for_format_id(format_id: Option<&str>) -> Option<&'static str> {
    match format_id {
        Some("dockerfile") => Some("Dockerfile"),
        Some("makefile") => Some("Makefile"),
        Some("gitignore") => Some(".gitignore"),
        Some("env") => Some(".env"),
        _ => None,
    }
}

pub fn infer_format_id_from_extension(ext: &str) -> String {
    match normalize_extension(ext).to_ascii_lowercase().as_str() {
        "" => "exact".to_string(),
        "txt" | "text" => "plaintext".to_string(),
        "log" => "log".to_string(),
        "md" | "markdown" | "mdx" => "markdown".to_string(),
        "sql" => "sql".to_string(),
        "xml" | "xsd" | "xsl" | "xslt" | "svg" | "plist" => "xml".to_string(),
        "json" => "json".to_string(),
        "jsonc" => "jsonc".to_string(),
        "jsonl" | "ndjson" => "jsonl".to_string(),
        "csv" => "csv".to_string(),
        "tsv" => "tsv".to_string(),
        "yaml" | "yml" => "yaml".to_string(),
        "toml" => "toml".to_string(),
        "ini" | "conf" | "cfg" | "properties" => "ini".to_string(),
        "env" => "env".to_string(),
        "html" | "htm" => "html".to_string(),
        "css" => "css".to_string(),
        "scss" | "sass" | "less" => "scss".to_string(),
        "js" | "jsx" | "mjs" | "cjs" => "javascript".to_string(),
        "d.ts" | "d.mts" | "d.cts" => "dts".to_string(),
        "ts" | "tsx" | "mts" | "cts" => "typescript".to_string(),
        "vue" => "vue".to_string(),
        "php" => "php".to_string(),
        "java" => "java".to_string(),
        "kt" | "kts" => "kotlin".to_string(),
        "py" | "pyi" => "python".to_string(),
        "go" => "go".to_string(),
        "rs" => "rust".to_string(),
        "swift" => "swift".to_string(),
        "c" | "h" | "cpp" | "cc" | "hpp" => "cpp".to_string(),
        "cs" => "csharp".to_string(),
        "rb" => "ruby".to_string(),
        "dart" => "dart".to_string(),
        "lua" => "lua".to_string(),
        "sh" | "bash" | "zsh" => "shell".to_string(),
        "ps1" => "powershell".to_string(),
        "bat" | "cmd" => "batch".to_string(),
        "rst" => "rst".to_string(),
        "tex" => "tex".to_string(),
        _ => "custom".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_v1_auto_name_direct_to_v2_save_panel_preserving_user_data() {
        let v1_json = r#"{
            "schemaVersion": 1,
            "defaultSaveDir": "/Users/test/MyNotes",
            "firstSaveMode": "auto_name_direct",
            "namingRule": "first_non_empty_line",
            "namingPrefix": "周报",
            "namingDateFormat": "%Y-%m-%d",
            "defaultExtension": "sql",
            "defaultEncoding": "utf8_bom",
            "defaultLineEnding": "crlf",
            "keepDrafts": true,
            "autoSaveBoundFiles": { "mode": "off" },
            "startupBehavior": "restore_session",
            "recentFiles": ["/Users/test/a.sql"],
            "keymapOverrides": { "file.save": "Mod+S" }
        }"#;

        let parsed: AppSettings = serde_json::from_str(v1_json).unwrap();
        let (migrated, did_migrate) = parsed.migrate_from_legacy();
        assert!(did_migrate);
        assert_eq!(migrated.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(migrated.first_save_mode, FirstSaveMode::SavePanel);
        assert_eq!(
            migrated.legacy_first_save_mode,
            Some(FirstSaveMode::AutoNameDirect)
        );
        assert!(migrated.save_panel_upgrade_notice_pending);
        assert_eq!(
            migrated.default_save_dir.as_deref(),
            Some("/Users/test/MyNotes")
        );
        assert_eq!(migrated.default_extension, "sql");
        assert_eq!(migrated.default_format_id.as_deref(), Some("sql"));
        assert_eq!(migrated.recent_files, vec!["/Users/test/a.sql"]);
        assert_eq!(
            migrated
                .keymap_overrides
                .get("file.save")
                .map(String::as_str),
            Some("Mod+S")
        );

        // 幂等二次运行不重复触发迁移
        let (again, did_migrate_again) = migrated.clone().migrate_from_legacy();
        assert!(!did_migrate_again);
        assert_eq!(again.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(again.first_save_mode, FirstSaveMode::SavePanel);
    }

    #[test]
    fn sanitized_preserves_exact_filename_formats_without_reverting_to_txt() {
        for (fid, expected_name) in [
            ("dockerfile", "Dockerfile"),
            ("makefile", "Makefile"),
            ("gitignore", ".gitignore"),
            ("env", ".env"),
        ] {
            let s = AppSettings {
                default_format_id: Some(fid.to_string()),
                default_extension: String::new(),
                ..Default::default()
            }
            .sanitized();
            assert_eq!(s.default_format_id.as_deref(), Some(fid));
            assert_eq!(s.default_extension, "");
            assert_eq!(
                exact_filename_for_format_id(s.default_format_id.as_deref()),
                Some(expected_name)
            );
        }
    }

    #[test]
    fn appearance_theme_preset_defaults_for_legacy_json_and_roundtrips() {
        let legacy_json = r#"{
            "globalTheme": "system",
            "plainTextTheme": "inherit",
            "codeTheme": "inherit",
            "plainTextFontSize": 16,
            "codeFontSize": 14,
            "lineHeight": 1.7,
            "plainTextWordWrap": true,
            "plainTextLineNumbers": false,
            "plainTextMinimap": false,
            "codeWordWrap": false,
            "codeLineNumbers": true,
            "codeMinimap": false,
            "tabSize": 2
        }"#;

        let legacy: AppearanceSettings = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(legacy.theme_preset, "classic");

        let mut custom = legacy;
        custom.theme_preset = "moss-pine".to_string();
        let serialized = serde_json::to_string(&custom).unwrap();
        assert!(serialized.contains("\"themePreset\":\"moss-pine\""));

        let roundtripped: AppearanceSettings = serde_json::from_str(&serialized).unwrap();
        assert_eq!(roundtripped.theme_preset, "moss-pine");
        assert_eq!(roundtripped, custom);

        let empty_preset = AppSettings {
            appearance: AppearanceSettings {
                theme_preset: "   ".to_string(),
                ..Default::default()
            },
            ..Default::default()
        }
        .sanitized();
        assert_eq!(empty_preset.appearance.theme_preset, "classic");
    }

    #[test]
    fn auto_check_updates_defaults_true_for_legacy_settings_json() {
        let parsed: AppSettings = serde_json::from_str("{}").unwrap();
        assert!(parsed.auto_check_updates);

        let disabled: AppSettings = serde_json::from_str(r#"{"autoCheckUpdates": false}"#).unwrap();
        assert!(!disabled.auto_check_updates);
    }
}
