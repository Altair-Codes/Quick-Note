use std::fs;
use std::time::Instant;

use chrono::{Local, TimeZone};
use frostnote_core::{
    decode_bytes, encode_text_strict, generate_auto_filename, parse_quick_ext_favorites_json,
    resolve_save_target, AppSettings, EncodingSpec, LineEnding, NamingRule, SaveOrigin,
    SaveTargetDecision,
};
use frostnote_fs::{
    atomic_replace_existing, check_external_change, create_exclusive_auto_named, inspect_file_size,
    read_file_document, read_large_file_chunk, save_document_bytes, search_large_file_stream,
    DraftRecord, DraftStore, ExternalChangeState, FsErrorCode, SessionSnapshot, SessionStore,
    SessionTabState,
};
use tempfile::TempDir;

#[test]
fn a02_a03_chinese_space_dir_auto_naming_and_no_overwrite() {
    let tmp = TempDir::new().unwrap();
    let custom_dir = tmp.path().join("工作记录 2026 中文目录");
    fs::create_dir(&custom_dir).unwrap();

    let settings = AppSettings {
        default_save_dir: Some(custom_dir.to_string_lossy().into_owned()),
        naming_rule: NamingRule::FirstNonEmptyLine,
        ..Default::default()
    };

    let origin = SaveOrigin {
        bound_path: None,
        override_save_dir: None,
        tree_target_dir: None,
    };
    let decision = resolve_save_target(&origin, &settings, tmp.path());
    let SaveTargetDecision::CreateInDirectory {
        directory,
        allow_create_dir_lazily,
        ..
    } = decision
    else {
        panic!("expected unbound dir decision");
    };
    assert_eq!(directory, custom_dir);
    assert!(!allow_create_dir_lazily);

    let now = Local.with_ymd_and_hms(2026, 5, 8, 14, 30, 8).unwrap();
    let content1 = "周会纪要\n第一篇正文";
    let gen1 = generate_auto_filename(content1, &settings, now, 1);
    let bytes1 = encode_text_strict(content1, EncodingSpec::Utf8, LineEnding::Lf).unwrap();
    let out1 = create_exclusive_auto_named(
        &directory,
        false,
        &gen1.stem,
        &gen1.extension,
        &bytes1,
        EncodingSpec::Utf8,
        LineEnding::Lf,
    )
    .unwrap();
    assert!(out1.path.ends_with("周会纪要.txt"));

    // 第二篇同名首行笔记必须自动顺延为 (2)，不覆盖第一篇
    let content2 = "周会纪要\n第二篇正文";
    let gen2 = generate_auto_filename(content2, &settings, now, 2);
    let bytes2 = encode_text_strict(content2, EncodingSpec::Utf8, LineEnding::Lf).unwrap();
    let out2 = create_exclusive_auto_named(
        &directory,
        false,
        &gen2.stem,
        &gen2.extension,
        &bytes2,
        EncodingSpec::Utf8,
        LineEnding::Lf,
    )
    .unwrap();
    assert!(out2.path.ends_with("周会纪要 (2).txt"));

    assert_eq!(fs::read_to_string(&out1.path).unwrap(), content1);
    assert_eq!(fs::read_to_string(&out2.path).unwrap(), content2);

    // 之后修改第一篇首行，原地保存文件名保持不变
    let updated1 = "改了首行的新标题\n第一篇正文更新";
    let saved1 = save_document_bytes(
        updated1,
        EncodingSpec::Utf8,
        LineEnding::Lf,
        std::path::Path::new(&out1.path),
        Some(&out1.identity),
        false,
    )
    .unwrap();
    assert_eq!(saved1.path, out1.path);
    assert_eq!(fs::read_to_string(&out1.path).unwrap(), updated1);
}

#[test]
fn a04_bound_file_never_moves_and_default_dir_has_no_copy() {
    let tmp = TempDir::new().unwrap();
    let desktop_dir = tmp.path().join("Desktop");
    let notes_dir = tmp.path().join("随手笔记");
    fs::create_dir(&desktop_dir).unwrap();
    fs::create_dir(&notes_dir).unwrap();

    let ext_file = desktop_dir.join("接口说明.md");
    fs::write(&ext_file, "# 接口说明\r\n原内容\r\n").unwrap();

    let loaded = read_file_document(&ext_file, None).unwrap();
    assert_eq!(loaded.line_ending, LineEnding::Crlf);

    let settings = AppSettings {
        default_save_dir: Some(notes_dir.to_string_lossy().into_owned()),
        ..Default::default()
    };

    let decision = resolve_save_target(
        &SaveOrigin {
            bound_path: Some(loaded.path.clone()),
            override_save_dir: None,
            tree_target_dir: None,
        },
        &settings,
        tmp.path(),
    );
    assert_eq!(
        decision,
        SaveTargetDecision::WriteBoundPath(ext_file.clone())
    );

    save_document_bytes(
        "# 接口说明\n更新内容\n",
        loaded.encoding,
        loaded.line_ending,
        &ext_file,
        Some(&loaded.identity),
        false,
    )
    .unwrap();

    // 原文件原地写回且保留 CRLF，默认笔记目录无任何副本
    assert_eq!(
        fs::read(&ext_file).unwrap(),
        "# 接口说明\r\n更新内容\r\n".as_bytes()
    );
    assert_eq!(fs::read_dir(&notes_dir).unwrap().count(), 0);
}

