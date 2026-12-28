# FrostNote（手记）｜P0 基准实测与 A01–A10 验收记录

> **测试时间**：2026-12-28
> **测试设备**：Apple Silicon（`arm64` / macOS 27.3 Build 26C62）
> **构建版本**：`FrostNote 0.1.0` Release（`aarch64-apple-darwin`）
> **工具链**：Rust `1.100.1` · Node `v22.22.3` · npm `10.9.8` · Tauri `2.13.1` · Monaco `0.52.2`

---

## 1. 成品包体积、架构与零外部依赖核验

| 检查项 | 实测结果 | 状态 |
| --- | --- | --- |
| Bundle 展示名 (`CFBundleName`) | `FrostNote` | 通过 |
| Bundle Identifier | `com.songh.frostnote` | 通过 |
| 主二进制架构 | `Mach-O 64-bit executable arm64` | 通过 |
| `FrostNote.app` 整包体积（含本地 Monaco 与全套 Workers） | `16.79 MiB` | 通过 |
| `FrostNote_0.1.0_aarch64.dmg` 安装镜像体积 | `7.04 MiB`（`7,379,258 bytes`） | 通过 |
| 二进制零 Sublime Text / `subl` / 远程 CDN 引用扫描 | `FORBIDDEN_HITS: []` | 通过 |

---

## 2. P0 性能与大文件实测数据

### 2.1 冷启动与内存占用（成品 `FrostNote.app`，连续 10 次实测）

通过 macOS `CoreGraphics` (`CGWindowListCopyWindowInfo`) 实测进程启动至原生窗口可见：

- **10 次样本耗时（ms）**：`[268, 238, 242, 243, 245, 237, 243, 236, 242, 244]`
- **中位数**：**`243 ms`**（远优于 1000 ms 目标）
- **最慢值**：**`268 ms`**
- **主进程常驻内存（RSS）中位数**：**`102.7 MB`**（样本 `102.2 – 103.1 MB`）

### 2.2 四类文件样本后端读写与流式检索实测（Release 优化编译）

执行命令：`cargo test --release -p frostnote-fs --test a01_a10_safety p0_four_profile_benchmark -- --ignored --nocapture`

| 样本类型 | 处理策略 | 首屏/读取耗时 | 写入/全文件检索耗时 | 数据一致性 |
| --- | --- | --- | --- | --- |
| **1 MB TypeScript 源码** | 完整编辑模式 + 原位原子替换 | `2.04 ms`（读取） | `17.51 ms`（原子保存 + `fsync`） | 字节完全一致 |
| **20 MB 中文日志** | 自动启用 Rust 分块只读预览（禁止截断保存） | `0.86 ms`（探测 + 首块 256 KB） | `16.04 ms`（全文件流式查找尾部目标） | 原文件零修改 |
| **100 MB 大文件** | 自动启用 Rust 分块只读预览（提供完整编辑入口） | `0.83 ms`（探测 + 首块 256 KB） | `76.41 ms`（全文件流式查找尾部目标） | 原文件零修改 |
| **400 KB 单行压缩 JSON** | 检测到单行 >200 KB 自动启用分块只读预览 | `0.52 ms`（探测 + 首块 128 KB） | — | 原文件零修改 |

---

## 3. 自动化测试与 A01–A10 核验矩阵

### 3.1 自动化质量门禁结果

- `cargo fmt --all -- --check`：通过
- `cargo clippy --workspace --all-targets -- -D warnings`：通过（0 警告）
- `cargo test --workspace`：**29/29 通过**（`frostnote-core` 12 项、`frostnote-fs` 单元 7 项 + `a01_a10_safety` 集成 7 项、`frostnote-workspace` 3 项）
- `npm run typecheck` (`vue-tsc --noEmit`)：通过（0 错误）
- `npm run test:unit` (`vitest run`)：**6/6 通过**（双端快捷键格式化、macOS 菜单防双触发、`⌘K ⌘B` / `Ctrl+K Ctrl+B` 和弦、命令面板中文/英文/拼音检索、语言与 `.env`/`Makefile` 识别）
- `./scripts/package-macos.sh`：通过，产出 `dist-release/FrostNote.app`、`dist-release/FrostNote_0.1.0_aarch64.dmg`、`dist-release/SHA256SUMS.txt`

### 3.2 A01–A10 覆盖状态（诚实区分自动验证与待桌面手工交互项）

