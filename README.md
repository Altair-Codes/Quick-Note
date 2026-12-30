# FrostNote · 手记

独立安装、严格纯离线、零账号、零遥测的 **macOS / Windows** 极简文本与代码编辑器。后端基于 **Rust** 安全文件与工作区核心，前端采用 **Tauri 2 + Vue 3 + TypeScript + Monaco Editor** 本地离线打包，在保持打开即写、一键保存的纯粹手感的同时，逐步对齐 **Sublime Text 4（Build 4215）** 高效操作习惯。

---

## 核心特性

- **打开即写，一次按键落盘**：无欢迎页、无示例文本、无登录框；按 `⌘S` / `Ctrl+S` 即按预设规则自动命名写入用户默认目录（默认系统「文稿/随手笔记」，首次实际写入时按需创建，设置中可自由修改）。
- **文件安全优先**：
  - 已有路径的文件原地原子写回（同目录临时文件 + `fsync` + 原子替换），更改默认目录绝不搬迁已有文件；
  - 新文档采用 OS 级排他创建（`O_CREAT | O_EXCL | O_NOFOLLOW` / `create_new`），重名与并发保存自动顺延 ` (2)`，绝不静默覆盖；
  - 同文档串行写入队列与版本号校验，连按保存或保存过程中继续输入不会误清未保存标记；
  - 外部程序修改文件时，无改动自动重载保留光标，有改动弹出差异对比并提供「另存副本 / 重新载入 / 确认覆盖」；
  - 本地私有草稿快照（停止输入 ~1s 落盘，持续输入 ≤5s 刷新，正常退出前强制刷新确认，关闭标签提供「保存 / 保留草稿 / 放弃 / 取消」）。
- **完整编码与大文件保护**：支持 `UTF-8`、`UTF-8 BOM`、`UTF-16 LE/BE`、`GB18030`、`GBK`、`Windows-1252` 与 `LF`/`CRLF` 无损往返；遇到编码无法表示的字符立即拦截提示，拒绝有损覆盖；超过 15 MB 或单行超过 200 KB 自动提供 Rust 分块只读预览与流式查找，严禁截断后保存。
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
# macOS 双架构打包（默认同时产出 Apple Silicon aarch64.dmg 与 Intel x64.dmg，含签名与挂载复核）
./scripts/package-macos.sh
# 或指定单个目标：./scripts/package-macos.sh aarch64-apple-darwin / x86_64-apple-darwin

# Windows (NSIS .exe / .msi) 或当前平台
npm run tauri build
```

### macOS 首次安装说明

本仓库当前开源直发版本采用完整的本地 Ad-hoc Bundle 签名（通过 `codesign --verify --deep --strict`），尚未经过 Apple Developer ID 公证。从浏览器下载 `.dmg` 并将 `FrostNote.app` 拖入「应用程序（`/Applications`）」后，如遇 macOS Gatekeeper 拦截下载隔离标记，可执行一次：

```bash
xattr -cr /Applications/FrostNote.app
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
