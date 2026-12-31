use std::path::Path;

use chrono::{DateTime, Local};

use crate::config::{
    exact_filename_for_format_id, AppSettings, NamingRule, DEFAULT_NAMING_DATE_FORMAT,
    DEFAULT_NAMING_PREFIX,
};
use crate::error::CoreError;

const MAX_STEM_BYTES: usize = 120;

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// 已登记的复合扩展名，优先最长匹配（避免把 types.d.ts 误拆成 types.d + ts）
pub const COMPOUND_EXTENSIONS: &[&str] = &["d.ts", "d.mts", "d.cts"];

/// 不支持直接按纯文本伪装转换的办公文档扩展名
pub const BLOCKED_OFFICE_EXTENSIONS: &[&str] = &[
    "docx", "doc", "xlsx", "xls", "pptx", "ppt", "pdf", "pages", "numbers", "key",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeneratedFilename {
    pub stem: String,
    pub extension: String,
}

impl GeneratedFilename {
    pub fn full_name(&self) -> String {
        candidate_with_counter(&self.stem, &self.extension, 0)
    }
}

pub fn is_windows_reserved_name(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or(name).trim();
    WINDOWS_RESERVED_NAMES
        .iter()
        .any(|reserved| reserved.eq_ignore_ascii_case(base))
}

pub fn is_blocked_office_filename(name: &str) -> bool {
    let trimmed = name.trim();
    let Some(dot) = trimmed.rfind('.') else {
        return false;
    };
    if dot == 0 || dot + 1 >= trimmed.len() {
        return false;
    }
    let ext = &trimmed[dot + 1..];
    BLOCKED_OFFICE_EXTENSIONS
        .iter()
        .any(|blocked| blocked.eq_ignore_ascii_case(ext))
}

fn is_forbidden_filename_char(ch: char) -> bool {
    ch.is_control()
        || matches!(
            ch,
            '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\0'
        )
}

fn truncate_utf8_bytes(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = 0;
    for (idx, ch) in s.char_indices() {
        let next = idx + ch.len_utf8();
        if next > max_bytes {
            break;
        }
        end = next;
    }
    s[..end].trim_end_matches([' ', '.']).to_string()
}

/// 清理自动生成的文件名主干：过滤路径分隔符、控制字符、Windows 非法字符与保留设备名。
pub fn sanitize_filename_stem(raw: &str, max_bytes: usize) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .map(|ch| {
            if is_forbidden_filename_char(ch) {
                ' '
            } else {
                ch
            }
        })
        .collect();

    // 折叠连续空白并裁掉首尾空白与尾随点
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches([' ', '.']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return None;
    }

    let bounded = truncate_utf8_bytes(trimmed, max_bytes);
    let bounded = bounded.trim_matches([' ', '.']);
    if bounded.is_empty() || bounded == "." || bounded == ".." || is_windows_reserved_name(bounded)
    {
        return None;
    }

    Some(bounded.to_string())
}

/// 规范化扩展名：支持复合后缀（如 `d.ts`），过滤非法符号、连续点及首尾点。
pub fn normalize_extension(ext: &str) -> String {
    let trimmed = ext.trim().trim_matches('.');
    let mut out = String::with_capacity(trimmed.len());
    let mut prev_dot = false;
    for ch in trimmed.chars() {
        if is_forbidden_filename_char(ch) || ch.is_whitespace() {
            continue;
        }
        if ch == '.' {
            if prev_dot || out.is_empty() {
                continue;
            }
            prev_dot = true;
            out.push(ch);
        } else {
            prev_dot = false;
            out.push(ch);
        }
    }
    let cleaned = out.trim_end_matches('.');
    truncate_utf8_bytes(cleaned, 24)
}