#[test]
fn a06_external_change_detection_and_conflict_guard() {
    let tmp = TempDir::new().unwrap();
    let file = tmp.path().join("spec.txt");
    fs::write(&file, "line1\n").unwrap();
    let loaded = read_file_document(&file, None).unwrap();

    fs::write(&file, "line1\nline2-external\n").unwrap();
    let state = check_external_change(&file, &loaded.identity, None).unwrap();
    assert!(matches!(state, ExternalChangeState::Modified { .. }));

    let err = save_document_bytes(
        "line1\nline2-local\n",
        loaded.encoding,
        loaded.line_ending,
        &file,
        Some(&loaded.identity),
        false,
    )
    .unwrap_err();
    assert_eq!(err.code(), FsErrorCode::ExternalConflict);
    // 确认未静默覆盖外部内容
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        "line1\nline2-external\n"
    );
}

#[test]
fn a07_crash_draft_and_session_recovery_and_discard() {
    let tmp = TempDir::new().unwrap();
    let drafts = DraftStore::new(tmp.path().join("drafts"));
    let sessions = SessionStore::new(tmp.path().join("session.json"));

    drafts
        .save_draft(DraftRecord {
            doc_id: "tab-1".into(),
            title: "未命名.txt".into(),
            bound_path: None,
            override_save_dir: None,
            tree_target_dir: None,
            content: "崩溃前最后一次快照".into(),
            encoding: EncodingSpec::Utf8,
            line_ending: LineEnding::Lf,
            language_id: "plaintext".into(),
            revision: 5,
            base_disk_hash: None,
            updated_at_ms: 1700000001000,
        })
        .unwrap();

    drafts
        .save_draft(DraftRecord {
            doc_id: "tab-discard".into(),
            title: "要放弃的草稿.txt".into(),
            bound_path: None,
            override_save_dir: None,
            tree_target_dir: None,
            content: "放弃后不得复活".into(),
            encoding: EncodingSpec::Utf8,
            line_ending: LineEnding::Lf,
            language_id: "plaintext".into(),
            revision: 1,
            base_disk_hash: None,
            updated_at_ms: 1700000002000,
        })
        .unwrap();

    // 明确放弃
    drafts.remove_draft("tab-discard").unwrap();

    sessions
        .save(SessionSnapshot {
            schema_version: 1,
            tabs: vec![SessionTabState {
                doc_id: "tab-1".into(),
                title: "未命名.txt".into(),
                bound_path: None,
                override_save_dir: None,
                tree_target_dir: None,
                language_id: "plaintext".into(),
                pinned: false,
                cursor_line: 1,
                cursor_column: 9,
                scroll_top: 0,
                bookmarks: vec![],
            }],
            active_doc_id: Some("tab-1".into()),
            secondary_doc_id: None,
            split_open: false,
            sidebar_open: false,
            workspace_root: None,
            workspace_roots: vec![],
            layout_mode: "single".into(),
            pane_doc_ids: vec![],
        })
        .unwrap();

    // 模拟强杀重启后恢复
    let snap = sessions.load().unwrap().unwrap();
    assert_eq!(snap.tabs.len(), 1);
    assert_eq!(snap.tabs[0].cursor_column, 9);
    assert_eq!(
        drafts.load_draft("tab-1").unwrap().unwrap().content,
        "崩溃前最后一次快照"
    );
    assert!(drafts.load_draft("tab-discard").unwrap().is_none());
}

