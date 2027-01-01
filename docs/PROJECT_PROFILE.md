# QuickNote（快捷笔记）项目属性与 UI 落位档案

> 本文件记录 **QuickNote** 的专属身份、架构、安全红线、UI 落位现状与联动契约。
> 配套统一视觉与微交互规范见同目录 [QUICK_SUITE_UI_DESIGN_SYSTEM.md](QUICK_SUITE_UI_DESIGN_SYSTEM.md)。

---

## 1. 项目基础属性

| 属性项 | 当前实测值 |
| --- | --- |
| 产品名称 / 包名 | `QuickNote` / `QuickNote.app`（原内部代号 `FrostNote`） |
| 双语显示名 | 简体中文：**快捷笔记** · English：**QuickNote** |
| Bundle Identifier | `com.altair.quicknote`（自动无损迁移旧目录 `com.quicknote.app` / `com.songh.frostnote`） |
| 仓库地址 | <https://github.com/Altair-Codes/Quick-Note> |
| 当前配置版本 | `0.1.10`（`package.json` / `src-tauri/tauri.conf.json` / `Cargo.toml`） |
| 支持平台与架构 | macOS 13.0+ Universal 2（`arm64` + `x86_64`）；Windows x64（NSIS） |
| 开源协议 | MIT License |
| 默认保存目录 | `<Documents>/随手笔记`（首次写入按需创建，修改默认目录不搬迁旧文件） |
| 核心技术栈 | Tauri 2（`^2.13.0`）+ Rust Workspace + Vue 3.5 + Pinia 2.3 + TypeScript 5.8 + Monaco Editor 0.52（全本地离线打包） |

---

## 2. 产品定位与核心能力

- **定位**：Quick 家族中的独立离线极简文本与代码编辑器，打开即写，兼顾快速随手记与 Sublime Text 4（Build 4215）级高效编辑能力（命令追踪见 [parity.md](parity.md)）。
- **核心能力**：
  - **开箱即写与安全保存**：无欢迎页与登录框；新稿首次 `⌘S` 弹出紧凑保存面板确认名称、位置与格式（支持自定义扩展名与保留完整文件名），已有路径文件原地原子更新。
  - **完整编码与大文件引擎**：`UTF-8` / `UTF-8 BOM` / `UTF-16 LE/BE` / `GB18030` / `GBK` / `Windows-1252` 与 `LF`/`CRLF` 无损往返；大文件（`>15 MB` 或单行 `>200 KB`）自动切换分块只读预览与流式检索；拦截 Word/Excel/PPT/PDF/二进制 plist 等非文本文件。
  - **工作区与代码效率**：多根目录项目树、模糊找文件（`⌘P`）、并发检索与可一键回滚批量替换（`⌘⇧F`）、多光标、宏、30 条历史剪贴板、书签、文件/项目符号跳转、行级 Git/磁盘增量 Diff、Markdown 离线分栏预览。
  - **自动草稿与会话恢复**：停止输入 ~1s 落盘私有草稿，正常退出前强制刷新；支持多窗口与多栏分屏。

---

## 3. 工程模块架构

| 模块 / 路径 | 职责说明 |
| --- | --- |
| `crates/frostnote-core` | Rust 纯内存业务核心：配置契约、命名清洗、无损编解码、保存策略、快捷扩展 JSON 解析、`updater.rs` 更新清单模型与 HTTPS 白名单校验 |
| `crates/frostnote-fs` | 安全文件系统：`O_CREAT \| O_EXCL \| O_NOFOLLOW` 独占创建、同目录临时文件 + `fsync` 原子替换、串行写队列、外部修改冲突检测、私有草稿与大文件流式引擎 |
| `crates/frostnote-workspace` | 多根目录项目树懒加载、模糊文件查找、可取消并发全文检索、纯 Rust `.git/HEAD` 分支探测 |
| `src-tauri/` | Tauri 2 双端桌面外壳：`tauri.conf.json`、`window.rs`（Overlay 标题栏与多窗/设置窗）、`updater.rs`（下载/SHA-256/`codesign`/原子替换）、`platform.rs`（伴生应用探测）、`commands.rs` |
| `src/stores/` | Pinia 状态层：`documents.ts`、`settings.ts`、`ui.ts`、`workspace.ts`、`updater.ts`、`companion.ts` |
| `src/components/` | Vue 3 视图组件：`TitleBar.vue`、`Sidebar.vue`、`EditorPane.vue`、`StatusBar.vue`、`MarkdownPreviewPane.vue`、`LargeFileViewer.vue`、`SpringSegmentedControl.vue`、`ThemeToggleButton.vue`、`DynamicIslandToast.vue`、`FolderPopover.vue`、`CommandPalette.vue`、`SaveSheet.vue`、`DialogsOverlay.vue`、`PeekAndIncrementalOverlay.vue`、`TreeItem.vue`、`Icon.vue` |
| `src/styles/` & `src/utils/` | `tokens.css`、`base.css`、`themes.ts`（4 组 AAA 双模式预设）、`spring.ts`（阻尼弹簧与 View Transitions 水波切换）、`editor/monaco-env.ts` |

