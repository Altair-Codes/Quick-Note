use std::fs;
use std::path::Path;

use chrono::{Local, TimeZone};
use frostnote_core::{
    decode_bytes, encode_text_strict, generate_auto_filename_with_ext, resolve_save_target,
    AppSettings, EncodingSpec, FirstSaveMode, LineEnding, NamingRule, SaveOrigin,
    SaveTargetDecision, CURRENT_SETTINGS_SCHEMA_VERSION,
};
use frostnote_fs::{
    detect_unsupported_file, inspect_file_size, read_file_document, resolve_conflict_migration,
    run_startup_migration, save_document_bytes, save_to_explicit_target, ConflictMigrationAction,
    ExplicitConflictResolution, FsError, FsErrorCode, MigrationStatus, LEGACY_BUNDLE_IDS,
};
use tempfile::TempDir;

#[test]
fn s01_new_and_upgraded_settings_both_enter_save_panel_and_lazily_create_system_dir() {
    let fresh = AppSettings::default();
    assert_eq!(fresh.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
    assert_eq!(fresh.first_save_mode, FirstSaveMode::SavePanel);

    // 模拟 0.1.3 已有配置（auto_name_direct + 自定义目录）
    let v1_json = r#"{
        "schemaVersion": 1,
        "defaultSaveDir": null,
        "firstSaveMode": "auto_name_direct",
        "namingRule": "timestamp",
        "namingPrefix": "随记",
        "namingDateFormat": "%Y-%m-%d %H-%M-%S",
        "defaultExtension": "txt",
        "defaultEncoding": "utf8",
        "defaultLineEnding": "lf",
        "keepDrafts": true,
        "autoSaveBoundFiles": { "mode": "off" },
        "startupBehavior": "restore_session"
    }"#;
    let parsed: AppSettings = serde_json::from_str(v1_json).unwrap();
    let (migrated, did_migrate) = parsed.migrate_from_legacy();
    assert!(did_migrate);
    assert_eq!(migrated.first_save_mode, FirstSaveMode::SavePanel);
    assert!(migrated.save_panel_upgrade_notice_pending);

    // 系统默认目录首次实际写入可按需创建
    let tmp = TempDir::new().unwrap();
    let sys_docs = tmp.path().join("Documents");
    let decision = resolve_save_target(
        &SaveOrigin {
            bound_path: None,
            override_save_dir: None,
            tree_target_dir: None,
        },
        &migrated,
        &sys_docs,
    );
    let SaveTargetDecision::CreateInDirectory {
        directory,
        allow_create_dir_lazily,
        ..
    } = decision
    else {
        panic!("expected system default dir decision");
    };
    assert!(allow_create_dir_lazily);
    assert!(!directory.exists());

    let out = save_to_explicit_target(
        &directory,
        allow_create_dir_lazily,
        "首次笔记.sql",
        b"SELECT 1;\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::FailIfExists,
    )
    .unwrap();
    assert!(Path::new(&out.path).is_file());
    assert!(directory.is_dir());
}

#[test]
fn s02_s03_sql_chinese_comments_and_xml_cdata_preserve_verbatim_bytes() {
    let tmp = TempDir::new().unwrap();

    // S02: SQL 中文注释独立落盘且无 txt 副本
    let sql_text = "-- 月度收据汇总查询\nSELECT project_id, COUNT(*) AS total\nFROM receipts\nGROUP BY project_id;\n";
    let sql_bytes = encode_text_strict(sql_text, EncodingSpec::Utf8, LineEnding::Lf).unwrap();
    let sql_out = save_to_explicit_target(
        tmp.path(),
        false,
        "统计.sql",
        &sql_bytes,
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::FailIfExists,
    )
    .unwrap();
    assert!(sql_out.path.ends_with("统计.sql"));
    assert!(!tmp.path().join("统计.txt").exists());
    let reopened_sql = read_file_document(Path::new(&sql_out.path), None).unwrap();
    assert_eq!(reopened_sql.text, sql_text);

    // S03: XML 声明、命名空间与 CDATA 原样保留，同时识别声明编码
    let xml_text = "<?xml version=\"1.0\" encoding=\"GBK\"?>\n<mapper namespace=\"com.altair.OrderMapper\">\n  <!-- 保留原缩进与 CDATA -->\n  <select id=\"findRecent\">\n    <![CDATA[ SELECT * FROM orders WHERE amount >= 100 ]]>\n  </select>\n</mapper>\n";
    let xml_bytes = encode_text_strict(xml_text, EncodingSpec::Utf8, LineEnding::Lf).unwrap();
    let xml_out = save_to_explicit_target(
        tmp.path(),
        false,
        "mapper.xml",
        &xml_bytes,
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::FailIfExists,
    )
    .unwrap();
    let reopened_xml = read_file_document(Path::new(&xml_out.path), None).unwrap();
    assert_eq!(reopened_xml.text, xml_text);
    assert_eq!(reopened_xml.xml_declared_encoding.as_deref(), Some("GBK"));
}

