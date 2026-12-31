use std::path::Path;

use frostnote_core::is_blocked_office_filename;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsupportedFileDetection {
    /// "office" | "binary_plist" | "binary"
    pub kind: String,
    pub reason: String,
}

/// 检测办公格式、二进制 PLIST 与非文本二进制文件。
/// 关键约束：
/// - 文本 XML PLIST（`<?xml`）必须放行，仅拦截 `bplist00` 二进制 PLIST；
/// - 检测二进制必须先排除 UTF-16 LE/BE（含 BOM 或典型 UTF-16 偶/奇零字节模式），不能仅凭零字节误杀 UTF-16 文本。
pub fn detect_unsupported_file(path: &Path, sample: &[u8]) -> Option<UnsupportedFileDetection> {
    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    // 1. 二进制 PLIST（魔数 bplist00）
    if sample.starts_with(b"bplist00") || sample.starts_with(b"bplist") {
        return Some(UnsupportedFileDetection {
            kind: "binary_plist".to_string(),
            reason: "检测到二进制属性列表（Binary PLIST），此格式暂不支持直接文本编辑，请使用系统应用查看或转换后再打开。".to_string(),
        });
    }

    // 2. 办公文档（Word / Excel / PowerPoint / PDF / Pages / Numbers / Keynote）
    if is_blocked_office_filename(file_name) || sample.starts_with(b"%PDF-") {
        let label = match ext.as_str() {
            "pdf" => "PDF 文档",
            "docx" | "doc" => "Word 文档",
            "xlsx" | "xls" => "Excel 表格",
            "pptx" | "ppt" => "PowerPoint 演示文稿",
            "pages" => "Pages 文稿",
            "numbers" => "Numbers 表格",
            "key" => "Keynote 演示文稿",
            _ => "办公文档",
        };
        return Some(UnsupportedFileDetection {
            kind: "office".to_string(),
            reason: format!(
                "{label}属于富文本/容器格式，此格式暂不支持直接编辑。可使用系统默认应用打开查看。"
            ),
        });
    }

    // OLE2 复合文档魔数（老版 Office 等）
    if sample.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
        return Some(UnsupportedFileDetection {
            kind: "office".to_string(),
            reason: "检测到复合二进制办公文档，此格式暂不支持直接编辑。".to_string(),
        });
    }

    if sample.is_empty() {
        return None;
    }

    // 3. 放行带 BOM 的 UTF-16 / UTF-8 文本
    if sample.starts_with(&[0xFF, 0xFE])
        || sample.starts_with(&[0xFE, 0xFF])
        || sample.starts_with(&[0xEF, 0xBB, 0xBF])
    {
        return None;
    }

    // 4. 排除无 BOM 但呈现清晰 UTF-16 文本特征的文件
    if looks_like_utf16_text(sample) {
        return None;
    }

    // 5. 检查二进制零字节（常见可执行文件、图片、归档包等）
    let probe = &sample[..sample.len().min(8192)];
    let nul_count = probe.iter().filter(|&&b| b == 0).count();
    if nul_count > 0 {
        return Some(UnsupportedFileDetection {
            kind: "binary".to_string(),
            reason: "检测到二进制文件内容，此格式暂不支持直接文本编辑，避免以乱码写回损坏原文件。"
                .to_string(),
        });
    }

    None
}