#[test]
fn a09_encoding_byte_exact_roundtrip_and_lossy_rejection() {
    let tmp = TempDir::new().unwrap();

    // UTF-8 BOM + CRLF 字节级往返
    let bom_file = tmp.path().join("bom.txt");
    let bom_raw = b"\xEF\xBB\xBF\xE4\xB8\xAD\xE6\x96\x87\r\nLine2\r\n";
    fs::write(&bom_file, bom_raw).unwrap();
    let loaded = read_file_document(&bom_file, None).unwrap();
    assert_eq!(loaded.encoding, EncodingSpec::Utf8Bom);
    assert_eq!(loaded.line_ending, LineEnding::Crlf);
    save_document_bytes(
        &loaded.text,
        loaded.encoding,
        loaded.line_ending,
        &bom_file,
        Some(&loaded.identity),
        false,
    )
    .unwrap();
    assert_eq!(fs::read(&bom_file).unwrap(), bom_raw);

    // GB18030 + CRLF 字节级往返
    let gb_file = tmp.path().join("gb18030.txt");
    let gb_raw =
        encode_text_strict("日志内容\n第二行", EncodingSpec::Gb18030, LineEnding::Crlf).unwrap();
    fs::write(&gb_file, &gb_raw).unwrap();
    let loaded_gb = read_file_document(&gb_file, None).unwrap();
    assert_eq!(loaded_gb.encoding, EncodingSpec::Gb18030);
    assert_eq!(loaded_gb.line_ending, LineEnding::Crlf);
    let reencoded =
        encode_text_strict(&loaded_gb.text, loaded_gb.encoding, loaded_gb.line_ending).unwrap();
    assert_eq!(reencoded, gb_raw);

    // 不可表示字符（GBK 中写入 Emoji）拒绝有损覆盖，原磁盘文件完整不变
    let gbk_file = tmp.path().join("gbk.txt");
    let gbk_orig = encode_text_strict("原文本", EncodingSpec::Gbk, LineEnding::Lf).unwrap();
    fs::write(&gbk_file, &gbk_orig).unwrap();
    let res = save_document_bytes(
        "原文本🔥",
        EncodingSpec::Gbk,
        LineEnding::Lf,
        &gbk_file,
        None,
        true,
    );
    assert_eq!(
        res.unwrap_err().code(),
        FsErrorCode::EncodingUnrepresentable
    );
    assert_eq!(fs::read(&gbk_file).unwrap(), gbk_orig);
}

#[test]
fn p0_large_file_guardrail_and_stream_search_performance() {
    let tmp = TempDir::new().unwrap();

    // 20 MB 中文日志
    let log_path = tmp.path().join("chinese-20mb.log");
    let line = "2026-05-08 14:30:08 INFO [frostnote] 中文日志压测记录条目\n";
    let mut payload = Vec::with_capacity(20 * 1024 * 1024 + 1024);
    while payload.len() < 20 * 1024 * 1024 {
        payload.extend_from_slice(line.as_bytes());
    }
    payload.extend_from_slice(b"2026-05-08 14:31:00 ERROR NEEDLE_END_MARKER\n");
    fs::write(&log_path, &payload).unwrap();

    let t0 = Instant::now();
    let info = inspect_file_size(&log_path).unwrap();
    assert!(info.recommend_chunked_preview);

    let chunk = read_large_file_chunk(&log_path, 0, 256 * 1024).unwrap();
    assert!(!chunk.text.is_empty());

    let found = search_large_file_stream(&log_path, "NEEDLE_END_MARKER", true, 5).unwrap();
    let elapsed_ms = t0.elapsed().as_millis();
    assert_eq!(found.len(), 1);
    assert!(elapsed_ms < 5000, "20MB 流式检索耗时过高：{elapsed_ms}ms");
}

#[test]
fn quick_ext_import_sanitized_json_and_atomic_write_roundtrip() {
    let tmp = TempDir::new().unwrap();
    let json = r#"{
        "favorites": {
            "items": [
                { "id": "1", "path": "~/Documents/工作记录", "displayName": "工作记录" },
                { "id": "2", "path": "~/Documents/项目文档", "displayName": "项目文档" }
            ]
        }
    }"#;
    let preview = parse_quick_ext_favorites_json(json, tmp.path()).unwrap();
    assert_eq!(preview.items.len(), 2);
    assert_eq!(
        preview.items[0].path,
        tmp.path()
            .join("Documents")
            .join("工作记录")
            .to_string_lossy()
    );
    let sample = tmp.path().join("roundtrip.txt");
    let out = atomic_replace_existing(
        &sample,
        b"ok",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        None,
        true,
    )
    .unwrap();
    let decoded = decode_bytes(&fs::read(&out.path).unwrap(), None);
    assert_eq!(decoded.text, "ok");
}