#[test]
fn s07_special_names_compound_extensions_and_non_overridden_ext() {
    let tmp = TempDir::new().unwrap();
    let names = [
        ".env.local",
        "Dockerfile",
        "Makefile",
        "report.v2.SQL",
        "types.d.ts",
        "demo.abc",
        "LICENSE",
    ];
    for name in names {
        let out = save_to_explicit_target(
            tmp.path(),
            false,
            name,
            format!("content for {name}\n").as_bytes(),
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::FailIfExists,
        )
        .unwrap();
        assert_eq!(
            Path::new(&out.path).file_name().unwrap().to_str().unwrap(),
            name
        );
        let loaded = read_file_document(Path::new(&out.path), None).unwrap();
        assert_eq!(loaded.text, format!("content for {name}\n"));
    }

    // 复合后缀与特殊名称的“保留两份”顺延检查
    let copy_dts = save_to_explicit_target(
        tmp.path(),
        false,
        "types.d.ts",
        b"export type X = string;\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::KeepBoth,
    )
    .unwrap();
    assert!(copy_dts.path.ends_with("types (2).d.ts"));

    let copy_env = save_to_explicit_target(
        tmp.path(),
        false,
        ".env.local",
        b"PORT=8080\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::KeepBoth,
    )
    .unwrap();
    assert!(copy_env.path.ends_with(".env.local (2)"));

    // 确认全局 default_extension 为 txt 时，显式指定后缀不会回落为 txt
    let settings = AppSettings {
        default_extension: "txt".into(),
        naming_rule: NamingRule::FirstNonEmptyLine,
        ..Default::default()
    };
    let now = Local.with_ymd_and_hms(2026, 12, 30, 17, 30, 0).unwrap();
    let generated = generate_auto_filename_with_ext("配置清单", &settings, now, 1, Some("d.ts"));
    assert_eq!(generated.full_name(), "配置清单.d.ts");
}

#[test]
fn s09_conflict_replace_revalidates_target_identity_and_preserves_exec_mode() {
    let tmp = TempDir::new().unwrap();
    let target = tmp.path().join("deploy.sh");
    fs::write(&target, "#!/bin/sh\necho v1\n").unwrap();

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&target, fs::Permissions::from_mode(0o755)).unwrap();
    }

    // 1. 排他创建探测重名并拿回目标身份
    let err = save_to_explicit_target(
        tmp.path(),
        false,
        "deploy.sh",
        b"#!/bin/sh\necho v2\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::FailIfExists,
    )
    .unwrap_err();
    let identity_v1 = match err {
        FsError::AlreadyExistsWithIdentity {
            existing_identity,
            suggested_copy_name,
            ..
        } => {
            assert_eq!(suggested_copy_name, "deploy (2).sh");
            *existing_identity.unwrap()
        }
        other => panic!("expected AlreadyExistsWithIdentity, got {other:?}"),
    };

    // 2. 等待确认期间外部程序又改动了文件 → ReplaceVerified 必须拒绝并保护外部改动
    fs::write(&target, "#!/bin/sh\necho external-v1.5\n").unwrap();
    let stale = save_to_explicit_target(
        tmp.path(),
        false,
        "deploy.sh",
        b"#!/bin/sh\necho v2\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::ReplaceVerified {
            expected_identity: identity_v1,
        },
    )
    .unwrap_err();
    assert_eq!(stale.code(), FsErrorCode::TargetChangedDuringConfirmation);
    assert_eq!(
        fs::read_to_string(&target).unwrap(),
        "#!/bin/sh\necho external-v1.5\n"
    );

    // 3. 获取最新身份后再次确认替换 → 写入成功且保留脚本 +x 权限
    let latest_id = match stale {
        FsError::TargetChangedDuringConfirmation {
            current_identity, ..
        } => *current_identity.unwrap(),
        _ => unreachable!(),
    };
    save_to_explicit_target(
        tmp.path(),
        false,
        "deploy.sh",
        b"#!/bin/sh\necho v2-confirmed\n",
        EncodingSpec::Utf8,
        LineEnding::Lf,
        ExplicitConflictResolution::ReplaceVerified {
            expected_identity: latest_id,
        },
    )
    .unwrap();
    assert_eq!(
        fs::read_to_string(&target).unwrap(),
        "#!/bin/sh\necho v2-confirmed\n"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&target).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o755, "保存脚本不得破坏原有可执行权限");
    }
}

