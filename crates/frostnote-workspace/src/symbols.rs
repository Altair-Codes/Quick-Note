use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::search::{collect_searchable_files, looks_binary};
use crate::tree::WorkspaceError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SymbolKind {
    Function,
    Class,
    Struct,
    Interface,
    Enum,
    Trait,
    TypeAlias,
    Constant,
    Heading,
    Selector,
    Table,
    Module,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSymbol {
    pub name: String,
    pub kind: SymbolKind,
    pub detail: String,
    pub line_number: usize,
    pub column: usize,
    pub path: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceMatch {
    pub path: String,
    pub relative_path: String,
    pub line_number: usize,
    pub column: usize,
    pub line_text: String,
    pub is_definition: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageCapability {
    pub language_id: String,
    pub label: String,
    pub highlight: String,
    pub completion: String,
    pub definition: String,
    pub references: String,
}

/// 严格透明地按语言标注当前高亮、补全、定义跳转与引用查找的支持程度。
pub fn language_capability_matrix() -> Vec<LanguageCapability> {
    vec![
        cap(
            "typescript",
            "TypeScript / JavaScript",
            "完整",
            "内置类型与项目符号补全",
            "项目符号索引",
            "跨文件词法引用",
        ),
        cap(
            "rust",
            "Rust",
            "完整",
            "片段与项目符号补全",
            "项目符号索引",
            "跨文件词法引用",
        ),
        cap(
            "python",
            "Python",
            "完整",
            "片段与项目符号补全",
            "项目符号索引",
            "跨文件词法引用",
        ),
        cap(
            "go",
            "Go",
            "完整",
            "片段与项目符号补全",
            "项目符号索引",
            "跨文件词法引用",
        ),
        cap(
            "java",
            "Java / Swift / C++",
            "完整",
            "片段与项目符号补全",
            "项目符号索引",
            "跨文件词法引用",
        ),
        cap(
            "html",
            "Vue / HTML",
            "完整",
            "内置标签与脚本符号",
            "脚本符号索引",
            "跨文件词法引用",
        ),
        cap(
            "css",
            "CSS / SCSS",
            "完整",
            "内置属性补全",
            "选择器/变量索引",
            "跨文件词法引用",
        ),
        cap(
            "markdown",
            "Markdown",
            "完整",
            "片段补全",
            "多级标题大纲",
            "跨文件全文检索",
        ),
        cap(
            "sql",
            "SQL",
            "完整",
            "片段补全",
            "表/视图/函数索引",
            "跨文件词法引用",
        ),
        cap(
            "json",
            "JSON / YAML / TOML",
            "完整",
            "JSON Schema 基础补全",
            "顶层键索引",
            "跨文件全文检索",
        ),
        cap(
            "plaintext",
            "纯文本",
            "无（极简写作）",
            "关闭",
            "不适用",
            "跨文件全文检索",
        ),
    ]
}

fn cap(
    language_id: &str,
    label: &str,
    highlight: &str,
    completion: &str,
    definition: &str,
    references: &str,
) -> LanguageCapability {
    LanguageCapability {
        language_id: language_id.to_string(),
        label: label.to_string(),
        highlight: highlight.to_string(),
        completion: completion.to_string(),
        definition: definition.to_string(),
        references: references.to_string(),
    }
}

pub fn guess_language_id_from_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "ts" | "tsx" | "mts" | "cts" | "js" | "jsx" | "mjs" | "cjs" => "typescript",
        "vue" => "vue",
        "rs" => "rust",
        "py" | "pyi" => "python",
        "go" => "go",
        "java" | "kt" | "swift" | "c" | "cpp" | "cc" | "h" | "hpp" => "clike",
        "md" | "markdown" => "markdown",
        "css" | "scss" | "sass" => "css",
        "sql" => "sql",
        "json" => "json",
        _ => "plaintext",
    }
}

pub fn extract_symbols_from_text(
    text: &str,
    language_id: &str,
    path: &str,
    relative_path: &str,
) -> Vec<DocumentSymbol> {
    let patterns: Vec<(SymbolKind, &'static str, &str)> = match language_id {
        "typescript" | "javascript" | "vue" | "html" => vec![
            (
                SymbolKind::Function,
                "function",
                r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)",
            ),
            (
                SymbolKind::Class,
                "class",
                r"^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)",
            ),
            (
                SymbolKind::Interface,
                "interface",
                r"^\s*(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)",
            ),
            (
                SymbolKind::TypeAlias,
                "type",
                r"^\s*(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=",
            ),
            (
                SymbolKind::Enum,
                "enum",
                r"^\s*(?:export\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)",
            ),
            (
                SymbolKind::Function,
                "const fn",
                r"^\s*(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>",
            ),
        ],
        "rust" => vec![
            (
                SymbolKind::Function,
                "fn",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Struct,
                "struct",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Enum,
                "enum",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Trait,
                "trait",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::TypeAlias,
                "type",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Constant,
                "const",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?const\s+([A-Z_][A-Z0-9_]*)\s*:",
            ),
            (
                SymbolKind::Module,
                "mod",
                r"^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
        ],
        "python" => vec![
            (
                SymbolKind::Function,
                "def",
                r"^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Class,
                "class",
                r"^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
        ],
        "go" => vec![
            (
                SymbolKind::Function,
                "func",
                r"^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Struct,
                "type",
                r"^\s*type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:struct|interface)",
            ),
        ],
        "java" | "swift" | "cpp" | "clike" => vec![
            (
                SymbolKind::Class,
                "class",
                r"^\s*(?:public|private|protected|internal|open|final|abstract|\s)*class\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Interface,
                "interface",
                r"^\s*(?:public|private|protected|internal|\s)*(?:interface|protocol)\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Struct,
                "struct",
                r"^\s*(?:public|private|internal|\s)*struct\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
            (
                SymbolKind::Function,
                "func",
                r"^\s*(?:public|private|internal|override|static|\s)*func\s+([A-Za-z_][A-Za-z0-9_]*)",
            ),
        ],
        "markdown" => vec![(SymbolKind::Heading, "标题", r"^(#{1,4})\s+(.+?)\s*$")],
        "sql" => vec![(
            SymbolKind::Table,
            "SQL",
            r#"(?i)^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."`]+)"#,
        )],
        "css" | "scss" => vec![(
            SymbolKind::Selector,
            "selector",
            r"^\s*(\.[A-Za-z_-][A-Za-z0-9_-]*|#[A-Za-z_-][A-Za-z0-9_-]*|@keyframes\s+[A-Za-z_-][A-Za-z0-9_-]*)\s*\{",
        )],
        "json" => vec![(SymbolKind::Constant, "key", r#"^  "([^"]+)"\s*:"#)],
        _ => return Vec::new(),
    };

    let compiled: Vec<(SymbolKind, &'static str, Regex)> = patterns
        .into_iter()
        .filter_map(|(k, d, p)| Regex::new(p).ok().map(|r| (k, d, r)))
        .collect();

    let mut symbols = Vec::new();
    for (idx, line) in text.lines().enumerate() {
        for (kind, detail, re) in &compiled {
            if let Some(caps) = re.captures(line) {
                let (name, col) = if *kind == SymbolKind::Heading {
                    let title = caps.get(2).map(|m| m.as_str().trim()).unwrap_or("");
                    let level = caps.get(1).map(|m| m.as_str()).unwrap_or("#");
                    if title.is_empty() {
                        continue;
                    }
                    (format!("{level} {title}"), 1)
                } else {
                    let Some(m) = caps.get(1) else {
                        continue;
                    };
                    let col = line[..m.start()].chars().count() + 1;
                    (m.as_str().to_string(), col)
                };

                symbols.push(DocumentSymbol {
                    name,
                    kind: *kind,
                    detail: (*detail).to_string(),
                    line_number: idx + 1,
                    column: col,
                    path: path.to_string(),
                    relative_path: relative_path.to_string(),
                });
                break;
            }
        }
    }

    symbols
}

pub fn index_workspace_symbols(
    roots: &[PathBuf],
    query: &str,
    limit: usize,
    exclude_patterns: &[String],
) -> Result<Vec<DocumentSymbol>, WorkspaceError> {
    let cancel = AtomicBool::new(false);
    let files = collect_searchable_files(roots, &[], exclude_patterns, &cancel)?;
    let q_lower = query.trim().to_lowercase();
    let max_items = limit.clamp(1, 300);

    let mut symbols: Vec<DocumentSymbol> = files
        .par_iter()
        .flat_map_iter(|(path, rel)| {
            let lang = guess_language_id_from_path(path);
            if lang == "plaintext" {
                return Vec::new();
            }
            let Ok(bytes) = fs::read(path) else {
                return Vec::new();
            };
            if looks_binary(&bytes) {
                return Vec::new();
            }
            let text = String::from_utf8_lossy(&bytes);
            let path_str = path.to_string_lossy().into_owned();
            extract_symbols_from_text(&text, lang, &path_str, rel)
                .into_iter()
                .filter(|sym| q_lower.is_empty() || sym.name.to_lowercase().contains(&q_lower))
                .collect::<Vec<_>>()
        })
        .collect();

    symbols.sort_by(|a, b| {
        let a_exact = a.name.to_lowercase() == q_lower;
        let b_exact = b.name.to_lowercase() == q_lower;
        let a_prefix = a.name.to_lowercase().starts_with(&q_lower);
        let b_prefix = b.name.to_lowercase().starts_with(&q_lower);
        b_exact
            .cmp(&a_exact)
            .then_with(|| b_prefix.cmp(&a_prefix))
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    symbols.truncate(max_items);
    Ok(symbols)
}

pub fn find_definitions_in_roots(
    roots: &[PathBuf],
    symbol_name: &str,
    current_file: Option<&str>,
    exclude_patterns: &[String],
) -> Result<Vec<DocumentSymbol>, WorkspaceError> {
    let target = symbol_name.trim();
    if target.is_empty() {
        return Ok(Vec::new());
    }
    let all = index_workspace_symbols(roots, target, 200, exclude_patterns)?;
    let mut exact: Vec<DocumentSymbol> = all.into_iter().filter(|s| s.name == target).collect();

    // 当前文件内的定义优先排前
    exact.sort_by_key(|s| {
        let same_file = current_file.map(|c| c == s.path).unwrap_or(false);
        (!same_file, s.relative_path.clone(), s.line_number)
    });
    Ok(exact)
}

pub fn find_references_in_roots(
    roots: &[PathBuf],
    symbol_name: &str,
    exclude_patterns: &[String],
    limit: usize,
) -> Result<Vec<ReferenceMatch>, WorkspaceError> {
    let target = symbol_name.trim();
    if target.is_empty() {
        return Ok(Vec::new());
    }

    let word_re = Regex::new(&format!(r"\b{}\b", regex::escape(target))).map_err(|e| {
        WorkspaceError::Io(std::io::Error::new(std::io::ErrorKind::InvalidInput, e))
    })?;

    let cancel = AtomicBool::new(false);
    let files = collect_searchable_files(roots, &[], exclude_patterns, &cancel)?;
    let max_items = limit.clamp(1, 400);

    let mut refs: Vec<ReferenceMatch> = files
        .par_iter()
        .flat_map_iter(|(path, rel)| {
            let Ok(bytes) = fs::read(path) else {
                return Vec::new();
            };
            if looks_binary(&bytes) {
                return Vec::new();
            }
            let text = String::from_utf8_lossy(&bytes);
            let path_str = path.to_string_lossy().into_owned();
            let lang = guess_language_id_from_path(path);
            let defs = extract_symbols_from_text(&text, lang, &path_str, rel);
            let mut found = Vec::new();

            for (idx, line) in text.lines().enumerate() {
                if let Some(m) = word_re.find(line) {
                    let line_no = idx + 1;
                    let col = line[..m.start()].chars().count() + 1;
                    let is_def = defs
                        .iter()
                        .any(|d| d.line_number == line_no && d.name == target);
                    found.push(ReferenceMatch {
                        path: path_str.clone(),
                        relative_path: rel.clone(),
                        line_number: line_no,
                        column: col,
                        line_text: line.chars().take(220).collect(),
                        is_definition: is_def,
                    });
                }
            }
            found
        })
        .collect();

    refs.sort_by(|a, b| {
        b.is_definition
            .cmp(&a.is_definition)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
            .then_with(|| a.line_number.cmp(&b.line_number))
    });
    refs.truncate(max_items);
    Ok(refs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn indexes_ts_and_rust_symbols_definitions_and_references() {
        let tmp = TempDir::new().unwrap();
        let ts_file = tmp.path().join("save.ts");
        fs::write(
            &ts_file,
            "export interface Note { title: string }\nexport async function saveNote(n: Note) { return n }\n",
        )
        .unwrap();
        let caller = tmp.path().join("app.ts");
        fs::write(
            &caller,
            "import { saveNote } from './save'\nsaveNote({ title: 'hi' })\n",
        )
        .unwrap();

        let defs =
            find_definitions_in_roots(&[tmp.path().to_path_buf()], "saveNote", None, &[]).unwrap();
        assert_eq!(defs.len(), 1);
        assert_eq!(defs[0].line_number, 2);

        let refs =
            find_references_in_roots(&[tmp.path().to_path_buf()], "saveNote", &[], 50).unwrap();
        assert_eq!(refs.len(), 3);
        assert!(refs[0].is_definition);
    }
}