#[test]
#[ignore = "P0 大文件四类样本基准测速，按需通过 --release -- --ignored --nocapture 运行"]
fn p0_four_profile_benchmark() {
    let tmp = TempDir::new().unwrap();

    // 1. 1 MB 源码文件：完整读取 + 写回一致性
    let src_1mb = tmp.path().join("source-1mb.ts");
    let ts_unit = "export function saveNote(title: string, body: string): string { return `${title}:${body}`; }\n";
    let mut buf_1mb = Vec::with_capacity(1024 * 1024 + 256);
    while buf_1mb.len() < 1024 * 1024 {
        buf_1mb.extend_from_slice(ts_unit.as_bytes());
    }
    fs::write(&src_1mb, &buf_1mb).unwrap();
    let t0 = Instant::now();
    let doc_1mb = read_file_document(&src_1mb, None).unwrap();
    let read_1mb_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let t1 = Instant::now();
    save_document_bytes(
        &doc_1mb.text,
        doc_1mb.encoding,
        doc_1mb.line_ending,
        &src_1mb,
        Some(&doc_1mb.identity),
        false,
    )
    .unwrap();
    let save_1mb_ms = t1.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(fs::read(&src_1mb).unwrap(), buf_1mb);

    // 2. 20 MB 中文日志：分块首屏 + 全文流式检索
    let log_20mb = tmp.path().join("log-20mb.log");
    let cn_line = "2026-12-28 12:30:00 INFO [frostnote] 中文日志读写基准验证数据\n";
    let mut buf_20mb = Vec::with_capacity(20 * 1024 * 1024 + 1024);
    while buf_20mb.len() < 20 * 1024 * 1024 {
        buf_20mb.extend_from_slice(cn_line.as_bytes());
    }
    buf_20mb.extend_from_slice(b"2026-12-28 12:31:00 ERROR TARGET_20MB_MATCH\n");
    fs::write(&log_20mb, &buf_20mb).unwrap();
    let t2 = Instant::now();
    let info_20 = inspect_file_size(&log_20mb).unwrap();
    let chunk_20 = read_large_file_chunk(&log_20mb, 0, 256 * 1024).unwrap();
    let first_20_ms = t2.elapsed().as_secs_f64() * 1000.0;
    let t3 = Instant::now();
    let found_20 = search_large_file_stream(&log_20mb, "TARGET_20MB_MATCH", true, 5).unwrap();
    let search_20_ms = t3.elapsed().as_secs_f64() * 1000.0;
    assert!(info_20.recommend_chunked_preview && !chunk_20.text.is_empty() && found_20.len() == 1);

    // 3. 100 MB 大文件：分块首屏 + 流式检索
    let big_100mb = tmp.path().join("big-100mb.log");
    {
        use std::io::Write;
        let mut f = fs::File::create(&big_100mb).unwrap();
        for _ in 0..5 {
            f.write_all(&buf_20mb).unwrap();
        }
        f.write_all(b"FINAL_100MB_NEEDLE\n").unwrap();
    }
    let t4 = Instant::now();
    let info_100 = inspect_file_size(&big_100mb).unwrap();
    let chunk_100 = read_large_file_chunk(&big_100mb, 0, 256 * 1024).unwrap();
    let first_100_ms = t4.elapsed().as_secs_f64() * 1000.0;
    let t5 = Instant::now();
    let found_100 = search_large_file_stream(&big_100mb, "FINAL_100MB_NEEDLE", true, 5).unwrap();
    let search_100_ms = t5.elapsed().as_secs_f64() * 1000.0;
    assert!(
        info_100.recommend_chunked_preview && !chunk_100.text.is_empty() && found_100.len() == 1
    );

    // 4. 单行超长 JSON (500 KB)
    let long_json = tmp.path().join("minified-long.json");
    let mut json_payload = String::with_capacity(520 * 1024);
    json_payload.push_str("{\"items\":[");
    for i in 0..16_000 {
        if i > 0 {
            json_payload.push(',');
        }
        json_payload.push_str("{\"k\":\"value_0123456789\"}");
    }
    json_payload.push_str("]}");
    fs::write(&long_json, json_payload.as_bytes()).unwrap();
    let t6 = Instant::now();
    let info_json = inspect_file_size(&long_json).unwrap();
    let chunk_json = read_large_file_chunk(&long_json, 0, 128 * 1024).unwrap();
    let json_ms = t6.elapsed().as_secs_f64() * 1000.0;
    assert!(info_json.recommend_chunked_preview && !chunk_json.text.is_empty());

    println!(
        "BENCH_1MB read_ms={read_1mb_ms:.2} save_ms={save_1mb_ms:.2}\n\
         BENCH_20MB first_chunk_ms={first_20_ms:.2} stream_search_ms={search_20_ms:.2}\n\
         BENCH_100MB first_chunk_ms={first_100_ms:.2} stream_search_ms={search_100_ms:.2}\n\
         BENCH_LONG_JSON bytes={} first_chunk_ms={json_ms:.2}",
        json_payload.len()
    );
}