#[test]
fn s12_csv_embedded_newlines_utf16_and_mixed_line_ending_detection() {
    let tmp = TempDir::new().unwrap();

    // CSV 引号、转义与字段内嵌换行 + UTF-8 BOM 字节级往返
    let csv_path = tmp.path().join("export.csv");
    let csv_content = "id,name,notes\n1,\"张三\",\"第一行\n含\"\"引号\"\"的第二行\"\n";
    let csv_bytes =
        encode_text_strict(csv_content, EncodingSpec::Utf8Bom, LineEnding::Crlf).unwrap();
    fs::write(&csv_path, &csv_bytes).unwrap();

    let loaded = read_file_document(&csv_path, None).unwrap();
    assert_eq!(loaded.encoding, EncodingSpec::Utf8Bom);
    assert_eq!(loaded.line_ending, LineEnding::Crlf);
    assert!(!loaded.has_mixed_line_endings);
    assert_eq!(loaded.text, csv_content);

    save_document_bytes(
        &loaded.text,
        loaded.encoding,
        loaded.line_ending,
        &csv_path,
        Some(&loaded.identity),
        false,
    )
    .unwrap();
    assert_eq!(fs::read(&csv_path).unwrap(), csv_bytes);

    // 混合换行检测（CRLF + LF 同时存在）
    let mixed = decode_bytes(b"line1\r\nline2\nline3\r\n", None);
    assert!(mixed.has_mixed_line_endings);

    // UTF-16 LE 打开与原编码无损往返（不被误判为二进制）
    let utf16_path = tmp.path().join("utf16.sql");
    let utf16_bytes =
        encode_text_strict("SELECT '中文';\n", EncodingSpec::Utf16Le, LineEnding::Lf).unwrap();
    fs::write(&utf16_path, &utf16_bytes).unwrap();
    let insp = inspect_file_size(&utf16_path).unwrap();
    assert!(insp.unsupported_kind.is_none());
    let loaded16 = read_file_document(&utf16_path, None).unwrap();
    assert_eq!(loaded16.encoding, EncodingSpec::Utf16Le);
    assert_eq!(loaded16.text, "SELECT '中文';\n");
}

