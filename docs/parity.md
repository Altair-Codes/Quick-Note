# FrostNote（手记）｜Sublime Text 4 Build 4215 功能对照基线

> 本文件由只读基线脚本 `scripts/extract-sublime-baseline.py` 基于 Sublime Text 4 **Build 4215** 静态默认包提取生成。
> **独立运行声明**：FrostNote 为完全独立、严格纯离线的 macOS + Windows 编辑器，构建产物与运行时**不依赖、不调用、不修改** Sublime Text。本表仅用于追踪功能对齐进度，严禁删除未支持项。

## 1. 基线统计摘要

- **静态基线版本**：Sublime Text 4 Build 4215
- **Mac 默认键位条目数**：`342` 条
- **Windows 默认键位条目数**：`353` 条
- **Mac 六处静态入口去重命令数**（主菜单 / Mac 默认键位 / 命令面板 / 编辑区右键 / 标签右键 / 侧栏右键）：`267` 个
- **双端七处静态入口去重总命令数**（含 Windows 默认键位）：`271` 个
- **分阶段分布**：P1 核心 `78` 项 ｜ P2 进阶 `172` 项 ｜ P3 工具与扩展 `9` 项 ｜ 明确不适用 `12` 项

## 2. 状态定义与兼容边界

- **状态枚举**：`待实现` ｜ `部分支持` ｜ `行为等价` ｜ `原格式兼容` ｜ `已验证` ｜ `明确不适用`
- **兼容三层分离**：功能行为等价 ≠ 原配置格式可直接读取 ≠ 原 Python 插件可直接运行。P3 原 Python 插件在未通过独立宿主隔离实测前，统一标注为「未验证」。

## 3. 全量命令对照清单

