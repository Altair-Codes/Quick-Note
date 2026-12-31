use encoding_rs::{GB18030, GBK, UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde::{Deserialize, Serialize};

use crate::error::CoreError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EncodingSpec {
    #[default]
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
    Gb18030,
    Gbk,
    Windows1252,
}

impl EncodingSpec {
    pub fn display_label(&self) -> &'static str {
        match self {
            Self::Utf8 => "UTF-8",
            Self::Utf8Bom => "UTF-8 BOM",
            Self::Utf16Le => "UTF-16 LE",
            Self::Utf16Be => "UTF-16 BE",
            Self::Gb18030 => "GB18030",
            Self::Gbk => "GBK",
            Self::Windows1252 => "Windows-1252",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LineEnding {
    #[default]
    Lf,
    Crlf,
}

impl LineEnding {
    pub fn display_label(&self) -> &'static str {
        match self {
            Self::Lf => "LF",
            Self::Crlf => "CRLF",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedText {
    /// 统一归一化为 LF，供编辑器内部渲染
    pub text: String,
    pub encoding: EncodingSpec,
    pub line_ending: LineEnding,
    pub had_replacement: bool,
    pub has_mixed_line_endings: bool,
}

pub fn detect_line_ending_details(raw_text: &str) -> (LineEnding, bool) {
    let mut crlf_count = 0usize;
    let mut lf_only_count = 0usize;
    let mut cr_only_count = 0usize;
    let bytes = raw_text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\r' {
            if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                crlf_count += 1;
                i += 2;
                continue;
            }
            cr_only_count += 1;
        } else if bytes[i] == b'\n' {
            lf_only_count += 1;
        }
        i += 1;
    }
    let mixed = (crlf_count > 0 && lf_only_count > 0) || cr_only_count > 0;
    let dominant = if crlf_count > 0 && crlf_count >= lf_only_count {
        LineEnding::Crlf
    } else {
        LineEnding::Lf
    };
    (dominant, mixed)
}

pub fn detect_line_ending(raw_text: &str) -> LineEnding {
    detect_line_ending_details(raw_text).0
}

pub fn normalize_to_lf(raw_text: &str) -> String {
    if !raw_text.contains('\r') {
        return raw_text.to_string();
    }
    raw_text.replace("\r\n", "\n").replace('\r', "\n")
}

pub fn apply_line_ending(lf_text: &str, line_ending: LineEnding) -> String {
    let normalized = normalize_to_lf(lf_text);
    match line_ending {
        LineEnding::Lf => normalized,
        LineEnding::Crlf => normalized.replace('\n', "\r\n"),
    }
}

pub fn decode_bytes(bytes: &[u8], forced: Option<EncodingSpec>) -> DecodedText {
    let (encoding, raw_text, had_replacement) = if let Some(spec) = forced {
        decode_with_spec(bytes, spec)
    } else if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let (cow, had_err) = decode_utf8_slice(&bytes[3..]);
        (EncodingSpec::Utf8Bom, cow, had_err)
    } else if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, had_err) = UTF_16LE.decode(&bytes[2..]);
        (EncodingSpec::Utf16Le, cow.into_owned(), had_err)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, had_err) = UTF_16BE.decode(&bytes[2..]);
        (EncodingSpec::Utf16Be, cow.into_owned(), had_err)
    } else if let Ok(valid_utf8) = std::str::from_utf8(bytes) {
        (EncodingSpec::Utf8, valid_utf8.to_string(), false)
    } else {
        // 非法 UTF-8 字节流，优先按 GB18030 解码（兼容中文 GBK/GB2312/GB18030 文档）
        let (cow, _, had_err) = GB18030.decode(bytes);
        if !had_err {
            (EncodingSpec::Gb18030, cow.into_owned(), false)
        } else {
            let (win_cow, _, win_err) = WINDOWS_1252.decode(bytes);
            (EncodingSpec::Windows1252, win_cow.into_owned(), win_err)
        }
    };

    let (line_ending, has_mixed_line_endings) = detect_line_ending_details(&raw_text);
    let text = normalize_to_lf(&raw_text);
    DecodedText {
        text,
        encoding,
        line_ending,
        had_replacement,
        has_mixed_line_endings,
    }
}

fn decode_utf8_slice(slice: &[u8]) -> (String, bool) {
    match std::str::from_utf8(slice) {
        Ok(s) => (s.to_string(), false),
        Err(_) => (String::from_utf8_lossy(slice).into_owned(), true),
    }
}

fn decode_with_spec(bytes: &[u8], spec: EncodingSpec) -> (EncodingSpec, String, bool) {
    match spec {
        EncodingSpec::Utf8 => {
            let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
            let (s, err) = decode_utf8_slice(stripped);
            (EncodingSpec::Utf8, s, err)
        }
        EncodingSpec::Utf8Bom => {
            let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
            let (s, err) = decode_utf8_slice(stripped);
            (EncodingSpec::Utf8Bom, s, err)
        }
        EncodingSpec::Utf16Le => {
            let stripped = bytes.strip_prefix(&[0xFF, 0xFE]).unwrap_or(bytes);
            let (cow, _, err) = UTF_16LE.decode(stripped);
            (EncodingSpec::Utf16Le, cow.into_owned(), err)
        }
        EncodingSpec::Utf16Be => {
            let stripped = bytes.strip_prefix(&[0xFE, 0xFF]).unwrap_or(bytes);
            let (cow, _, err) = UTF_16BE.decode(stripped);
            (EncodingSpec::Utf16Be, cow.into_owned(), err)
        }
        EncodingSpec::Gb18030 => {
            let (cow, _, err) = GB18030.decode(bytes);
            (EncodingSpec::Gb18030, cow.into_owned(), err)
        }
        EncodingSpec::Gbk => {
            let (cow, _, err) = GBK.decode(bytes);
            (EncodingSpec::Gbk, cow.into_owned(), err)
        }
        EncodingSpec::Windows1252 => {
            let (cow, _, err) = WINDOWS_1252.decode(bytes);
            (EncodingSpec::Windows1252, cow.into_owned(), err)
        }
    }
}