| 编号 | 验收场景 | 验证状态与说明 |
| --- | --- | --- |
| A01 | 断网离线启动、无示例文案、独立运行 | 已完成成品 `.app` 实机启动与零 CDN/零 Sublime 静态扫描；真实断网手打中文全流程待用户在桌面实操复核 |
| A02 | 含中文与空格自定义目录自动命名写入 | Rust 端到端测试 `a02_a03_chinese_space_dir_auto_naming_and_no_overwrite` 通过；UI 选址持久化逻辑已打通 |
| A03 | 同名两篇、6 线程并发保存、串行保存防覆盖 | Rust 并发排他测试 `concurrent_same_name_saves_never_overwrite_each_other` + `DocumentWriteQueue` + 前端 `saveChains` 与 `revision` 校验已通过 |
| A04 | 默认目录外文件原地保存、改默认目录不搬迁、取消另存为不变绑定 | Rust 测试 `a04_bound_file_never_moves_and_default_dir_has_no_copy` 通过；另存为取消分支已保护 |
| A05 | 目录不可达/只读目录写入失败保原文件与草稿 | Rust 测试 `missing_custom_dir_fails_instead_of_silently_writing_elsewhere` 与 `readonly_dir_keeps_original_intact_on_failure` 通过；UI 提供重试/另选位置恢复弹窗 |
| A06 | 外部程序修改与未保存改动冲突保护 | Rust 测试 `a06_external_change_detection_and_conflict_guard` 通过；前端集成 Monaco Diff 对比与三选一（另存副本/重新载入/确认覆盖） |
| A07 | 草稿快照强杀恢复、标签位置与放弃后不复活 | Rust 测试 `a07_crash_draft_and_session_recovery_and_discard` 通过；退出拦截强制刷盘确认已接入 |
| A08 | 中文拼音候选回车、撤销、多光标与左右分栏共享模型 | 前端 IME 组合拦截（`compositionstart`/`isComposing`）与 Monaco 共享 `ITextModel` + 独立 `ViewState` 已实现；真实 macOS 拼音输入法手敲交互待桌面实操确认 |
| A09 | UTF-8 BOM、GB18030、UTF-16、CRLF 往返与不可表示字符拦截 | Rust 测试 `a09_encoding_byte_exact_roundtrip_and_lossy_rejection` + 编解码单测全部通过 |
| A10 | 纯文本/代码独立外观、窄窗适配、快捷扩展导入开关与外部打开 | 前端双端键位测试、Rust 快捷扩展 JSON 导入测试与冷/热启动路径队列均通过；Windows 实机 `.exe`/`.msi` 需在 GitHub Actions `windows-latest` 上验证 |

---

## 4. P2 阶段增量验证与实测记录（2026-12-28 14:40）

- **新增自动化测试**：
  - Rust 全量测试增至 **33/33 通过**（新增 `frostnote-core::diff` 行级 Diff 与单块还原 2 项、`frostnote-workspace::replace` 批量替换预览/执行/字节级回滚 1 项、`frostnote-workspace::symbols` 多语言符号/定义/引用索引 1 项、`frostnote-workspace::search` 包含/排除过滤 1 项）；
  - 前端 `vitest` 单测增至 **12/12 通过**（新增自定义快捷键解析/序列化/覆写生效、`⌘K` 标记与历史粘贴和弦、跨文件导航栈、标记管理、历史剪贴板去重截断与宏录制合并）；
  - `cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings`、`vue-tsc --noEmit` 全部 0 警告 0 错误。
- **P2 成品包复测（`dist-release/FrostNote.app`，`17.60 MiB`；`FrostNote_0.1.0_aarch64.dmg`，`7.27 MiB`）**：
  - 零 Sublime Text / `subl` / CDN 引用：`FORBIDDEN_HITS: []`；
  - 连续 5 次冷启动至窗口可见：`[969, 461, 468, 441, 467] ms`，中位数 **`467 ms`**、最慢 **`969 ms`**，主进程 RSS 中位数 **`107.7 MB`**。
- **Build 4215 对照表最新统计**（271 项）：P1 已落地 78/78（70 行为等价 + 8 部分支持）、P2 核心功能组已落地 54 项（51 行为等价 + 3 部分支持，另有 118 项低频细分命令保留「待实现」）、P3 待实现 9 项、明确不适用 12 项。

---

## 5. 当前未验证项与边界说明

1. **Windows 真实构建与运行**：已在代码中完成 Windows 无边框标题栏、Windows 保留文件名过滤、`create_new` 排他创建、原子替换重试、资源管理器显示及 `.github/workflows/release.yml` 配置；因当前环境为 macOS，Windows x64 `.exe`/`.msi` 安装包需推送至 GitHub 触发 `windows-latest` Runner 实测。
2. **人工桌面 GUI 交互项**：macOS 原生拼音输入法候选框回车手感、从 Finder 拖放真实文件、多窗口/四格网格分栏、行级 Diff 槽标点击与「快捷扩展」实机联动，建议直接运行 `dist-release/FrostNote.app` 复核。
3. **P2 细分余项与 P3 远期项**：P2 剩余低频细分命令及 P3（构建系统、控制台、Vim 模式、独立 CLI、原 Sublime 格式导入与原 Python 插件）均完整登记在 `docs/parity.md` 并保持诚实状态，原 Python 插件明确标注为「未验证」。