/// 将完整文件名拆分为 `(主名, 扩展名)`，优先识别特殊点文件（如 `.env`、`.env.local`）与已登记复合后缀（如 `types.d.ts`）。
pub fn split_filename_stem_and_ext(filename: &str) -> (String, String) {
    let trimmed = filename.trim();
    if trimmed.is_empty() {
        return (String::new(), String::new());
    }

    // 点开头的配置文件（.env, .env.local, .gitignore, .npmrc）整体作为主名，不拆分后缀
    if trimmed.starts_with('.') {
        return (trimmed.to_string(), String::new());
    }

    let lower = trimmed.to_ascii_lowercase();
    for compound in COMPOUND_EXTENSIONS {
        let suffix = format!(".{compound}");
        if lower.len() > suffix.len() && lower.ends_with(&suffix) {
            let cut = trimmed.len() - suffix.len();
            return (trimmed[..cut].to_string(), trimmed[cut + 1..].to_string());
        }
    }

    if let Some(dot) = trimmed.rfind('.') {
        if dot > 0 && dot + 1 < trimmed.len() {
            return (trimmed[..dot].to_string(), trimmed[dot + 1..].to_string());
        }
    }

    (trimmed.to_string(), String::new())
}

/// 校验用户手动输入的文件名（支持 `.env`、`Makefile`、`.gitignore`、`types.d.ts` 等）。
pub fn validate_explicit_filename(raw_name: &str) -> Result<String, CoreError> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err(CoreError::InvalidFileName(
            "文件名不能为空或特殊目录名".into(),
        ));
    }
    if trimmed.chars().any(is_forbidden_filename_char) {
        return Err(CoreError::InvalidFileName(
            "文件名不能包含路径分隔符、控制字符或系统保留符号".into(),
        ));
    }
    if trimmed.ends_with('.') || trimmed.ends_with(' ') {
        return Err(CoreError::InvalidFileName(
            "文件名不能以句点或空格结尾".into(),
        ));
    }
    if is_windows_reserved_name(trimmed) {
        return Err(CoreError::InvalidFileName(format!(
            "“{trimmed}”为系统保留名称，请换一个文件名"
        )));
    }
    if trimmed.len() > 200 {
        return Err(CoreError::InvalidFileName(
            "文件名过长，请控制在 200 字节内".into(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn format_timestamp_stem(prefix: &str, date_format: &str, now: DateTime<Local>) -> String {
    let safe_prefix =
        sanitize_filename_stem(prefix, 40).unwrap_or_else(|| DEFAULT_NAMING_PREFIX.to_string());
    // 使用 chrono DelayedFormat 的安全降级：若自定义格式无效则回退默认格式
    let formatted_date = std::panic::catch_unwind(|| now.format(date_format).to_string())
        .ok()
        .and_then(|s| sanitize_filename_stem(&s, 64))
        .unwrap_or_else(|| now.format(DEFAULT_NAMING_DATE_FORMAT).to_string());

    sanitize_filename_stem(&format!("{safe_prefix} {formatted_date}"), MAX_STEM_BYTES)
        .unwrap_or_else(|| {
            format!(
                "{DEFAULT_NAMING_PREFIX} {}",
                now.format(DEFAULT_NAMING_DATE_FORMAT)
            )
        })
}

fn extract_first_non_empty_line_stem(content: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // 兼容 Markdown 标题行 `# 标题`
        let without_heading = trimmed.trim_start_matches('#').trim();
        let candidate = if without_heading.is_empty() {
            trimmed
        } else {
            without_heading
        };
        return sanitize_filename_stem(candidate, MAX_STEM_BYTES);
    }
    None
}

/// 仅生成候选主名，不附带全局扩展名，确保最终后缀由用户选择决定而不被全局 `default_extension` 覆盖。
pub fn generate_candidate_stem(
    content: &str,
    settings: &AppSettings,
    now: DateTime<Local>,
    next_seq: u32,
) -> String {
    let prefix = if settings.naming_prefix.trim().is_empty() {
        DEFAULT_NAMING_PREFIX
    } else {
        settings.naming_prefix.trim()
    };

    match settings.naming_rule {
        NamingRule::Timestamp => format_timestamp_stem(prefix, DEFAULT_NAMING_DATE_FORMAT, now),
        NamingRule::CustomTemplate => {
            format_timestamp_stem(prefix, &settings.naming_date_format, now)
        }
        NamingRule::FirstNonEmptyLine => extract_first_non_empty_line_stem(content)
            .unwrap_or_else(|| format_timestamp_stem(prefix, DEFAULT_NAMING_DATE_FORMAT, now)),
        NamingRule::Sequential => {
            let safe_prefix = sanitize_filename_stem(prefix, 60)
                .unwrap_or_else(|| DEFAULT_NAMING_PREFIX.to_string());
            let seq = next_seq.max(1);
            format!("{safe_prefix} {seq:03}")
        }
    }
}

pub fn generate_auto_filename(
    content: &str,
    settings: &AppSettings,
    now: DateTime<Local>,
    next_seq: u32,
) -> GeneratedFilename {
    generate_auto_filename_with_ext(content, settings, now, next_seq, None)
}

pub fn generate_auto_filename_with_ext(
    content: &str,
    settings: &AppSettings,
    now: DateTime<Local>,
    next_seq: u32,
    ext_override: Option<&str>,
) -> GeneratedFilename {
    let ext = match ext_override {
        Some(custom) => normalize_extension(custom),
        None if settings.default_format_id.as_deref() == Some("exact") => String::new(),
        None => normalize_extension(&settings.default_extension),
    };
    let stem = generate_candidate_stem(content, settings, now, next_seq);
    GeneratedFilename {
        stem,
        extension: ext,
    }
}

pub fn candidate_with_counter(stem: &str, ext: &str, attempt: u32) -> String {
    let numbered_stem = if attempt == 0 {
        stem.to_string()
    } else {
        format!("{stem} ({})", attempt + 1)
    };
    if ext.is_empty() {
        numbered_stem
    } else {
        format!("{numbered_stem}.{ext}")
    }
}

/// 在目标目录内探测一个当前尚未占用的顺延文件名（如 `月度汇总 (2).sql`、`types (2).d.ts`）。
pub fn suggest_non_conflicting_name(dir: &Path, raw_filename: &str) -> String {
    let (stem, ext) = split_filename_stem_and_ext(raw_filename);
    for attempt in 1u32..10_000 {
        let candidate = candidate_with_counter(&stem, &ext, attempt);
        if !dir.join(&candidate).exists() {
            return candidate;
        }
    }
    candidate_with_counter(&stem, &ext, 1)
}

pub fn preview_next_save_path(
    settings: &AppSettings,
    system_documents_dir: &Path,
    now: DateTime<Local>,
) -> String {
    let dir = settings.effective_default_save_dir(system_documents_dir);
    if let Some(exact_name) = exact_filename_for_format_id(settings.default_format_id.as_deref()) {
        return dir.join(exact_name).to_string_lossy().into_owned();
    }
    let sample_content = match settings.naming_rule {
        NamingRule::FirstNonEmptyLine => "首行标题",
        _ => "",
    };
    let generated = generate_auto_filename(sample_content, settings, now, 1);
    dir.join(generated.full_name())
        .to_string_lossy()
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn sample_time() -> DateTime<Local> {
        Local.with_ymd_and_hms(2026, 5, 8, 14, 30, 8).unwrap()
    }

    #[test]
    fn sanitize_strips_separators_and_windows_reserved() {
        assert_eq!(
            sanitize_filename_stem("  ../../周会:纪要/记录*?.  ", 120),
            Some("周会 纪要 记录".to_string())
        );
        assert_eq!(sanitize_filename_stem("CON", 120), None);
        assert_eq!(sanitize_filename_stem("nul.txt", 120), None);
        assert_eq!(sanitize_filename_stem("...", 120), None);
    }

    #[test]
    fn normalize_extension_preserves_compound_dot() {
        assert_eq!(normalize_extension(".d.ts"), "d.ts");
        assert_eq!(normalize_extension("d.ts"), "d.ts");
        assert_eq!(normalize_extension("..sql.."), "sql");
        assert_eq!(normalize_extension("a..b"), "a.b");
    }

    #[test]
    fn split_handles_compound_dotfiles_and_uppercase() {
        assert_eq!(
            split_filename_stem_and_ext("types.d.ts"),
            ("types".into(), "d.ts".into())
        );
        assert_eq!(
            split_filename_stem_and_ext("report.v2.SQL"),
            ("report.v2".into(), "SQL".into())
        );
        assert_eq!(
            split_filename_stem_and_ext(".env.local"),
            (".env.local".into(), "".into())
        );
        assert_eq!(
            split_filename_stem_and_ext("Dockerfile"),
            ("Dockerfile".into(), "".into())
        );
    }

    #[test]
    fn explicit_filename_supports_dotfiles_and_makefile() {
        assert_eq!(validate_explicit_filename(".env").unwrap(), ".env");
        assert_eq!(validate_explicit_filename("Makefile").unwrap(), "Makefile");
        assert_eq!(
            validate_explicit_filename(".gitignore").unwrap(),
            ".gitignore"
        );
        assert!(validate_explicit_filename("../secret.txt").is_err());
        assert!(validate_explicit_filename("COM1").is_err());
        assert!(validate_explicit_filename("trailing.").is_err());
    }

    #[test]
    fn blocked_office_extensions_detected() {
        assert!(is_blocked_office_filename("report.docx"));
        assert!(is_blocked_office_filename("sheet.XLSX"));
        assert!(is_blocked_office_filename("doc.pdf"));
        assert!(!is_blocked_office_filename("mapper.xml"));
        assert!(!is_blocked_office_filename("query.sql"));
    }

    #[test]
    fn first_line_rule_and_conflict_numbering() {
        let settings = AppSettings {
            naming_rule: NamingRule::FirstNonEmptyLine,
            ..Default::default()
        };

        let gen = generate_auto_filename("\n\n  周会纪要\n正文内容", &settings, sample_time(), 1);
        assert_eq!(gen.full_name(), "周会纪要.txt");
        assert_eq!(
            candidate_with_counter(&gen.stem, &gen.extension, 1),
            "周会纪要 (2).txt"
        );

        // 覆盖扩展名时不得被全局 default_extension 回写为 txt
        let sql_gen = generate_auto_filename_with_ext(
            "\n\n  月度汇总\nSELECT 1;",
            &settings,
            sample_time(),
            1,
            Some("sql"),
        );
        assert_eq!(sql_gen.full_name(), "月度汇总.sql");

        // 空内容与非法首行必须回退到时间命名
        let fallback = generate_auto_filename("   \n\t", &settings, sample_time(), 1);
        assert_eq!(fallback.full_name(), "随记 2026-05-08 14-30-08.txt");
    }

    #[test]
    fn utf8_truncation_never_splits_multibyte_chars() {
        let long_cn = "汉字".repeat(50);
        let sanitized = sanitize_filename_stem(&long_cn, 25).unwrap();
        assert!(sanitized.len() <= 25);
        assert!(sanitized.chars().all(|c| c == '汉' || c == '字'));
    }

    #[test]
    fn preview_next_save_path_shows_exact_filename_for_dockerfile_and_makefile() {
        let s = AppSettings {
            default_format_id: Some("dockerfile".into()),
            default_extension: String::new(),
            ..Default::default()
        }
        .sanitized();
        let preview =
            preview_next_save_path(&s, Path::new("/Users/tester/Documents"), sample_time());
        assert!(
            preview.ends_with("Dockerfile"),
            "expected Dockerfile preview, got: {preview}"
        );
    }
}