| 阶段 | 原命令标识 (`command`) | 来源入口 | 典型参数 / 上下文 | 默认键位 (Mac / Win) | FrostNote 入口 | 状态 | 验收与差异说明 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | `auto_complete` | Mac默认键位、Win默认键位、主菜单 | ctx: `auto_complete_visible、preceding_text、selection_empty` | Mac: `tab` / `ctrl+space`<br/>Win: `tab` / `ctrl+space` | 编辑 → 触发代码补全 / ⌃Space | 部分支持 | 已完成实现；验收覆盖：Monaco 内置语言补全 |
| P1 | `clear_recent_files` | 主菜单 | — | Mac: —<br/>Win: — | 文件 → 清除最近打开 | 行为等价 | 已完成实现；验收覆盖：最近列表清空 |
| P1 | `close` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+w`<br/>Win: `ctrl+w` | 文件 → 关闭标签 / ⌘W / Ctrl+W | 行为等价 | 已完成实现；验收覆盖：A07 关标签四选一 |
| P1 | `close_all` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 文件 → 关闭全部标签 | 行为等价 | 已完成实现；验收覆盖：多脏文档关闭确认 |
| P1 | `close_file` | Win默认键位 | — | Mac: —<br/>Win: `ctrl+f4` | 文件 → 关闭标签 / ⌘W / Ctrl+W | 行为等价 | 已完成实现；验收覆盖：A07 |
| P1 | `close_others_by_index` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 标签右键 → 关闭其他标签 | 行为等价 | 已完成实现；验收覆盖：标签右键验收 |
| P1 | `close_to_right_by_index` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 标签右键 → 关闭右侧标签 | 行为等价 | 已完成实现；验收覆盖：标签右键验收 |
| P1 | `copy` | Mac默认键位、Win默认键位、主菜单、编辑区右键 | — | Mac: `super+c`<br/>Win: `ctrl+insert` / `ctrl+c` | 编辑 → 复制 / ⌘C / Ctrl+C | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `copy_path` | 命令面板、编辑区右键 | — | Mac: —<br/>Win: — | 标签右键 → 复制文件路径 | 行为等价 | 已完成实现；验收覆盖：标签右键验收 |
| P1 | `cut` | Mac默认键位、Win默认键位、主菜单、编辑区右键 | — | Mac: `super+x`<br/>Win: `shift+delete` / `ctrl+x` | 编辑 → 剪切 / ⌘X / Ctrl+X | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `decrease_font_size` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+minus` / `super+keypad_minus`<br/>Win: `ctrl+keypad_minus` / `ctrl+-` | 视图 → 减小字号 / ⌘- / Ctrl+- | 行为等价 | 已完成实现；验收覆盖：外观实时同步 |
| P1 | `delete_file` | 侧栏右键 | `{"files":[],"prompt":false}` | Mac: —<br/>Win: — | 侧栏右键 → 删除文件（确认） | 部分支持 | 已完成实现；验收覆盖：侧栏文件操作 |
| P1 | `duplicate_line` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+d`<br/>Win: `ctrl+shift+d` | 编辑 → 复制行 / ⌘⇧D | 行为等价 | 已完成实现；验收覆盖：行操作单测 |
| P1 | `edit_settings` | Mac默认键位、主菜单、命令面板 | `{"base_file":"${packages}/Default/Preferences.sublime-settings","default":"// Settings in here override those in \"Default/Preferences.sublime-settings\",\n// and are overridden in turn by syntax-specific settings.\n{\n\t$0\n}\n"}；{"base_file":"${packages}/Default/Distraction Free.sublime-settings","default":"{\n\t$0\n}\n"}` | Mac: `super+,`<br/>Win: — | 独立设置窗口 / ⌘, / Ctrl+, | 行为等价 | 已完成实现；验收覆盖：A02, A10 |
| P1 | `exit` | 主菜单 | — | Mac: —<br/>Win: — | 应用退出 / ⌘Q / Alt+F4 | 行为等价 | 已完成实现；验收覆盖：A07 退出前强制刷盘 |
| P1 | `expand_selection` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"to":"tag"}；{"to":"smart"}`（ctx: `selector`） | Mac: `super+l` / `super+alt+l`<br/>Win: `ctrl+l` / `alt+l` | 选择 → 扩展选区（行/词/括号） | 部分支持 | 已完成实现；验收覆盖：括号与词选区 |
| P1 | `find_all_under` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+super+g`<br/>Win: `alt+f3` | 选择 → 选中所有相同内容 | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `find_next` | Mac默认键位、Win默认键位、主菜单 | ctx: `panel、panel_has_focus` | Mac: `super+g` / `keypad_enter`<br/>Win: `f3` / `keypad_enter` | 查找 → 查找下一个 / ⌘G / F3 | 行为等价 | 已完成实现；验收覆盖：查找验收 |
| P1 | `find_prev` | Mac默认键位、Win默认键位、主菜单 | ctx: `panel、panel_has_focus` | Mac: `super+shift+g` / `shift+keypad_enter`<br/>Win: `shift+f3` / `shift+keypad_enter` | 查找 → 查找上一个 / ⌘⇧G / Shift+F3 | 行为等价 | 已完成实现；验收覆盖：查找验收 |
| P1 | `find_under_expand` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+d`<br/>Win: `ctrl+d` | 选择 → 选中下一个相同内容 / ⌘D / Ctrl+D | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `find_under_expand_skip` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+d`<br/>Win: `ctrl+k ctrl+d` | 选择 → 跳过并选中下一个 / ⌘K ⌘D | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `focus_group` | Mac默认键位、Win默认键位、主菜单 | `{"group":0}；{"group":1}` | Mac: `ctrl+1` / `ctrl+2`<br/>Win: `ctrl+1` / `ctrl+2` | 快捷键 → 切换左/右分栏焦点 | 部分支持 | 已完成实现；验收覆盖：A08 |
| P1 | `fold` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+alt+[`<br/>Win: `ctrl+shift+[` | 视图 → 折叠代码块 | 行为等价 | 已完成实现；验收覆盖：代码编辑验收 |
| P1 | `increase_font_size` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+equals` / `super+plus`<br/>Win: `ctrl+keypad_plus` / `ctrl++` | 视图 → 增大字号 / ⌘+ / Ctrl+= | 行为等价 | 已完成实现；验收覆盖：外观实时同步 |
| P1 | `indent` | Mac默认键位、Win默认键位、主菜单 | ctx: `text` | Mac: `super+]` / `tab`<br/>Win: `tab` / `ctrl+]` | 编辑 → 增加缩进 / ⌘] / Ctrl+] | 行为等价 | 已完成实现；验收覆盖：缩进单测 |
| P1 | `join_lines` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+j`<br/>Win: `ctrl+shift+j` | 编辑 → 合并行 / ⌘J / Ctrl+J | 行为等价 | 已完成实现；验收覆盖：行操作单测 |
| P1 | `lower_case` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+l`<br/>Win: `ctrl+k ctrl+l` | 编辑 → 转为小写 | 行为等价 | 已完成实现；验收覆盖：大小写转换单测 |
| P1 | `move_to` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"to":"brackets"}` | Mac: `ctrl+m`<br/>Win: `home` / `end` | 导航 → 括号匹配/行首行尾跳转 | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `new_file` | Mac默认键位、Win默认键位、主菜单、标签右键 | — | Mac: `super+n`<br/>Win: `ctrl+n` | 文件 → 新建 / ⌘N / Ctrl+N | 行为等价 | 已完成实现；验收覆盖：A01, A02 |
| P1 | `new_file_at` | 侧栏右键 | `{"dirs":[]}` | Mac: —<br/>Win: — | 侧栏右键 → 在此新建文件 | 行为等价 | 已完成实现；验收覆盖：支持 .env/Makefile |
| P1 | `new_folder` | 侧栏右键 | `{"dirs":[]}` | Mac: —<br/>Win: — | 侧栏右键 → 新建文件夹 | 行为等价 | 已完成实现；验收覆盖：项目树操作 |
| P1 | `next_view` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+]` / `super+alt+right`<br/>Win: `ctrl+pagedown` / `ctrl+shift+pagedown` | 切换下一标签 | 行为等价 | 已完成实现；验收覆盖：多标签导航 |
| P1 | `open_dir` | 主菜单、命令面板、编辑区右键 | `{"dir":"$packages"}；{"dir":"$file_path","file":"$file_name"}` | Mac: —<br/>Win: — | 底栏/标签右键 → 在 Finder/资源管理器中显示 | 行为等价 | 已完成实现；验收覆盖：A02, A04 |
| P1 | `open_recent_file` | 主菜单 | `{"index":0}；{"index":1}` | Mac: —<br/>Win: — | 文件 → 最近打开 | 行为等价 | 已完成实现；验收覆盖：会话恢复验收 |
| P1 | `paste` | Mac默认键位、Win默认键位、主菜单、编辑区右键 | — | Mac: `super+v`<br/>Win: `shift+insert` / `ctrl+v` | 编辑 → 粘贴 / ⌘V / Ctrl+V | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `permute_lines` | 主菜单、命令面板 | `{"operation":"reverse"}；{"operation":"unique"}` | Mac: —<br/>Win: — | 编辑 → 行去重 / 倒序 | 行为等价 | 已完成实现；验收覆盖：文本变换单测 |
| P1 | `prev_view` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+[` / `super+alt+left`<br/>Win: `ctrl+pageup` / `ctrl+shift+pageup` | 切换上一标签 | 行为等价 | 已完成实现；验收覆盖：多标签导航 |
| P1 | `prompt_open` | Mac默认键位、主菜单 | — | Mac: `super+o`<br/>Win: — | 文件 → 打开 / ⌘O / Ctrl+O | 行为等价 | 已完成实现；验收覆盖：A01, A04 |
| P1 | `prompt_open_file` | Win默认键位、主菜单、标签右键 | — | Mac: —<br/>Win: `ctrl+o` | 文件 → 打开 / ⌘O / Ctrl+O | 行为等价 | 已完成实现；验收覆盖：A01, A04 |
| P1 | `prompt_open_folder` | 主菜单 | — | Mac: —<br/>Win: — | 文件 → 打开文件夹 | 行为等价 | 已完成实现；验收覆盖：项目侧栏验收 |
| P1 | `prompt_save_as` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+s`<br/>Win: `ctrl+shift+s` | 文件 → 另存为 / ⌘⇧S / Ctrl+Shift+S / 底栏格式菜单「另存为其他格式…」 | 行为等价 | 已升级统一保存面板（名称/位置/可搜索格式/编码换行），支持安全改存新格式保留原文件与独立「保存副本」；验收覆盖：A04, S04, S05, S09 |
| P1 | `redo` | Mac默认键位、Win默认键位 | — | Mac: `super+shift+z`<br/>Win: `ctrl+shift+z` | 编辑 → 重做 / ⌘⇧Z / Ctrl+Y | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `redo_or_repeat` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+y`<br/>Win: `ctrl+y` | 编辑 → 重做 / ⌘⇧Z / Ctrl+Y | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `rename_path` | 侧栏右键 | `{"paths":[]}` | Mac: —<br/>Win: — | 标签双击/侧栏右键 → 重命名 | 行为等价 | 已完成实现；验收覆盖：安全重命名 |
| P1 | `reopen` | 主菜单 | `{"encoding":"utf-8"}；{"encoding":"utf-16 le"}` | Mac: —<br/>Win: — | 底栏编码菜单 → 按指定编码重新打开 | 行为等价 | 已完成实现；验收覆盖：A09 |
| P1 | `reopen_last_file` | Mac默认键位、Win默认键位、主菜单 | `{"source":"window"}` | Mac: `super+shift+t`<br/>Win: `ctrl+shift+t` | 文件 → 恢复关闭的标签 / ⌘⇧T | 行为等价 | 已完成实现；验收覆盖：标签恢复验收 |
| P1 | `replace_all` | Mac默认键位、Win默认键位 | ctx: `panel、panel_has_focus` | Mac: `ctrl+alt+keypad_enter` / `ctrl+alt+enter`<br/>Win: `ctrl+alt+keypad_enter` / `ctrl+alt+enter` | 查找 → 全部替换（支持选区范围） | 行为等价 | 已完成实现；验收覆盖：替换验收 |
| P1 | `replace_next` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+alt+e`<br/>Win: `ctrl+shift+h` | 查找 → 替换当前匹配 | 行为等价 | 已完成实现；验收覆盖：替换验收 |
| P1 | `reset_font_size` | 主菜单 | — | Mac: —<br/>Win: — | 视图 → 重置字号 / ⌘0 / Ctrl+0 | 行为等价 | 已完成实现；验收覆盖：外观实时同步 |
| P1 | `revert` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 文件 → 恢复为磁盘版本 | 行为等价 | 已完成实现；验收覆盖：A06 |
| P1 | `run_macro_file` | Mac默认键位、Win默认键位、主菜单 | `{"file":"res://Packages/Default/Delete Line.sublime-macro"}；{"file":"res://Packages/Default/Add Line Before.sublime-macro"}`（ctx: `eol_selector、following_text、overlay_has_focus`） | Mac: `super+keypad_enter` / `super+shift+keypad_enter`<br/>Win: `ctrl+keypad_enter` / `ctrl+shift+keypad_enter` | 编辑 → 删除行/行编辑快捷动作 | 部分支持 | 已完成实现；验收覆盖：常用行操作等价映射 |
| P1 | `save` | Mac默认键位、Win默认键位、主菜单 | `{"async":true}；{"async":true,"encoding":"utf-8"}` | Mac: `super+s`<br/>Win: `ctrl+s` | 文件 → 保存 / ⌘S / Ctrl+S | 行为等价 | 新稿首次弹出统一保存与格式面板（支持 SQL/XML/MD/JSON/CSV 及主流文本格式、别名与复合后缀、身份核对替换），已绑定文件默认原地写回且支持开启「每次手动保存都显示格式」；验收覆盖：A02–A05, A09, S01–S09, S12–S14 |
| P1 | `save_all` | Mac默认键位、主菜单、命令面板 | — | Mac: `super+alt+s`<br/>Win: — | 文件 → 全部保存 / ⌘⌥S | 行为等价 | 按顺序逐篇保存并在未绑定新稿处逐个弹窗确认；取消或失败立即中止并准确报告已保存与剩余数量；验收覆盖：S10 |
| P1 | `select_all` | Mac默认键位、Win默认键位、主菜单、命令面板、编辑区右键 | — | Mac: `super+a`<br/>Win: `ctrl+a` | 选择 → 全选 / ⌘A / Ctrl+A | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `select_by_index` | Mac默认键位、Win默认键位、主菜单 | `{"index":0}；{"index":1}` | Mac: `super+1` / `super+2`<br/>Win: `alt+1` / `alt+2` | ⌘1–⌘9 / Alt+1–9 切换标签 | 行为等价 | 已完成实现；验收覆盖：多标签导航 |
| P1 | `select_lines` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"forward":false}；{"forward":true}` | Mac: `ctrl+shift+up` / `ctrl+shift+down`<br/>Win: `ctrl+alt+up` / `ctrl+alt+down` | 选择 → 向上/下添加光标 / ⌃⇧↑↓ | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `set_layout` | Mac默认键位、Win默认键位、主菜单 | `{"cols":[0.0,1.0],"rows":[0.0,1.0],"cells":[[0,0,1,1]]}；{"cols":[0.0,0.5,1.0],"rows":[0.0,1.0],"cells":[[0,0,1,1],[1,0,2,1]]}` | Mac: `super+alt+1` / `super+alt+2`<br/>Win: `alt+shift+1` / `alt+shift+2` | 顶栏分栏按钮 → 单栏 / 左右双栏 | 部分支持 | 已完成实现；验收覆盖：A08 同文档共享模型双视图 |
| P1 | `set_line_ending` | 主菜单 | `{"type":"windows"}；{"type":"unix"}` | Mac: —<br/>Win: — | 底栏编码菜单 → 切换 LF / CRLF | 行为等价 | 已完成实现；验收覆盖：A09 |
| P1 | `show_overlay` | Mac默认键位、Win默认键位、主菜单 | `{"overlay":"goto","show_files":true}；{"overlay":"goto","text":"@"}` | Mac: `super+t` / `super+p`<br/>Win: `ctrl+p` / `ctrl+shift+p` | 快速跳转 / ⌘P 找文件 / ⌃G 跳行 / ⌘⇧P 命令面板 | 部分支持 | 已完成实现；验收覆盖：⌘P 找文件与 ⌃G 跳行 |
| P1 | `show_panel` | Mac默认键位、Win默认键位、主菜单 | `{"panel":"find","reverse":false}；{"panel":"incremental_find","reverse":false}`（ctx: `panel_visible`） | Mac: `super+i` / `super+shift+i`<br/>Win: `ctrl+i` / `ctrl+shift+i` | 查找/替换/项目内检索 (⌘F / ⌘⌥F / ⌘⇧F) | 部分支持 | 已完成实现；验收覆盖：单文件正则替换与项目只读检索 |
| P1 | `single_selection` | Mac默认键位、Win默认键位、主菜单 | ctx: `num_selections` | Mac: `escape`<br/>Win: `escape` | Esc → 退出多光标 | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `sort_lines` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"case_sensitive":false}；{"case_sensitive":true}` | Mac: `f5` / `ctrl+f5`<br/>Win: `f9` / `ctrl+f9` | 编辑 → 行排序 / F5 / F9 | 行为等价 | 已完成实现；验收覆盖：文本变换单测 |
| P1 | `split_selection_into_lines` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+shift+l`<br/>Win: `ctrl+shift+l` | 选择 → 按行拆分选区 / ⌘⇧L / Ctrl+Shift+L | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `swap_case` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 编辑 → 翻转大小写 | 行为等价 | 已完成实现；验收覆盖：大小写转换单测 |
| P1 | `swap_line_down` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+super+down`<br/>Win: `ctrl+shift+down` | 编辑 → 下移行 / ⌘⌃↓ / Ctrl+Shift+↓ | 行为等价 | 已完成实现；验收覆盖：行操作单测 |
| P1 | `swap_line_up` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+super+up`<br/>Win: `ctrl+shift+up` | 编辑 → 上移行 / ⌘⌃↑ / Ctrl+Shift+↑ | 行为等价 | 已完成实现；验收覆盖：行操作单测 |
| P1 | `title_case` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 编辑 → 词首大写 | 行为等价 | 已完成实现；验收覆盖：大小写转换单测 |
| P1 | `toggle_comment` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"block":false}；{"block":true}` | Mac: `super+forward_slash` / `super+alt+forward_slash`<br/>Win: `ctrl+/` / `ctrl+shift+/` | 编辑 → 切换行/块注释 / ⌘/ / Ctrl+/ | 行为等价 | 已完成实现；验收覆盖：注释单测 |
| P1 | `toggle_distraction_free` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+ctrl+shift+f`<br/>Win: `shift+f11` | 视图 → 专注模式 | 行为等价 | 已完成实现；验收覆盖：A10 |
| P1 | `toggle_full_screen` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+ctrl+f`<br/>Win: `f11` | 视图 → 全屏 / ⌘⌃F / F11 | 行为等价 | 已完成实现；验收覆盖：A10 |
| P1 | `toggle_minimap` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 视图/命令面板 → 显示或隐藏缩略图 | 行为等价 | 已完成实现；验收覆盖：A10 |
| P1 | `toggle_setting` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"setting":"translate_tabs_to_spaces"}；{"setting":"word_wrap"}` | Mac: `f6`<br/>Win: `f6` | 视图/命令面板 → 自动换行/行号/缩略图切换 | 行为等价 | 已完成实现；验收覆盖：A10 |
| P1 | `toggle_side_bar` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+b`<br/>Win: `ctrl+k ctrl+b` | 顶栏侧栏图标 / ⌘K ⌘B / Ctrl+K Ctrl+B | 行为等价 | 已完成实现；验收覆盖：A10 |
| P1 | `undo` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+z`<br/>Win: `ctrl+z` | 编辑 → 撤销 / ⌘Z / Ctrl+Z | 行为等价 | 已完成实现；验收覆盖：A08 |
| P1 | `unfold` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+alt+]`<br/>Win: `ctrl+shift+]` | 视图 → 展开代码块 | 行为等价 | 已完成实现；验收覆盖：代码编辑验收 |
| P1 | `unfold_all` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+0` / `super+k super+j`<br/>Win: `ctrl+k ctrl+0` / `ctrl+k ctrl+j` | 视图 → 全部展开 | 行为等价 | 已完成实现；验收覆盖：代码编辑验收 |
| P1 | `unindent` | Mac默认键位、Win默认键位、主菜单 | ctx: `preceding_text、setting.shift_tab_unindent、text` | Mac: `super+[` / `shift+tab`<br/>Win: `shift+tab` / `ctrl+[` | 编辑 → 减少缩进 / ⌘[ / Ctrl+[ | 行为等价 | 已完成实现；验收覆盖：缩进单测 |
| P1 | `upper_case` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+u`<br/>Win: `ctrl+k ctrl+u` | 编辑 → 转为大写 | 行为等价 | 已完成实现；验收覆盖：大小写转换单测 |
| P2 | `$dictionaries` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `$file_types` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `$macros` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `arithmetic` | 命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `auto_complete_open_link` | Mac默认键位、Win默认键位 | ctx: `auto_complete_visible` | Mac: `f12` / `super+alt+down`<br/>Win: `f12` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `auto_indent_tag` | Mac默认键位、Win默认键位 | ctx: `following_text、preceding_text、selection_empty` | Mac: `enter` / `shift+enter`<br/>Win: `enter` / `shift+enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `cancel` | Win默认键位 | — | Mac: —<br/>Win: `escape` | Esc 退出浮层/多光标/录制 | 行为等价 | P2 已实现；统一取消语义 |
| P2 | `cancel_find` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `chain` | Mac默认键位、Win默认键位 | ctx: `panel、panel_has_focus` | Mac: `shift+keypad_enter` / `shift+enter`<br/>Win: `shift+keypad_enter` / `shift+enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `choose_font` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `clear_bookmarks` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"name":"mark"}` | Mac: `super+shift+f2` / `super+k super+g`<br/>Win: `ctrl+shift+f2` / `ctrl+k ctrl+g` | 命令面板 → 清除当前文档全部书签 | 行为等价 | P2 已实现；书签管理 |
| P2 | `clear_fields` | Mac默认键位、Win默认键位 | ctx: `has_next_field、has_prev_field` | Mac: `escape`<br/>Win: `escape` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `clear_missing_recent_projects_and_workspaces` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `clear_recent_projects_and_workspaces` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `clone_file` | 主菜单、命令面板、标签右键 | `{"add_to_selection":true,"retain_viewport_position":true}；{"add_to_selection":true,"group":-1,"index":-1,"retain_viewport_position":true}` | Mac: —<br/>Win: — | 标签右键 → 在分栏中打开同一文件（同文件多视图） | 行为等价 | P2 已实现；共享 Model 独立 ViewState |
| P2 | `close_by_index` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 标签关闭按钮 / ⌘W | 行为等价 | P2 已实现；标签管理 |
| P2 | `close_deleted_files` | 标签右键 | `{"group":-1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_folder_list` | 主菜单 | — | Mac: —<br/>Win: — | 侧栏根目录右键 → 移除文件夹 | 行为等价 | P2 已实现；多根目录管理 |
| P2 | `close_pane` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+down`<br/>Win: `ctrl+k ctrl+down` | 分栏顶条关闭按钮 / 恢复单栏视图 | 行为等价 | P2 已实现；布局切换与会话持久化 |
| P2 | `close_selected` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | ⌘/Ctrl+点击多选标签 → 批量关闭所选 | 行为等价 | P2 已实现；标签多选批处理 |
| P2 | `close_tag` | Mac默认键位、Win默认键位、主菜单 | ctx: `preceding_text、selector、setting.auto_close_tags` | Mac: `super+alt+.` / `/`<br/>Win: `alt+.` / `/` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_transient` | Mac默认键位、Win默认键位 | ctx: `group_has_transient_sheet` | Mac: `super+w`<br/>Win: `ctrl+w` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_unmodified` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_unmodified_to_right_by_index` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_unselected` | 标签右键 | `{"group":-1,"index":-1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_window` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+w`<br/>Win: `ctrl+shift+w` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `close_workspace` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `commit_completion` | Mac默认键位、Win默认键位 | ctx: `auto_complete_visible、setting.auto_complete_commit_on_tab` | Mac: `tab` / `keypad_enter`<br/>Win: `tab` / `keypad_enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `context_menu` | Mac默认键位、Win默认键位 | — | Mac: `alt+f2`<br/>Win: `context_menu` / `shift+f10` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `convert_color_scheme` | 命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `convert_ident_case` | 主菜单、命令面板 | `{"case":"title","first_case":"lower"}；{"case":"title"}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `convert_syntax` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `copy_as_html` | 主菜单 | `{"enclosing_tags":true,"font_size":false}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `copy_path_sidebar` | 侧栏右键 | `{"paths":[]}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `customize_color_scheme` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 设置 → 外观 → 自定义主题配色 | 部分支持 | P2 已实现；支持画布/正文/强调色自定义 |
| P2 | `customize_theme` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 设置 → 外观 → 自定义主题配色 | 行为等价 | P2 已实现；强调色与浅/深色画布文字实时生效 |
| P2 | `delete_folder` | 侧栏右键 | `{"dirs":[],"prompt":true}` | Mac: —<br/>Win: — | 侧栏右键 → 删除目录（二次确认） | 行为等价 | P2 已实现；工作区文件管理 |
| P2 | `delete_to_mark` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+w`<br/>Win: `ctrl+k ctrl+w` | 命令面板 / ⌘K ⌘W → 删除至标记 | 行为等价 | P2 已实现；Sublime 标记工作流 |
| P2 | `delete_word` | Mac默认键位、Win默认键位、主菜单 | `{"forward":true}；{"forward":false}` | Mac: `ctrl+backspace` / `ctrl+delete`<br/>Win: `ctrl+backspace` / `ctrl+delete` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `detect_indentation` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `edit_syntax_settings` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 设置 → 外观 → 已记住的语法级覆盖项 | 部分支持 | P2 已实现；按语言独立记住换行/行号/缩略图 |
| P2 | `encode_html_entities` | 命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `expand_selection_to_paragraph` | 主菜单、命令面板 | `{"markup_aware":true}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `expand_snippet` | Mac默认键位、Win默认键位 | ctx: `has_snippet` | Mac: `tab`<br/>Win: `tab` | 编辑器内输入前缀 + Tab/Enter | 行为等价 | P2 已实现；Monaco Snippet 占位符展开 |
| P2 | `expand_tabs` | 主菜单、命令面板 | `{"set_translate_tabs":true}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `find_all` | Mac默认键位、Win默认键位 | ctx: `panel、panel_has_focus` | Mac: `alt+keypad_enter` / `alt+enter`<br/>Win: `alt+keypad_enter` / `alt+enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `find_in_folder` | 侧栏右键 | `{"dirs":[]}` | Mac: —<br/>Win: — | 侧栏搜索面板 → 项目内查找与批量替换预览/回滚 | 行为等价 | P2 已实现；包含/排除过滤与一键回滚 |
| P2 | `find_under` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `alt+super+g`<br/>Win: `ctrl+f3` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `find_under_prev` | Mac默认键位、Win默认键位 | — | Mac: `shift+alt+super+g`<br/>Win: `ctrl+shift+f3` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `focus_by_index` | Mac默认键位、Win默认键位、主菜单 | `{"index":0}；{"index":1}`（ctx: `group_has_multiselect`） | Mac: `super+1` / `super+2`<br/>Win: `alt+1` / `alt+2` | 命令面板 → 切换焦点到第 1–4 分栏 | 行为等价 | P2 已实现；分栏焦点导航 |
| P2 | `focus_neighboring_group` | Mac默认键位、Win默认键位、主菜单 | `{"forward":false}` | Mac: `super+k super+left` / `super+k super+right`<br/>Win: `ctrl+k ctrl+left` / `ctrl+k ctrl+right` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `focus_side_bar` | Mac默认键位、Win默认键位 | — | Mac: `ctrl+0`<br/>Win: `ctrl+0` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `focus_to_left` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+shift+[`<br/>Win: `ctrl+j ctrl+pageup` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `focus_to_right` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+shift+]`<br/>Win: `ctrl+j ctrl+pagedown` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `fold_by_level` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"level":1}；{"level":2}` | Mac: `super+k super+1` / `super+k super+2`<br/>Win: `ctrl+k ctrl+1` / `ctrl+k ctrl+2` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `fold_tag_attributes` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+t`<br/>Win: `ctrl+k ctrl+t` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `force_reopen_as` | 主菜单、命令面板、编辑区右键 | `{"type":"image"}；{"type":"text"}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `goto_definition` | Mac默认键位、Win默认键位、主菜单、编辑区右键 | — | Mac: `f12` / `super+f12`<br/>Win: `f12` / `ctrl+f12` | 查找与跳转 → 跳转到定义与侧览 / F12 | 行为等价 | P2 已实现；单定义直跳、多定义侧览 |
| P2 | `goto_reference` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `shift+f12` / `super+shift+f12`<br/>Win: `shift+f12` / `ctrl+shift+f12` | 查找与跳转 → 查找项目全部引用 / ⇧F12 | 行为等价 | P2 已实现；跨文件词法引用 |
| P2 | `goto_symbol_in_project` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+r`<br/>Win: `ctrl+shift+r` | 查找与跳转 → 跳转到项目符号 / ⌘⇧R / Ctrl+Shift+R | 行为等价 | P2 已实现；多语言后台符号索引 |
| P2 | `hide_auto_complete` | Mac默认键位、Win默认键位 | ctx: `auto_complete_visible` | Mac: `escape`<br/>Win: `escape` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `hide_overlay` | Mac默认键位、Win默认键位 | ctx: `overlay_visible、panel_has_focus` | Mac: `escape`<br/>Win: `escape` | Esc 关闭命令面板/快速跳转/符号面板 | 行为等价 | P2 已实现；关闭后焦点返回原文档 |
| P2 | `hide_panel` | Mac默认键位、Win默认键位 | ctx: `panel、panel_has_focus、panel_visible` | Mac: `escape` / `keypad_enter`<br/>Win: `escape` / `keypad_enter` | Esc 关闭增量查找与定义侧览浮窗 | 行为等价 | P2 已实现；焦点回归编辑区 |
| P2 | `hide_popup` | Mac默认键位、Win默认键位 | ctx: `popup_visible` | Mac: `escape`<br/>Win: `escape` | Esc 关闭底部目录/编码 Popover | 行为等价 | P2 已实现；焦点回归编辑区 |
| P2 | `html_print` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 文件 → 打印当前文档 | 行为等价 | P2 已实现；专用 @media print 极简输出 |
| P2 | `insert` | Mac默认键位、Win默认键位 | ctx: `following_text、is_javadoc、preceding_text` | Mac: `tab` / `shift+tab`<br/>Win: `enter` / `shift+enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `insert_snippet` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"name":"Packages/XML/Snippets/xml-long-tag.sublime-snippet"}`（ctx: `eol_selector、following_text、preceding_text`） | Mac: `"` / `'`<br/>Win: `"` / `'` | 编辑器补全 / 设置 → 代码片段管理 | 行为等价 | P2 已实现；内置多语言片段 + 自定义片段 |
| P2 | `jump_back` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+minus` / `ctrl+keypad_minus`<br/>Win: `alt+keypad_minus` / `alt+-` | 查找与跳转 → 后退导航 / ⌃- / Ctrl+- | 行为等价 | P2 已实现；跨文件跳转栈 |
| P2 | `jump_forward` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+shift+minus` / `ctrl+shift+keypad_minus`<br/>Win: `alt+shift+keypad_minus` / `alt+shift+-` | 查找与跳转 → 前进导航 / ⌃⇧- / Ctrl+Shift+- | 行为等价 | P2 已实现；跨文件前进栈 |
| P2 | `left_delete` | Win默认键位 | — | Mac: —<br/>Win: `backspace` / `shift+backspace` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `move` | Mac默认键位、Win默认键位 | ctx: `auto_complete_primed、eol_selector、following_text` | Mac: `ctrl+alt+left` / `ctrl+alt+right`<br/>Win: `left` / `right` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `move_to_group` | Mac默认键位、Win默认键位、主菜单 | `{"group":0}；{"group":1}` | Mac: `ctrl+shift+1` / `ctrl+shift+2`<br/>Win: `ctrl+shift+1` / `ctrl+shift+2` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `move_to_neighboring_group` | Mac默认键位、Win默认键位、主菜单 | `{"forward":false}` | Mac: `super+k super+shift+left` / `super+k super+shift+right`<br/>Win: `ctrl+k ctrl+shift+left` / `ctrl+k ctrl+shift+right` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `new_os_tab` | Mac默认键位 | — | Mac: `super+alt+shift+n`<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `new_pane` | Mac默认键位、Win默认键位、主菜单 | `{"move":false}` | Mac: `super+k super+up` / `super+k super+shift+up`<br/>Win: `ctrl+k ctrl+up` / `ctrl+k ctrl+shift+up` | 顶栏布局菜单 → 左右/上下/2×2 网格分栏 | 行为等价 | P2 已实现；多格分栏布局 |
| P2 | `new_snippet` | 主菜单 | — | Mac: —<br/>Win: — | 设置 → 通用 → 自定义代码片段 | 行为等价 | P2 已实现；持久化用户自定义片段 |
| P2 | `new_syntax` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `new_window` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+n`<br/>Win: `ctrl+shift+n` | 文件 → 新建窗口 / ⌘⇧N / Ctrl+Shift+N | 行为等价 | P2 已实现；独立多窗口 |
| P2 | `new_window_for_project` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_bookmark` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `f2` / `ctrl+r`<br/>Win: `f2` | 查找与跳转 → 下一个书签 / F2 | 行为等价 | P2 已实现；循环跳转书签 |
| P2 | `next_field` | Mac默认键位、Win默认键位 | ctx: `has_next_field` | Mac: `tab`<br/>Win: `tab` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_misspelling` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+f6`<br/>Win: `ctrl+f6` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_modification` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `ctrl+.`<br/>Win: `ctrl+.` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_os_tab` | Mac默认键位 | — | Mac: `ctrl+alt+tab`<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_result` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `f4`<br/>Win: `f4` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `next_view_in_stack` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+tab`<br/>Win: `ctrl+tab` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `noop` | Mac默认键位 | — | Mac: `ctrl+super+d` / `ctrl+super+shift+d`<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `open_containing_folder` | 侧栏右键 | `{"files":[]}` | Mac: —<br/>Win: — | 标签右键/底栏 → 在 Finder/资源管理器中显示 | 行为等价 | P2 已实现；跨平台定位 |
| P2 | `open_context_url` | 编辑区右键 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `open_file` | 主菜单、命令面板 | `{"file":"${project}"}` | Mac: —<br/>Win: — | 文件 → 打开 / 拖放 / 外部激活 | 行为等价 | P2 已实现；去重聚焦保脏内容 |
| P2 | `open_folder` | 侧栏右键 | `{"dirs":[]}` | Mac: —<br/>Win: — | 文件 → 打开文件夹 / ⌘⇧O | 行为等价 | P2 已实现；多根目录侧栏 |
| P2 | `open_in_browser` | 命令面板、编辑区右键 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `open_recent_folder` | 主菜单 | `{"index":0}；{"index":1}` | Mac: —<br/>Win: — | 侧栏 → 最近文件夹 | 行为等价 | P2 已实现；最近工作区快切 |
| P2 | `open_recent_project_or_workspace` | 主菜单 | `{"index":0}；{"index":1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `open_terminal` | 侧栏右键、命令面板、编辑区右键 | `{"dir":"$file_path"}；{"dirs":[]}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `open_url` | 主菜单、命令面板 | `{"url":"https://www.sublimetext.com/docs/"}；{"url":"https://github.com/sublimehq/sublime_text/issues/new/choose"}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `paste_and_indent` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+v`<br/>Win: `ctrl+shift+v` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `paste_from_history` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+v` / `super+option+v`<br/>Win: `ctrl+k ctrl+v` | 编辑 / ⌘K ⌘V → 从历史剪贴板粘贴 | 行为等价 | P2 已实现；30 条环形剪贴板历史 |
| P2 | `permute_selection` | 主菜单、命令面板 | `{"operation":"reverse"}；{"operation":"unique"}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_bookmark` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `shift+f2`<br/>Win: `shift+f2` | 查找与跳转 → 上一个书签 / ⇧F2 | 行为等价 | P2 已实现；逆序跳转书签 |
| P2 | `prev_field` | Mac默认键位、Win默认键位 | ctx: `has_prev_field` | Mac: `shift+tab`<br/>Win: `shift+tab` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_misspelling` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+shift+f6`<br/>Win: `ctrl+shift+f6` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_modification` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `ctrl+,`<br/>Win: `ctrl+,` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_os_tab` | Mac默认键位 | — | Mac: `ctrl+alt+shift+tab`<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_result` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `shift+f4`<br/>Win: `shift+f4` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prev_view_in_stack` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+shift+tab`<br/>Win: `ctrl+shift+tab` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `primary_j_changed` | Mac默认键位、Win默认键位 | — | Mac: `super+j super+j`<br/>Win: `ctrl+j ctrl+j` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prompt_add_folder` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 侧栏底部/菜单 → 向工作区添加文件夹 | 行为等价 | P2 已实现；多根目录项目树 |
| P2 | `prompt_open_project_or_workspace` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prompt_select_workspace` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+ctrl+p`<br/>Win: `alt+shift+p` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `prompt_switch_project_or_workspace` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `refresh_folder_list` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `reindent` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"single_line":true}；{"single_line":false}`（ctx: `following_text、preceding_text、selection_empty`） | Mac: `super+k super+]` / `tab`<br/>Win: `tab` / `ctrl+k ctrl+]` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `rename_file` | 命令面板 | — | Mac: —<br/>Win: — | 侧栏右键/标签双击 → 重命名 | 行为等价 | P2 已实现；同步更新已打开标签 |
| P2 | `reveal_in_side_bar` | 编辑区右键 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `reveal_link_source` | 侧栏右键 | `{"dirs":[]}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `revert_hunk` | Mac默认键位、Win默认键位、主菜单、命令面板、编辑区右键 | — | Mac: `super+k super+z`<br/>Win: `ctrl+k ctrl+z` | 行级差异面板 → 还原此块 | 行为等价 | P2 已实现；单块精确还原不损其他改动 |
| P2 | `revert_modification` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `super+k super+shift+z`<br/>Win: `ctrl+k ctrl+shift+z` | 行级差异面板 → 还原此块 | 行为等价 | P2 已实现；单块还原 |
| P2 | `right_delete` | Win默认键位 | — | Mac: —<br/>Win: `delete` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `rot13` | 命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `run_macro` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+shift+q`<br/>Win: `ctrl+shift+q` | 编辑 / ⌃⇧Q → 回放录制的宏 | 行为等价 | P2 已实现；按序回放录制步骤 |
| P2 | `save_macro` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `save_project_and_workspace_as` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `save_workspace_as` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `scroll_lines` | Mac默认键位、Win默认键位、主菜单 | `{"amount":1.0}；{"amount":-1.0}` | Mac: `ctrl+alt+up` / `ctrl+alt+down`<br/>Win: `ctrl+up` / `ctrl+down` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `select` | Mac默认键位、Win默认键位 | ctx: `overlay_has_focus、overlay_name、panel_has_focus` | Mac: `enter` / `keypad_enter`<br/>Win: `ctrl+enter` / `ctrl+keypad_enter` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `select_all_bookmarks` | Mac默认键位、Win默认键位、主菜单、命令面板 | — | Mac: `alt+f2`<br/>Win: `alt+f2` | 命令面板 → 选中全部书签所在行 | 行为等价 | P2 已实现；多光标选中书签行 |
| P2 | `select_bookmark` | 主菜单 | `{"index":0}；{"index":1}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `select_color_scheme` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `select_last_tab` | Mac默认键位、Win默认键位 | — | Mac: `super+9`<br/>Win: `alt+9` | 标签栏导航 | 部分支持 | P2 已实现；多标签切换 |
| P2 | `select_theme` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 设置 → 外观 → 全局/纯文本/代码独立浅深色 | 行为等价 | P2 已实现；双场景独立覆盖 |
| P2 | `select_to_left` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+shift+left`<br/>Win: `ctrl+j ctrl+shift+left` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `select_to_mark` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+a`<br/>Win: `ctrl+k ctrl+a` | 命令面板 / ⌘K ⌘A → 选中至标记 | 行为等价 | P2 已实现；Sublime 标记工作流 |
| P2 | `select_to_right` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+shift+right`<br/>Win: `ctrl+j ctrl+shift+right` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `set_mark` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+m`<br/>Win: `ctrl+k ctrl+space` | 命令面板 / ⌘K ⌘Space → 设置标记 | 行为等价 | P2 已实现；Sublime 标记工作流 |
| P2 | `set_max_columns` | 主菜单 | `{"columns":1}；{"columns":2}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `set_setting` | 主菜单 | `{"setting":"tab_size","value":1}；{"setting":"tab_size","value":2}` | Mac: —<br/>Win: — | 手记设置窗 / 命令面板即时持久化 | 行为等价 | P2 已实现；多窗口实时事件同步 |
| P2 | `show_about_window` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `show_at_center` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+c` / `ctrl+l`<br/>Win: `ctrl+k ctrl+c` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `show_attribution` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `show_progress_window` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `show_scope_name` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+alt+p` / `ctrl+shift+p`<br/>Win: `ctrl+alt+shift+p` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `slurp_find_string` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+e`<br/>Win: `ctrl+e` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `slurp_replace_string` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+e`<br/>Win: `ctrl+shift+e` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `soft_redo` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+shift+u`<br/>Win: `ctrl+shift+u` | 编辑 → 软重做 / ⌘⇧U / Ctrl+Shift+U | 行为等价 | P2 已实现；光标与选区重做 |
| P2 | `soft_undo` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+u`<br/>Win: `ctrl+u` | 编辑 → 软撤销 / ⌘U / Ctrl+U | 行为等价 | P2 已实现；追踪光标与选区变更 |
| P2 | `sort_selection` | 主菜单、命令面板 | `{"case_sensitive":false}；{"case_sensitive":true}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `swap_with_mark` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+x`<br/>Win: `ctrl+k ctrl+x` | 命令面板 / ⌘K ⌘X → 交换光标与标记 | 行为等价 | P2 已实现；Sublime 标记工作流 |
| P2 | `switch_file` | Mac默认键位、Win默认键位、主菜单 | `{"extensions":["cpp","cxx","cc","c","hpp","hxx","hh","h","ipp","inl","m","mm"]}` | Mac: `super+alt+up` / `super+alt+shift+up`<br/>Win: `alt+o` / `alt+shift+o` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_bookmark` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"toggle_line":true}` | Mac: `super+f2` / `ctrl+shift+r`<br/>Win: `ctrl+f2` | 查找与跳转 → 切换行书签 / ⌘F2 / Ctrl+F2 | 行为等价 | P2 已实现；槽标圆点与会话持久化 |
| P2 | `toggle_case_sensitive` | Mac默认键位、Win默认键位 | ctx: `panel_has_focus、panel_type` | Mac: `super+alt+c`<br/>Win: `alt+c` | 项目搜索面板 → Aa 大小写切换 | 行为等价 | P2 已实现；搜索与批量替换 |
| P2 | `toggle_inline_diff` | Mac默认键位、Win默认键位、主菜单、命令面板、编辑区右键 | — | Mac: `super+k super+forward_slash` / `super+k super+;`<br/>Win: `ctrl+k ctrl+/` / `ctrl+k ctrl+;` | 视图 → 查看当前行差异块 / 点击槽标 | 行为等价 | P2 已实现；相对磁盘/Git 暂存区/HEAD |
| P2 | `toggle_menu` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_overwrite` | Mac默认键位、Win默认键位 | — | Mac: `super+alt+o`<br/>Win: `insert` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_preserve_case` | Mac默认键位、Win默认键位 | ctx: `panel_has_focus、panel_type` | Mac: `super+alt+a`<br/>Win: `alt+a` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_record_macro` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+q`<br/>Win: `ctrl+q` | 编辑 / ⌃Q → 开始或停止录制宏 | 行为等价 | P2 已实现；录制文本输入与命令序列 |
| P2 | `toggle_regex` | Mac默认键位、Win默认键位 | ctx: `panel_has_focus、panel_type` | Mac: `super+alt+r`<br/>Win: `alt+r` | 项目搜索面板 → .* 正则切换 | 行为等价 | P2 已实现；搜索与批量替换 |
| P2 | `toggle_show_open_files` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_status_bar` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_tabs` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `toggle_whole_word` | Mac默认键位、Win默认键位 | ctx: `panel_has_focus、panel_type` | Mac: `super+alt+w`<br/>Win: `alt+w` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `transpose` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+t`<br/>Win: `ctrl+t` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `trim_trailing_white_space` | 命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `unexpand_tabs` | 主菜单、命令面板 | `{"set_translate_tabs":true}` | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `unselect_current` | 主菜单 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `unselect_others` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+up`<br/>Win: `ctrl+j ctrl+up` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `unselect_to_left` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+left`<br/>Win: `ctrl+j ctrl+left` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `unselect_to_right` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+j super+right`<br/>Win: `ctrl+j ctrl+right` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `view_resource` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `wrap_block` | Mac默认键位、Win默认键位 | ctx: `following_text、indented_block、selection_empty` | Mac: `{`<br/>Win: `{` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `wrap_lines` | Mac默认键位、Win默认键位、主菜单、命令面板 | `{"width":70}；{"width":72}` | Mac: `super+alt+q`<br/>Win: `alt+q` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P2 | `yank` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `super+k super+y` / `ctrl+y`<br/>Win: `ctrl+k ctrl+y` | 规划中 | 待实现 | P2 细分命令，待按优先级继续补齐 |
| P3 | `$build_systems` | 主菜单 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `build` | Mac默认键位、Win默认键位、主菜单 | `{"select":true}` | Mac: `f7` / `super+b`<br/>Win: `f7` / `ctrl+b` | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `cancel_build` | Mac默认键位、Win默认键位、主菜单 | — | Mac: `ctrl+c`<br/>Win: `ctrl+break` | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `enable_package_control` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `new_build_system` | 主菜单 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `new_plugin` | 主菜单 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `profile_plugins` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `set_build_system` | 主菜单 | `{"file":""}；{"index":0}` | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| P3 | `toggle_save_all_on_build` | 主菜单 | — | Mac: —<br/>Win: — | 规划预留 | 待实现 | P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证 |
| 不适用 | `install_package_control` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品第三方 Package Control 联网安装器，纯离线版不内置 |
| 不适用 | `purchase_license` | 主菜单 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品商业授权购买入口，FrostNote 为完全离线独立软件 |
| 不适用 | `remove_license` | 主菜单 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品授权移除入口，不适用 |
| 不适用 | `show_changelog` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品官网变更日志外链，不适用 |
| 不适用 | `show_license_window` | 主菜单 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品商业授权弹窗，不适用 |
| 不适用 | `sublime_merge_blame_file` | 侧栏右键、命令面板、编辑区右键 | `{"files":[]}` | Mac: —<br/>Win: — | — | 明确不适用 | 依赖原厂商 Sublime Merge，不适用 |
| 不适用 | `sublime_merge_file_history` | 侧栏右键、命令面板、编辑区右键 | `{"files":[]}` | Mac: —<br/>Win: — | — | 明确不适用 | 依赖原厂商 Sublime Merge，不适用 |
| 不适用 | `sublime_merge_folder_history` | 侧栏右键、命令面板 | `{"paths":[]}` | Mac: —<br/>Win: — | — | 明确不适用 | 依赖原厂商 Sublime Merge，不适用 |
| 不适用 | `sublime_merge_line_history` | 编辑区右键 | — | Mac: —<br/>Win: — | — | 明确不适用 | 依赖原厂商 Sublime Merge，不适用 |
| 不适用 | `sublime_merge_open_repo` | 侧栏右键、命令面板、编辑区右键 | `{"paths":[]}` | Mac: —<br/>Win: — | — | 明确不适用 | 依赖原厂商 Sublime Merge，不适用 |
| 不适用 | `update_check` | 主菜单、命令面板 | — | Mac: —<br/>Win: — | — | 明确不适用 | FrostNote 坚持严格纯离线零联网策略，不设在线检查更新 |
| 不适用 | `upgrade_license` | 主菜单 | — | Mac: —<br/>Win: — | — | 明确不适用 | 原产品商业授权升级入口，不适用 |
