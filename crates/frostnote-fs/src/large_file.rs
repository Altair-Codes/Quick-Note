use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::FsError;
use crate::format_guard::detect_unsupported_file;

pub const LARGE_FILE_BYTES_THRESHOLD: u64 = 15 * 1024 * 1024;
pub const LONG_LINE_BYTES_THRESHOLD: usize = 200 * 1024;
const SAMPLE_SCAN_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileInspection {
    pub path: String,
    pub total_bytes: u64,
    pub max_sampled_line_bytes: usize,
    pub recommend_chunked_preview: bool,
    pub reason: Option<String>,
    pub unsupported_kind: Option<String>,
    pub unsupported_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileChunk {
    pub path: String,
    pub start_offset: u64,
    pub end_offset: u64,
    pub total_bytes: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeFileMatch {
    pub byte_offset: u64,
    pub preview: String,
}

pub fn inspect_file_size(path: &Path) -> Result<LargeFileInspection, FsError> {
    let path_str = path.to_string_lossy().into_owned();
    let file = File::open(path).map_err(|e| FsError::from_io(&path_str, e))?;
    let total_bytes = file
        .metadata()
        .map_err(|e| FsError::from_io(&path_str, e))?
        .len();

    let mut reader = BufReader::new(file);
    let mut sample = vec![0u8; SAMPLE_SCAN_BYTES.min(total_bytes as usize)];
    let n = reader
        .read(&mut sample)
        .map_err(|e| FsError::from_io(&path_str, e))?;
    sample.truncate(n);

    let unsupported = detect_unsupported_file(path, &sample[..sample.len().min(8192)]);

    let mut max_line = 0usize;
    let mut current_line = 0usize;
    for &b in &sample {
        if b == b'\n' {
            if current_line > max_line {
                max_line = current_line;
            }
            current_line = 0;
        } else {
            current_line += 1;
        }
    }
    if current_line > max_line {
        max_line = current_line;
    }

    let (recommend, reason) = if unsupported.is_some() {
        (false, None)
    } else if total_bytes >= LARGE_FILE_BYTES_THRESHOLD {
        let mb = total_bytes as f64 / (1024.0 * 1024.0);
        (
            true,
            Some(format!(
                "文件体积为 {mb:.1} MB，默认启用分块只读预览以避免卡顿（绝不会截断原文件）"
            )),
        )
    } else if max_line >= LONG_LINE_BYTES_THRESHOLD {
        let kb = max_line / 1024;
        (
            true,
            Some(format!(
                "检测到超长单行（超过 {kb} KB），默认启用分块只读预览以保证界面流畅"
            )),
        )
    } else {
        (false, None)
    };

    Ok(LargeFileInspection {
        path: path_str,
        total_bytes,
        max_sampled_line_bytes: max_line,
        recommend_chunked_preview: recommend,
        reason,
        unsupported_kind: unsupported.as_ref().map(|u| u.kind.clone()),
        unsupported_reason: unsupported.map(|u| u.reason),
    })
}

pub fn read_large_file_chunk(
    path: &Path,
    byte_offset: u64,
    max_bytes: usize,
) -> Result<LargeFileChunk, FsError> {
    let path_str = path.to_string_lossy().into_owned();
    let mut file = File::open(path).map_err(|e| FsError::from_io(&path_str, e))?;
    let total_bytes = file
        .metadata()
        .map_err(|e| FsError::from_io(&path_str, e))?
        .len();

    let clamped_start = byte_offset.min(total_bytes);
    file.seek(SeekFrom::Start(clamped_start))
        .map_err(|e| FsError::from_io(&path_str, e))?;

    let to_read = max_bytes
        .clamp(4 * 1024, 1024 * 1024)
        .min((total_bytes - clamped_start) as usize);
    let mut buf = vec![0u8; to_read];
    let n = file
        .read(&mut buf)
        .map_err(|e| FsError::from_io(&path_str, e))?;
    buf.truncate(n);

    // 跳过头部可能落在 UTF-8 续字节（10xxxxxx）上的残片
    let mut trim_head = 0usize;
    if clamped_start > 0 {
        while trim_head < buf.len()
            && trim_head < 4
            && (buf[trim_head] & 0b1100_0000) == 0b1000_0000
        {
            trim_head += 1;
        }
    }
    let slice = &buf[trim_head..];
    let text = String::from_utf8_lossy(slice).into_owned();
    let end_offset = clamped_start + n as u64;

    Ok(LargeFileChunk {
        path: path_str,
        start_offset: clamped_start + trim_head as u64,
        end_offset,
        total_bytes,
        text,
    })
}

/// 恒定内存流式检索大文件（适用于 20MB / 100MB 日志文件）。
pub fn search_large_file_stream(
    path: &Path,
    query: &str,
    case_sensitive: bool,
    max_matches: usize,
) -> Result<Vec<LargeFileMatch>, FsError> {
    if query.is_empty() || max_matches == 0 {
        return Ok(Vec::new());
    }
    let path_str = path.to_string_lossy().into_owned();
    let mut file = File::open(path).map_err(|e| FsError::from_io(&path_str, e))?;

    let needle = if case_sensitive {
        query.to_string()
    } else {
        query.to_lowercase()
    };
    let overlap = query.len().max(64);
    let chunk_size = 512 * 1024usize;
    let mut buf = vec![0u8; chunk_size];
    let mut carry = Vec::<u8>::new();
    let mut file_pos = 0u64;
    let mut matches = Vec::new();

    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| FsError::from_io(&path_str, e))?;
        if n == 0 {
            break;
        }

        let carry_len = carry.len();
        let mut combined = Vec::with_capacity(carry_len + n);
        combined.extend_from_slice(&carry);
        combined.extend_from_slice(&buf[..n]);

        let text = String::from_utf8_lossy(&combined);
        let haystack = if case_sensitive {
            text.as_ref().to_string()
        } else {
            text.to_lowercase()
        };

        let mut search_from = 0usize;
        while let Some(pos) = haystack[search_from..].find(&needle) {
            let abs_in_chunk = search_from + pos;
            let byte_offset = (file_pos.saturating_sub(carry_len as u64)) + abs_in_chunk as u64;
            let is_duplicate = matches
                .last()
                .map(|m: &LargeFileMatch| m.byte_offset == byte_offset)
                .unwrap_or(false);
            if !is_duplicate {
                let preview_start = abs_in_chunk.saturating_sub(30);
                let preview_end = (abs_in_chunk + needle.len() + 60).min(combined.len());
                let preview = String::from_utf8_lossy(&combined[preview_start..preview_end])
                    .replace('\n', " ")
                    .replace('\r', "");
                matches.push(LargeFileMatch {
                    byte_offset,
                    preview,
                });
                if matches.len() >= max_matches {
                    return Ok(matches);
                }
            }
            search_from = abs_in_chunk + needle.len().max(1);
        }

        let keep = combined.len().min(overlap);
        carry.clear();
        carry.extend_from_slice(&combined[combined.len() - keep..]);
        file_pos += n as u64;
    }

    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn detects_long_single_line_json_and_reads_chunks() {
        let mut tmp = NamedTempFile::new().unwrap();
        let long_line = "a".repeat(LONG_LINE_BYTES_THRESHOLD + 1024);
        tmp.write_all(long_line.as_bytes()).unwrap();
        tmp.flush().unwrap();

        let info = inspect_file_size(tmp.path()).unwrap();
        assert!(info.recommend_chunked_preview);
        assert!(info.max_sampled_line_bytes >= LONG_LINE_BYTES_THRESHOLD);

        let chunk = read_large_file_chunk(tmp.path(), 0, 16 * 1024).unwrap();
        assert_eq!(chunk.text.len(), 16 * 1024);
    }

    #[test]
    fn streams_search_matches_across_chunks() {
        let mut tmp = NamedTempFile::new().unwrap();
        tmp.write_all("第一行\n关键日志: FrostNote_Target_123\n末尾".as_bytes())
            .unwrap();
        tmp.flush().unwrap();

        let found = search_large_file_stream(tmp.path(), "frostnote_target", false, 10).unwrap();
        assert_eq!(found.len(), 1);
        assert!(found[0].preview.contains("FrostNote_Target_123"));
    }
}
