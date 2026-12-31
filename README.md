# QuickNote · 快捷笔记

独立安装、严格纯离线、零账号、零遥测的 **macOS / Windows** 极简文本与代码编辑器（原内部代号 FrostNote，应用包名 `QuickNote.app`，Bundle ID `com.altair.quicknote`，macOS 原生支持英文 `QuickNote` / 简体中文 `快捷笔记` 双语显示名）。后端基于 **Rust** 安全文件与工作区核心，前端采用 **Tauri 2 + Vue 3 + TypeScript + Monaco Editor** 本地离线打包，在保持打开即写、一键保存的纯粹手感的同时，逐步对齐 **Sublime Text 4（Build 4215）** 高效操作习惯。

---

## 核心特性

- **打开即写，清晰确认保存格式与位置**：无欢迎页、无示例文本、无登录框；新稿首次按 `⌘S` / `Ctrl+S` 打开紧凑保存面板，一次确认**名称、位置与文件格式**（首屏置顶纯文本、Markdown、SQL、XML、JSON、CSV，并内置可搜索分类清单、自定义扩展名与“保留完整文件名”），默认目录（`<Documents>/随手笔记`，首次写入时按需创建）仅决定默认位置，默认格式仅决定预选项；已有路径文件默认原地更新，也支持在设置中开启「每次手动保存都显示格式」，另存为（`⌘⇧S`）与保存副本随时可安全切换格式且不破坏原文件。
- **文件安全优先**：
  - 已有路径的文件原地原子写回（同目录临时文件 + 权限保留 + `fsync` + 原子替换），更改默认目录绝不搬迁已有文件；
  - 新目标默认采用 OS 级排他创建（`O_CREAT | O_EXCL | O_NOFOLLOW` / `create_new`），重名提供「保留两份（`名称 (2).ext`）/ 替换原文件… / 取消」，确认替换前再次核对目标哈希与身份，防止并发覆盖；
  - 同文档串行写入队列与版本号校验，连按保存或保存过程中继续输入不会误清未保存标记；全部保存按顺序逐篇确认，取消或失败立即停止并准确汇报数量；
  - 外部程序修改文件时，无改动自动重载保留光标，有改动弹出差异对比并提供「另存副本（不变更原绑定）/ 重新载入 / 确认覆盖」；
  - 本地私有草稿快照（停止输入 ~1s 落盘，持续输入 ≤5s 刷新，仅在实盘回执匹配当前版本时显示“草稿已保留”，正常退出前强制刷新确认，关闭草稿保留时退出仍会提示保存或放弃）；
  - Bundle ID（`com.altair.quicknote`）升级首次启动自动检测并校验迁移旧标识数据目录（`com.quicknote.app` / `com.songh.frostnote`），保留旧目录且二次启动幂等，双目录并存时默认保留新数据并提示用户选择。
- **完整编码、主流格式与非文本防护**：支持 `UTF-8`、`UTF-8 BOM`、`UTF-16 LE/BE`、`GB18030`、`GBK`、`Windows-1252` 与 `LF`/`CRLF` 无损往返；检测 XML 编码声明冲突、混合换行与不可表示字符并提前提示；支持大文件（>15 MB 或单行 >200 KB）分块只读预览与流式查找；自动拦截 Word / Excel / PowerPoint / PDF / 二进制 PLIST 等非文本格式（提供系统默认应用打开），并禁止通过改后缀冒充办公格式转换。
- **双模式极简界面与高效编辑**：
  - 单文档居中顶栏，打开第 2 篇起平滑切换为紧凑集成标签行（支持 `⌘/Ctrl` / `Shift` 多选标签批量关闭与一键分栏对照）；
  - 支持单栏 / 左右双栏 / 上下双栏 / 2×2 网格分栏、同文件多视图独立光标滚动，以及多窗口与多根目录工作区；
  - 纯文本纸感留白自动换行，代码自动切换行号、缩进参考线与语法高亮，支持对纯文本/代码分别设置浅/深色与自定义主题配色；
  - 多光标（`⌘D` / `Ctrl+D`、跳过匹配、按行拆分选区）、行排序与去重、大小写转换、注释、折叠、软撤销（`⌘U` / `Ctrl+U`）、光标标记（`⌘K ⌘Space/A/X/W/G`）、30 条历史剪贴板粘贴（`⌘K ⌘V`）、宏录制与回放（`⌃Q` / `⌃⇧Q`）、离线英文拼写检查与纯净打印；