fn looks_like_utf16_text(sample: &[u8]) -> bool {
    let probe = &sample[..sample.len().min(512)];
    if probe.len() < 4 || !probe.len().is_multiple_of(2) {
        return false;
    }
    let pairs = probe.len() / 2;
    let mut even_zero = 0usize;
    let mut odd_zero = 0usize;
    let mut printable_le = 0usize;
    let mut printable_be = 0usize;

    for chunk in probe.as_chunks::<2>().0 {
        let a = chunk[0];
        let b = chunk[1];
        if a == 0 {
            even_zero += 1;
        }
        if b == 0 {
            odd_zero += 1;
        }
        if b == 0 && (a == b'\n' || a == b'\r' || a == b'\t' || (0x20..=0x7E).contains(&a)) {
            printable_le += 1;
        }
        if a == 0 && (b == b'\n' || b == b'\r' || b == b'\t' || (0x20..=0x7E).contains(&b)) {
            printable_be += 1;
        }
    }

    let le_like =
        odd_zero * 10 >= pairs * 6 && even_zero * 10 <= pairs && printable_le * 10 >= pairs * 5;
    let be_like =
        even_zero * 10 >= pairs * 6 && odd_zero * 10 <= pairs && printable_be * 10 >= pairs * 5;
    le_like || be_like
}

/// 解析 XML 头部 `<?xml ... encoding="..." ?>` 声明的编码名（仅读取，绝不改原文）。
pub fn extract_xml_declared_encoding(text: &str) -> Option<String> {
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    if !trimmed.starts_with("<?xml") {
        return None;
    }
    let end = trimmed.find("?>")?;
    let decl = &trimmed[..end];
    let lower = decl.to_ascii_lowercase();
    let idx = lower.find("encoding")?;
    let after = &decl[idx + "encoding".len()..];
    let eq = after.find('=')?;
    let val_part = after[eq + 1..].trim_start();
    let quote = val_part.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let rest = &val_part[1..];
    let close = rest.find(quote)?;
    let enc = rest[..close].trim();
    if enc.is_empty() {
        None
    } else {
        Some(enc.to_string())
    }
}

pub fn is_rtf_document(path: &Path, text: &str) -> bool {
    let is_rtf_ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.eq_ignore_ascii_case("rtf"))
        .unwrap_or(false);
    is_rtf_ext || text.trim_start().starts_with("{\\rtf")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_office_pdf_and_binary_plist_but_allows_xml_plist_and_utf16() {
        assert_eq!(
            detect_unsupported_file(Path::new("demo.pdf"), b"%PDF-1.7\n")
                .unwrap()
                .kind,
            "office"
        );
        assert_eq!(
            detect_unsupported_file(Path::new("report.docx"), b"PK\x03\x04")
                .unwrap()
                .kind,
            "office"
        );
        assert_eq!(
            detect_unsupported_file(Path::new("Info.plist"), b"bplist00\x01\x02")
                .unwrap()
                .kind,
            "binary_plist"
        );
        // 文本 XML PLIST 必须放行
        assert!(detect_unsupported_file(
            Path::new("Info.plist"),
            b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist></plist>"
        )
        .is_none());

        // 带 BOM 的 UTF-16 必须放行（不能被零字节误判为二进制）
        let mut utf16 = vec![0xFF, 0xFE];
        for u in "SELECT * FROM users;".encode_utf16() {
            utf16.extend_from_slice(&u.to_le_bytes());
        }
        assert!(detect_unsupported_file(Path::new("query.sql"), &utf16).is_none());

        // 无 BOM 的 UTF-16 LE 文本也应放行
        let mut utf16_no_bom = Vec::new();
        for u in "Hello FrostNote\nLine 2\n".encode_utf16() {
            utf16_no_bom.extend_from_slice(&u.to_le_bytes());
        }
        assert!(detect_unsupported_file(Path::new("note.txt"), &utf16_no_bom).is_none());
    }

    #[test]
    fn extracts_xml_declared_encoding() {
        assert_eq!(
            extract_xml_declared_encoding("<?xml version=\"1.0\" encoding=\"GBK\"?>\n<root/>"),
            Some("GBK".to_string())
        );
        assert_eq!(
            extract_xml_declared_encoding("<?xml version='1.0' encoding='UTF-8'?>\n<mapper/>"),
            Some("UTF-8".to_string())
        );
        assert_eq!(extract_xml_declared_encoding("<root/>"), None);
    }
}