#[test]
fn s14_blocks_office_pdf_and_binary_plist_open_and_fake_save() {
    let tmp = TempDir::new().unwrap();

    let pdf = tmp.path().join("manual.pdf");
    fs::write(&pdf, b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n").unwrap();
    let pdf_insp = inspect_file_size(&pdf).unwrap();
    assert_eq!(pdf_insp.unsupported_kind.as_deref(), Some("office"));
    assert_eq!(
        read_file_document(&pdf, None).unwrap_err().code(),
        FsErrorCode::UnsupportedFileFormat
    );

    let bplist = tmp.path().join("Prefs.plist");
    fs::write(&bplist, b"bplist00\xd1\x01\x02").unwrap();
    let bp_insp = inspect_file_size(&bplist).unwrap();
    assert_eq!(bp_insp.unsupported_kind.as_deref(), Some("binary_plist"));
    assert_eq!(
        read_file_document(&bplist, None).unwrap_err().code(),
        FsErrorCode::UnsupportedFileFormat
    );

    // 文本 XML PLIST 正常可读可编辑
    let xml_plist = tmp.path().join("TextInfo.plist");
    fs::write(
        &xml_plist,
        b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict/></plist>\n",
    )
    .unwrap();
    let xp_insp = inspect_file_size(&xml_plist).unwrap();
    assert!(xp_insp.unsupported_kind.is_none());
    assert!(read_file_document(&xml_plist, None).is_ok());

    // 禁止通过改后缀把纯文本保存成 .xlsx / .pdf
    for fake in ["report.xlsx", "contract.pdf", "slide.pptx"] {
        let res = save_to_explicit_target(
            tmp.path(),
            false,
            fake,
            b"just plain text",
            EncodingSpec::Utf8,
            LineEnding::Lf,
            ExplicitConflictResolution::FailIfExists,
        );
        assert_eq!(
            res.unwrap_err().code(),
            FsErrorCode::UnsupportedOfficeTarget
        );
        assert!(!tmp.path().join(fake).exists());
    }
    assert!(detect_unsupported_file(Path::new("fake.docx"), b"plain").is_some());
}

#[test]
fn s16_bundle_id_migration_scenarios_end_to_end() {
    let tmp = TempDir::new().unwrap();
    let legacy = tmp.path().join("com.quicknote.app");
    let target = tmp.path().join("com.altair.quicknote");

    fs::create_dir_all(legacy.join("drafts")).unwrap();
    fs::write(
        legacy.join("settings.json"),
        r#"{"schemaVersion":1,"defaultSaveDir":"/tmp/user-notes","firstSaveMode":"auto_name_direct","defaultExtension":"md"}"#,
    )
    .unwrap();
    fs::write(
        legacy.join("drafts/d1.json"),
        r#"{"docId":"d1","title":"旧随记","content":"保留的旧草稿","encoding":"utf8","lineEnding":"lf","languageId":"markdown","revision":2,"updatedAtMs":1700000000000}"#,
    )
    .unwrap();

    // 1. 首次启动：旧目录迁移到新目录，保留旧目录
    let r1 = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
    assert_eq!(r1.status, MigrationStatus::Migrated);
    assert!(target.join("settings.json").is_file());
    assert!(target.join("drafts/d1.json").is_file());
    assert!(legacy.join("drafts/d1.json").is_file());

    // 2. 删除已迁移草稿并二次启动：绝不能重复导入旧草稿
    fs::remove_file(target.join("drafts/d1.json")).unwrap();
    let r2 = run_startup_migration(&target, LEGACY_BUNDLE_IDS, false);
    assert_eq!(r2.status, MigrationStatus::AlreadyHandled);
    assert!(!target.join("drafts/d1.json").exists());

    // 3. 隔离测试双目录均有数据场景：默认保留新数据，用户明确选择覆盖导入前备份新设置
    let tmp2 = TempDir::new().unwrap();
    let legacy2 = tmp2.path().join("com.quicknote.app");
    let target2 = tmp2.path().join("com.altair.quicknote");
    fs::create_dir_all(&legacy2).unwrap();
    fs::create_dir_all(&target2).unwrap();
    fs::write(
        legacy2.join("settings.json"),
        r#"{"schemaVersion":1,"defaultExtension":"sql"}"#,
    )
    .unwrap();
    fs::write(
        target2.join("settings.json"),
        r#"{"schemaVersion":2,"defaultExtension":"xml"}"#,
    )
    .unwrap();

    let conflict = run_startup_migration(&target2, LEGACY_BUNDLE_IDS, false);
    assert_eq!(conflict.status, MigrationStatus::ConflictPending);
    assert!(fs::read_to_string(target2.join("settings.json"))
        .unwrap()
        .contains("xml"));

    let imported = resolve_conflict_migration(
        &target2,
        &legacy2,
        "com.quicknote.app",
        ConflictMigrationAction::ImportOverwrite,
    )
    .unwrap();
    assert_eq!(imported.status, MigrationStatus::Migrated);
    assert!(fs::read_to_string(target2.join("settings.json"))
        .unwrap()
        .contains("sql"));
    // 确认保留了覆盖前备份
    let has_backup = fs::read_dir(&target2).unwrap().flatten().any(|e| {
        e.file_name()
            .to_string_lossy()
            .contains("settings.before-import-")
    });
    assert!(has_backup);
}