- **项目导航、批量替换、语言索引与行级差异**：
  - 多根目录项目树（含新建 `.env`/`Makefile`、自定义排除规则、Git 文件状态徽标）、模糊找文件（`⌘P` / `Ctrl+P`）、并发项目检索与**先预览再执行的一键回滚批量替换**（`⌘⇧F` / `Ctrl+Shift+F`）、增量查找（`⌘I` / `Ctrl+I`）；
  - 文件符号（`⌘R`）、项目符号（`⌘⇧R`）、定义跳转与侧览（`F12`）、项目引用（`⇧F12`）、代码片段补全、书签（`⌘F2` / `F2`）与跨文件前进/后退导航（`⌃-` / `⌃⇧-`）；
  - 行级增量 Diff 槽标与单块精确还原，支持切换相对磁盘版本 / Git 暂存区 / Git HEAD 差异对比；设置窗口支持实时录制与覆写自定义快捷键。
- **与「快捷扩展」解耦联动**：完整支持冷/热启动系统打开单文件、多文件与目录（相同文件聚焦原标签不丢改动），支持一次性预览导入快捷扩展导出的常用目录 JSON（默认关闭开关，随时停用不影响独立使用）。

---

## 本地开发与验证

### 环境要求

- Node.js `>= 20.19`（推荐 Node 22，见 `.nvmrc`）
- Rust stable 工具链
- macOS：Xcode Command Line Tools（macOS 13.0+）
- Windows：MSVC Build Tools + WebView2 Runtime

### 常用命令

```bash
# 安装前端依赖
npm install

# 前端类型检查与单元测试
npm run typecheck
npm run test:unit

# Rust 静态检查与全量单测
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# 启动本地开发调试
npm run tauri dev
```

### 本地打包发布版安装包

```bash
# macOS Universal 通用单包（同时包含 arm64 + x86_64，含 Info.plist/双语/lipo 全量校验、签名与 DMG 挂载复核）
./scripts/package-macos.sh

# Windows (NSIS .exe / .msi) 或当前平台
npm run tauri build
```

### macOS 首次安装说明

本仓库当前开源直发版本采用完整的本地 Ad-hoc Bundle 签名（通过 `codesign --verify --deep --strict`），尚未经过 Apple Developer ID 公证。从浏览器下载 `QuickNote-<version>-universal.dmg` 并将 `QuickNote.app` 拖入「应用程序（`/Applications`）」后，如遇 macOS Gatekeeper 拦截下载隔离标记，可执行一次：

```bash
xattr -cr /Applications/QuickNote.app
```

或在 **系统设置 → 隐私与安全性** 底部点击「仍要打开」即可正常使用。

---

## 项目结构

| 目录 / 文件 | 职责 |
|---|---|
| `crates/frostnote-core` | Rust 纯内存业务核心：配置模型、跨平台命名清洗、无损编解码、保存策略决策、快捷扩展 JSON 解析 |
| `crates/frostnote-fs` | Rust 安全文件系统：OS 排他创建、原子原位替换、文档串行写队列、外部冲突检测、私有草稿与会话存储、大文件分块流式引擎 |
| `crates/frostnote-workspace` | Rust 工作区服务：项目树懒加载、模糊文件查找、可取消并发全文检索、纯 Rust `.git/HEAD` 分支探测 |
| `src-tauri` | Tauri 2 双端桌面外壳：macOS 原生菜单与 Overlay 标题栏、Windows 无边框标题栏、独立设置窗口、单实例与系统打开接管 |
| `src` | Vue 3 + TypeScript + Monaco Editor 本地离线前端 |
| `docs/parity.md` | Sublime Text 4 Build 4215 全量静态命令与双端键位对照追踪表 |
| `.github/workflows/release.yml` | GitHub Actions macOS + Windows 双端自动化测试与打包工作流 |

---

## 开源协议

[MIT License](LICENSE)