---

## 4. 安全底线与工程红线

1. **纯离线零遥测**：除用户主动或静默检查更新请求 GitHub Releases 清单外，无任何联网行为、账号或统计上传。
2. **文件写入零覆写**：新文件强制 OS 级排他创建；重名替换前复核目标哈希与文件身份；禁止通过改后缀冒充办公文档转换。
3. **Node 环境约束**：前端类型检查、单元测试与构建需使用 Node `>= 20.19`（推荐 `.nvmrc` 指定的 Node 22）。
4. **测试产物清理**：每次构建或测试验证完成后清理临时 `dist/`、`target/debug/` 等构建缓存。

---

## 5. UI 架构与液态玻璃体系落位状态

`QuickNote` 是 [QUICK_SUITE_UI_DESIGN_SYSTEM.md](QUICK_SUITE_UI_DESIGN_SYSTEM.md) 的**基准参考实现**，核心能力均已落地：

| 规范维度 | 落位状态 | 关键实现位置 |
| --- | :---: | --- |
| `48px` 红绿灯同轴顶栏（`{ x: 16, y: 24 }`） | 已落地 | `src-tauri/tauri.conf.json`、`src-tauri/src/window.rs`、`TitleBar.vue` |
| 应用内多层液态玻璃 + `14/12/8/999px` 同心圆角 | 已落地 | `src/styles/tokens.css`、`src/styles/base.css`、`Sidebar.vue`、`TitleBar.vue` |
| 白日 / 跟随系统 / 夜晚 + 4 组 AAA 自然色板与 Monaco 同步 | 已落地 | `ThemeToggleButton.vue`、`src/styles/themes.ts`、`src/editor/monaco-env.ts`、`SettingsApp.vue` |
| 弹簧分段胶囊（`k = 320, c = 23`）与按钮微缩反馈 | 已落地 | `SpringSegmentedControl.vue`、`src/utils/spring.ts` |
| 底部居中灵动岛状态胶囊 Toast | 已落地 | `DynamicIslandToast.vue` |
| 左下角醒目八齿设置齿轮（`16px`）+ 更新红/强调点 + 等宽字数 | 已落地 | `StatusBar.vue`、`Icon.vue`、`FolderPopover.vue` |
| 专注模式 `48px` 无边框拖拽安全区 + `Esc` 退出 | 已落地 | `App.vue`、`EditorPane.vue` |
| 无障碍降级（`prefers-reduced-motion`） | 已落地 | `src/styles/base.css`、`src/utils/spring.ts` |

---

## 6. Quick 家族伴生联动契约

- **与 `QuickExtensions`（`com.altair.quickextensions`）**：
  - 通过 `src-tauri/src/platform.rs` 与 `src/stores/companion.ts` 动态检测 `/Applications/QuickExtensions.app` 及 Spotlight `com.altair.quickextensions`；
  - **仅检测到已安装时**，在设置页与左下角目录弹层展示「一键同步快捷扩展常用目录」（读取对方 `~/Library/Application Support/QuickExtensions/settings.json` 的 `favorites.items`）及打开入口；未安装时完全隐藏，不影响独立使用；
  - 完整承接 Finder 右键「用快捷笔记打开」的冷/热启动多文件与目录打开请求。
- **与 `QuickZip`（`com.altair.quickzip`）**：
  - 保持零强耦合；后续扩展压缩/归档快捷入口时，须同样以路径 + `CFBundleIdentifier` 存在性探测为前提。

---

## 7. 应用内热更新与构建验证命令

- **更新清单地址**：`https://github.com/Altair-Codes/Quick-Note/releases/latest/download/update-manifest.json`
- **更新校验链**：GitHub HTTPS 白名单（逐跳检查重定向） → 常量时间 SHA-256 校验 → Bundle ID / 版本核验 → macOS `codesign --verify --deep --strict` → 刷新未保存草稿与会话 → 原子替换重启（Windows 校验后唤起静默安装器）。
- **常用校验与打包命令**：

```bash
# 前端类型检查、单测与构建（需 Node >= 20.19）
npm run typecheck
npm run test:unit
npm run build

# Rust 格式、静态检查与全量单测
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# 本地打包 macOS Universal DMG + ZIP + update-manifest.json
./scripts/package-macos.sh
```