/// 严格无损编码：若目标编码无法表示任意字符，拒绝有损写入并返回首个无法表示的样例字符。
pub fn encode_text_strict(
    lf_text: &str,
    encoding: EncodingSpec,
    line_ending: LineEnding,
) -> Result<Vec<u8>, CoreError> {
    let payload = apply_line_ending(lf_text, line_ending);
    match encoding {
        EncodingSpec::Utf8 => Ok(payload.into_bytes()),
        EncodingSpec::Utf8Bom => {
            let mut out = Vec::with_capacity(3 + payload.len());
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(payload.as_bytes());
            Ok(out)
        }
        EncodingSpec::Utf16Le => {
            let mut out = Vec::with_capacity(2 + payload.len() * 2);
            out.extend_from_slice(&[0xFF, 0xFE]);
            for unit in payload.encode_utf16() {
                out.extend_from_slice(&unit.to_le_bytes());
            }
            Ok(out)
        }
        EncodingSpec::Utf16Be => {
            let mut out = Vec::with_capacity(2 + payload.len() * 2);
            out.extend_from_slice(&[0xFE, 0xFF]);
            for unit in payload.encode_utf16() {
                out.extend_from_slice(&unit.to_be_bytes());
            }
            Ok(out)
        }
        EncodingSpec::Gb18030 => encode_with_rs(&payload, GB18030, encoding),
        EncodingSpec::Gbk => encode_with_rs(&payload, GBK, encoding),
        EncodingSpec::Windows1252 => encode_with_rs(&payload, WINDOWS_1252, encoding),
    }
}

fn encode_with_rs(
    payload: &str,
    enc: &'static encoding_rs::Encoding,
    spec: EncodingSpec,
) -> Result<Vec<u8>, CoreError> {
    let (cow, _, had_errors) = enc.encode(payload);
    if had_errors {
        let sample = find_first_unrepresentable_char(payload, enc)
            .map(|c| c.to_string())
            .unwrap_or_else(|| "?".to_string());
        return Err(CoreError::UnrepresentableEncoding {
            encoding: spec.display_label().to_string(),
            sample,
        });
    }
    Ok(cow.into_owned())
}

fn find_first_unrepresentable_char(
    payload: &str,
    enc: &'static encoding_rs::Encoding,
) -> Option<char> {
    let mut buf = [0u8; 4];
    for ch in payload.chars() {
        let s = ch.encode_utf8(&mut buf);
        let (_, _, had_err) = enc.encode(s);
        if had_err {
            return Some(ch);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_utf8_bom_and_crlf() {
        let original = b"\xEF\xBB\xBF\xE4\xBD\xA0\xE5\xA5\xBD\r\nFrostNote\r\n";
        let decoded = decode_bytes(original, None);
        assert_eq!(decoded.encoding, EncodingSpec::Utf8Bom);
        assert_eq!(decoded.line_ending, LineEnding::Crlf);
        assert_eq!(decoded.text, "你好\nFrostNote\n");

        let encoded =
            encode_text_strict(&decoded.text, decoded.encoding, decoded.line_ending).unwrap();
        assert_eq!(encoded, original);
    }

    #[test]
    fn roundtrip_gb18030_and_crlf() {
        let (gb_bytes, _, had_err) = GB18030.encode("周会纪要\r\n中文编码测试\r\n");
        assert!(!had_err);
        let decoded = decode_bytes(&gb_bytes, None);
        assert_eq!(decoded.encoding, EncodingSpec::Gb18030);
        assert_eq!(decoded.line_ending, LineEnding::Crlf);
        assert_eq!(decoded.text, "周会纪要\n中文编码测试\n");

        let reencoded =
            encode_text_strict(&decoded.text, decoded.encoding, decoded.line_ending).unwrap();
        assert_eq!(reencoded, gb_bytes.as_ref());
    }

    #[test]
    fn roundtrip_utf16_le_and_be() {
        let text = "手记\n第二行";
        for spec in [EncodingSpec::Utf16Le, EncodingSpec::Utf16Be] {
            let bytes = encode_text_strict(text, spec, LineEnding::Lf).unwrap();
            let decoded = decode_bytes(&bytes, None);
            assert_eq!(decoded.encoding, spec);
            assert_eq!(decoded.text, text);
            let reencoded =
                encode_text_strict(&decoded.text, decoded.encoding, decoded.line_ending).unwrap();
            assert_eq!(reencoded, bytes);
        }
    }

    #[test]
    fn reject_lossy_encoding_on_gbk_and_windows1252() {
        let err_gbk = encode_text_strict("测试🚀", EncodingSpec::Gbk, LineEnding::Lf).unwrap_err();
        assert!(matches!(
            err_gbk,
            CoreError::UnrepresentableEncoding { ref sample, .. } if sample == "🚀"
        ));

        let err_win = encode_text_strict("Hello 中文", EncodingSpec::Windows1252, LineEnding::Lf)
            .unwrap_err();
        assert!(matches!(
            err_win,
            CoreError::UnrepresentableEncoding { ref sample, .. } if sample == "中"
        ));
    }
}
