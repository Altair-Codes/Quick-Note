#!/usr/bin/env python3
"""
开发期只读工具：解析本机 Sublime Text 4 Build 4215 的静态菜单/键位/命令面板条目，
生成 FrostNote（手记）的可追踪功能对照基线 docs/parity.md。

重要声明：
- 本脚本仅用于开发规划与验收核对，不会被打包进 FrostNote 应用产物；
- FrostNote 运行时严格零依赖、零调用、零修改 Sublime Text。
"""

from __future__ import annotations

import json
import os
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

SUBLIME_PACKAGE = Path(
    "/Applications/Sublime Text.app/Contents/MacOS/Packages/Default.sublime-package"
)
OUTPUT_DOC = Path(__file__).resolve().parent.parent / "docs" / "parity.md"

ENTRY_FILES = [
    ("主菜单", "Main.sublime-menu"),
    ("Mac默认键位", "Default (OSX).sublime-keymap"),
    ("Win默认键位", "Default (Windows).sublime-keymap"),
    ("命令面板", "Default.sublime-commands"),
    ("编辑区右键", "Context.sublime-menu"),
    ("标签右键", "Tab Context.sublime-menu"),
    ("侧栏右键", "Side Bar.sublime-menu"),
]

# 不适用项（原产品商业授权/账号/官网专属入口）
NOT_APPLICABLE_COMMANDS = {
    "purchase_license": "原产品商业授权购买入口，FrostNote 为完全离线独立软件",
    "enter_license": "原产品序列号输入入口，不适用",
    "remove_license": "原产品授权移除入口，不适用",
    "check_for_updates": "FrostNote 坚持严格纯离线零联网策略，不设在线检查更新",
    "changelog": "原产品官网变更日志外链，不适用",
    "documentation": "原产品官网文档外链，不适用",
    "twitter": "原产品社交媒体外链，不适用",
    "about_sublime_merge": "原厂商关联产品推广入口，不适用",
    "sublime_merge_open_repo": "依赖原厂商 Sublime Merge，不适用",
    "sublime_merge_file_history": "依赖原厂商 Sublime Merge，不适用",
    "sublime_merge_blame": "依赖原厂商 Sublime Merge，不适用",
    "sublime_merge_line_history": "依赖原厂商 Sublime Merge，不适用",
    "sublime_merge_blame_file": "依赖原厂商 Sublime Merge，不适用",
    "sublime_merge_folder_history": "依赖原厂商 Sublime Merge，不适用",
    "update_check": "FrostNote 坚持严格纯离线零联网策略，不设在线检查更新",
    "upgrade_license": "原产品商业授权升级入口，不适用",
    "show_license_window": "原产品商业授权弹窗，不适用",
    "show_changelog": "原产品官网变更日志外链，不适用",
    "install_package_control": "原产品第三方 Package Control 联网安装器，纯离线版不内置",
}

# P2 进阶已落地命令映射（严格按真实实现标注，未实现项保持「待实现」）
P2_IMPLEMENTED_COMMANDS = {
    # 工作区与布局
    "new_window": ("文件 → 新建窗口 / ⌘⇧N / Ctrl+Shift+N", "行为等价", "独立多窗口"),
    "open_folder": ("文件 → 打开文件夹 / ⌘⇧O", "行为等价", "多根目录侧栏"),
    "prompt_add_folder": ("侧栏底部/菜单 → 向工作区添加文件夹", "行为等价", "多根目录项目树"),
    "open_recent_folder": ("侧栏 → 最近文件夹", "行为等价", "最近工作区快切"),
    "close_folder_list": ("侧栏根目录右键 → 移除文件夹", "行为等价", "多根目录管理"),
    "delete_folder": ("侧栏右键 → 删除目录（二次确认）", "行为等价", "工作区文件管理"),
    "rename_file": ("侧栏右键/标签双击 → 重命名", "行为等价", "同步更新已打开标签"),
    "open_containing_folder": ("标签右键/底栏 → 在 Finder/资源管理器中显示", "行为等价", "跨平台定位"),
    "open_file": ("文件 → 打开 / 拖放 / 外部激活", "行为等价", "去重聚焦保脏内容"),
    "clone_file": ("标签右键 → 在分栏中打开同一文件（同文件多视图）", "行为等价", "共享 Model 独立 ViewState"),
    "new_pane": ("顶栏布局菜单 → 左右/上下/2×2 网格分栏", "行为等价", "多格分栏布局"),
    "close_pane": ("分栏顶条关闭按钮 / 恢复单栏视图", "行为等价", "布局切换与会话持久化"),
    "focus_by_index": ("命令面板 → 切换焦点到第 1–4 分栏", "行为等价", "分栏焦点导航"),
    "close_selected": ("⌘/Ctrl+点击多选标签 → 批量关闭所选", "行为等价", "标签多选批处理"),
    "close_by_index": ("标签关闭按钮 / ⌘W", "行为等价", "标签管理"),
    "select_last_tab": ("标签栏导航", "部分支持", "多标签切换"),
    # 查找、批量替换、符号与跳转
    "goto_symbol_in_project": ("查找与跳转 → 跳转到项目符号 / ⌘⇧R / Ctrl+Shift+R", "行为等价", "多语言后台符号索引"),
    "goto_definition": ("查找与跳转 → 跳转到定义与侧览 / F12", "行为等价", "单定义直跳、多定义侧览"),
    "goto_reference": ("查找与跳转 → 查找项目全部引用 / ⇧F12", "行为等价", "跨文件词法引用"),
    "toggle_bookmark": ("查找与跳转 → 切换行书签 / ⌘F2 / Ctrl+F2", "行为等价", "槽标圆点与会话持久化"),
    "next_bookmark": ("查找与跳转 → 下一个书签 / F2", "行为等价", "循环跳转书签"),
    "prev_bookmark": ("查找与跳转 → 上一个书签 / ⇧F2", "行为等价", "逆序跳转书签"),
    "clear_bookmarks": ("命令面板 → 清除当前文档全部书签", "行为等价", "书签管理"),
    "select_all_bookmarks": ("命令面板 → 选中全部书签所在行", "行为等价", "多光标选中书签行"),
    "jump_back": ("查找与跳转 → 后退导航 / ⌃- / Ctrl+-", "行为等价", "跨文件跳转栈"),
    "jump_forward": ("查找与跳转 → 前进导航 / ⌃⇧- / Ctrl+Shift+-", "行为等价", "跨文件前进栈"),
    "toggle_case_sensitive": ("项目搜索面板 → Aa 大小写切换", "行为等价", "搜索与批量替换"),
    "toggle_regex": ("项目搜索面板 → .* 正则切换", "行为等价", "搜索与批量替换"),
    "find_in_folder": ("侧栏搜索面板 → 项目内查找与批量替换预览/回滚", "行为等价", "包含/排除过滤与一键回滚"),
    # 差异与 Git
    "toggle_inline_diff": ("视图 → 查看当前行差异块 / 点击槽标", "行为等价", "相对磁盘/Git 暂存区/HEAD"),
    "revert_hunk": ("行级差异面板 → 还原此块", "行为等价", "单块精确还原不损其他改动"),
    "revert_modification": ("行级差异面板 → 还原此块", "行为等价", "单块还原"),
    # 专业编辑、片段与个性化定制
    "soft_undo": ("编辑 → 软撤销 / ⌘U / Ctrl+U", "行为等价", "追踪光标与选区变更"),
    "soft_redo": ("编辑 → 软重做 / ⌘⇧U / Ctrl+Shift+U", "行为等价", "光标与选区重做"),
    "set_mark": ("命令面板 / ⌘K ⌘Space → 设置标记", "行为等价", "Sublime 标记工作流"),
    "select_to_mark": ("命令面板 / ⌘K ⌘A → 选中至标记", "行为等价", "Sublime 标记工作流"),
    "swap_with_mark": ("命令面板 / ⌘K ⌘X → 交换光标与标记", "行为等价", "Sublime 标记工作流"),
    "delete_to_mark": ("命令面板 / ⌘K ⌘W → 删除至标记", "行为等价", "Sublime 标记工作流"),
    "paste_from_history": ("编辑 / ⌘K ⌘V → 从历史剪贴板粘贴", "行为等价", "30 条环形剪贴板历史"),
    "toggle_record_macro": ("编辑 / ⌃Q → 开始或停止录制宏", "行为等价", "录制文本输入与命令序列"),
    "run_macro": ("编辑 / ⌃⇧Q → 回放录制的宏", "行为等价", "按序回放录制步骤"),
    "html_print": ("文件 → 打印当前文档", "行为等价", "专用 @media print 极简输出"),
    "insert_snippet": ("编辑器补全 / 设置 → 代码片段管理", "行为等价", "内置多语言片段 + 自定义片段"),
    "expand_snippet": ("编辑器内输入前缀 + Tab/Enter", "行为等价", "Monaco Snippet 占位符展开"),
    "new_snippet": ("设置 → 通用 → 自定义代码片段", "行为等价", "持久化用户自定义片段"),
    "customize_theme": ("设置 → 外观 → 自定义主题配色", "行为等价", "强调色与浅/深色画布文字实时生效"),
    "customize_color_scheme": ("设置 → 外观 → 自定义主题配色", "部分支持", "支持画布/正文/强调色自定义"),
    "select_theme": ("设置 → 外观 → 全局/纯文本/代码独立浅深色", "行为等价", "双场景独立覆盖"),
    "edit_syntax_settings": ("设置 → 外观 → 已记住的语法级覆盖项", "部分支持", "按语言独立记住换行/行号/缩略图"),
    "set_setting": ("手记设置窗 / 命令面板即时持久化", "行为等价", "多窗口实时事件同步"),
    "hide_overlay": ("Esc 关闭命令面板/快速跳转/符号面板", "行为等价", "关闭后焦点返回原文档"),
    "hide_panel": ("Esc 关闭增量查找与定义侧览浮窗", "行为等价", "焦点回归编辑区"),
    "hide_popup": ("Esc 关闭底部目录/编码 Popover", "行为等价", "焦点回归编辑区"),
    "cancel": ("Esc 退出浮层/多光标/录制", "行为等价", "统一取消语义"),
}

# 首轮 P1 + 视觉稿项目核心范围命令集合（实现后逐项核验更新状态）
P1_CORE_COMMANDS = {
    # 文件与会话
    "new_file": ("文件 → 新建 / ⌘N / Ctrl+N", "行为等价", "A01, A02"),
    "prompt_open_file": ("文件 → 打开 / ⌘O / Ctrl+O", "行为等价", "A01, A04"),
    "prompt_open": ("文件 → 打开 / ⌘O / Ctrl+O", "行为等价", "A01, A04"),
    "prompt_open_folder": ("文件 → 打开文件夹", "行为等价", "项目侧栏验收"),
    "open_recent_file": ("文件 → 最近打开", "行为等价", "会话恢复验收"),
    "clear_recent_files": ("文件 → 清除最近打开", "行为等价", "最近列表清空"),
    "reopen_last_file": ("文件 → 恢复关闭的标签 / ⌘⇧T", "行为等价", "标签恢复验收"),
    "save": ("文件 → 保存 / ⌘S / Ctrl+S", "行为等价", "A02, A03, A04, A05, A09"),
    "prompt_save_as": ("文件 → 另存为 / ⌘⇧S / Ctrl+Shift+S", "行为等价", "A04"),
    "save_all": ("文件 → 全部保存 / ⌘⌥S", "行为等价", "多标签并发保存"),
    "revert": ("文件 → 恢复为磁盘版本", "行为等价", "A06"),
    "close": ("文件 → 关闭标签 / ⌘W / Ctrl+W", "行为等价", "A07 关标签四选一"),
    "close_file": ("文件 → 关闭标签 / ⌘W / Ctrl+W", "行为等价", "A07"),
    "close_all": ("文件 → 关闭全部标签", "行为等价", "多脏文档关闭确认"),
    "close_others_by_index": ("标签右键 → 关闭其他标签", "行为等价", "标签右键验收"),
    "close_to_right_by_index": ("标签右键 → 关闭右侧标签", "行为等价", "标签右键验收"),
    "open_dir": ("底栏/标签右键 → 在 Finder/资源管理器中显示", "行为等价", "A02, A04"),
    "copy_path": ("标签右键 → 复制文件路径", "行为等价", "标签右键验收"),
    "rename_path": ("标签双击/侧栏右键 → 重命名", "行为等价", "安全重命名"),
    "delete_file": ("侧栏右键 → 删除文件（确认）", "部分支持", "侧栏文件操作"),
    "new_file_at": ("侧栏右键 → 在此新建文件", "行为等价", "支持 .env/Makefile"),
    "new_folder": ("侧栏右键 → 新建文件夹", "行为等价", "项目树操作"),
    "exit": ("应用退出 / ⌘Q / Alt+F4", "行为等价", "A07 退出前强制刷盘"),
    # 文本、编码与行操作
    "undo": ("编辑 → 撤销 / ⌘Z / Ctrl+Z", "行为等价", "A08"),
    "redo": ("编辑 → 重做 / ⌘⇧Z / Ctrl+Y", "行为等价", "A08"),
    "redo_or_repeat": ("编辑 → 重做 / ⌘⇧Z / Ctrl+Y", "行为等价", "A08"),
    "cut": ("编辑 → 剪切 / ⌘X / Ctrl+X", "行为等价", "A08"),
    "copy": ("编辑 → 复制 / ⌘C / Ctrl+C", "行为等价", "A08"),
    "paste": ("编辑 → 粘贴 / ⌘V / Ctrl+V", "行为等价", "A08"),
    "select_all": ("选择 → 全选 / ⌘A / Ctrl+A", "行为等价", "A08"),
    "duplicate_line": ("编辑 → 复制行 / ⌘⇧D", "行为等价", "行操作单测"),
    "swap_line_up": ("编辑 → 上移行 / ⌘⌃↑ / Ctrl+Shift+↑", "行为等价", "行操作单测"),
    "swap_line_down": ("编辑 → 下移行 / ⌘⌃↓ / Ctrl+Shift+↓", "行为等价", "行操作单测"),
    "join_lines": ("编辑 → 合并行 / ⌘J / Ctrl+J", "行为等价", "行操作单测"),
    "run_macro_file": ("编辑 → 删除行/行编辑快捷动作", "部分支持", "常用行操作等价映射"),
    "indent": ("编辑 → 增加缩进 / ⌘] / Ctrl+]", "行为等价", "缩进单测"),
    "unindent": ("编辑 → 减少缩进 / ⌘[ / Ctrl+[", "行为等价", "缩进单测"),
    "toggle_comment": ("编辑 → 切换行/块注释 / ⌘/ / Ctrl+/", "行为等价", "注释单测"),
    "sort_lines": ("编辑 → 行排序 / F5 / F9", "行为等价", "文本变换单测"),
    "permute_lines": ("编辑 → 行去重 / 倒序", "行为等价", "文本变换单测"),
    "upper_case": ("编辑 → 转为大写", "行为等价", "大小写转换单测"),
    "lower_case": ("编辑 → 转为小写", "行为等价", "大小写转换单测"),
    "title_case": ("编辑 → 词首大写", "行为等价", "大小写转换单测"),
    "swap_case": ("编辑 → 翻转大小写", "行为等价", "大小写转换单测"),
    "set_line_ending": ("底栏编码菜单 → 切换 LF / CRLF", "行为等价", "A09"),
    "reopen": ("底栏编码菜单 → 按指定编码重新打开", "行为等价", "A09"),
    "set_encoding": ("底栏编码菜单 → 转换编码保存 (UTF-8/BOM/UTF-16/GB18030)", "行为等价", "A09"),
    "toggle_setting": ("视图/命令面板 → 自动换行/行号/缩略图切换", "行为等价", "A10"),
    # 高效编辑与多光标
    "find_under_expand": ("选择 → 选中下一个相同内容 / ⌘D / Ctrl+D", "行为等价", "A08"),
    "find_under_expand_skip": ("选择 → 跳过并选中下一个 / ⌘K ⌘D", "行为等价", "A08"),
    "find_all_under": ("选择 → 选中所有相同内容", "行为等价", "A08"),
    "split_selection_into_lines": ("选择 → 按行拆分选区 / ⌘⇧L / Ctrl+Shift+L", "行为等价", "A08"),
    "select_lines": ("选择 → 向上/下添加光标 / ⌃⇧↑↓", "行为等价", "A08"),
    "single_selection": ("Esc → 退出多光标", "行为等价", "A08"),
    "expand_selection": ("选择 → 扩展选区（行/词/括号）", "部分支持", "括号与词选区"),
    "move_to": ("导航 → 括号匹配/行首行尾跳转", "行为等价", "A08"),
    "fold": ("视图 → 折叠代码块", "行为等价", "代码编辑验收"),
    "unfold": ("视图 → 展开代码块", "行为等价", "代码编辑验收"),
    "fold_all": ("视图 → 全部折叠", "行为等价", "代码编辑验收"),
    "unfold_all": ("视图 → 全部展开", "行为等价", "代码编辑验收"),
    "auto_complete": ("编辑 → 触发代码补全 / ⌃Space", "部分支持", "Monaco 内置语言补全"),
    # 查找替换与项目检索（视觉稿前置核心）
    "show_panel": ("查找/替换/项目内检索 (⌘F / ⌘⌥F / ⌘⇧F)", "部分支持", "单文件正则替换与项目只读检索"),
    "find_next": ("查找 → 查找下一个 / ⌘G / F3", "行为等价", "查找验收"),
    "find_prev": ("查找 → 查找上一个 / ⌘⇧G / Shift+F3", "行为等价", "查找验收"),
    "replace_next": ("查找 → 替换当前匹配", "行为等价", "替换验收"),
    "replace_all": ("查找 → 全部替换（支持选区范围）", "行为等价", "替换验收"),
    # 导航、界面与设置
    "show_overlay": ("快速跳转 / ⌘P 找文件 / ⌃G 跳行 / ⌘⇧P 命令面板", "部分支持", "⌘P 找文件与 ⌃G 跳行"),
    "prompt_goto_line": ("底栏行列点击 / ⌃G / Ctrl+G", "行为等价", "A10"),
    "set_file_type": ("底栏语言点击 / 命令面板切换语法", "行为等价", "A10"),
    "toggle_side_bar": ("顶栏侧栏图标 / ⌘K ⌘B / Ctrl+K Ctrl+B", "行为等价", "A10"),
    "toggle_minimap": ("视图/命令面板 → 显示或隐藏缩略图", "行为等价", "A10"),
    "toggle_full_screen": ("视图 → 全屏 / ⌘⌃F / F11", "行为等价", "A10"),
    "toggle_distraction_free": ("视图 → 专注模式", "行为等价", "A10"),
    "set_layout": ("顶栏分栏按钮 → 单栏 / 左右双栏", "部分支持", "A08 同文档共享模型双视图"),
    "focus_group": ("快捷键 → 切换左/右分栏焦点", "部分支持", "A08"),
    "next_view": ("切换下一标签", "行为等价", "多标签导航"),
    "prev_view": ("切换上一标签", "行为等价", "多标签导航"),
    "select_by_index": ("⌘1–⌘9 / Alt+1–9 切换标签", "行为等价", "多标签导航"),
    "edit_settings": ("独立设置窗口 / ⌘, / Ctrl+,", "行为等价", "A02, A10"),
    "increase_font_size": ("视图 → 增大字号 / ⌘+ / Ctrl+=", "行为等价", "外观实时同步"),
    "decrease_font_size": ("视图 → 减小字号 / ⌘- / Ctrl+-", "行为等价", "外观实时同步"),
    "reset_font_size": ("视图 → 重置字号 / ⌘0 / Ctrl+0", "行为等价", "外观实时同步"),
}

P3_KEYWORDS = (
    "build",
    "exec",
    "cancel_build",
    "plugin",
    "console",
    "vintage",
    "vi_",
    "browse_packages",
    "package",
    "install_",
    "syntax_test",
    "profile",
    "log_",
)


def strip_jsonc(raw: str) -> str:
    """安全剥离 JSONC 中的 //、/* */ 注释与尾随逗号，完整保留字符串字面量内容。"""
    out: list[str] = []
    i = 0
    n = len(raw)
    in_str = False
    escape = False

    while i < n:
        ch = raw[i]
        if in_str:
            out.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_str = False
            i += 1
            continue

        if ch == '"':
            in_str = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and raw[i + 1] == "/":
            i += 2
            while i < n and raw[i] != "\n":
                i += 1
        elif ch == "/" and i + 1 < n and raw[i + 1] == "*":
            i += 2
            while i + 1 < n and not (raw[i] == "*" and raw[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1

    cleaned = "".join(out)
    # 清理数组/对象尾随逗号
    cleaned = re.sub(r",(\s*[}\]])", r"\1", cleaned)
    return cleaned


def load_jsonc_from_zip(zf: zipfile.ZipFile, name: str) -> Any:
    raw = zf.read(name).decode("utf-8-sig")
    cleaned = strip_jsonc(raw)
    return json.loads(cleaned)


def walk_menu(items: list[dict[str, Any]], path: list[str], records: list[dict[str, Any]]) -> None:
    for item in items:
        caption = item.get("caption", "")
        if caption == "-":
            continue
        next_path = path + ([caption] if caption else [])
        if "command" in item:
            records.append(
                {
                    "command": item["command"],
                    "args": item.get("args"),
                    "label": " → ".join(next_path) if next_path else item["command"],
                }
            )
        if "children" in item and isinstance(item["children"], list):
            walk_menu(item["children"], next_path, records)


def fmt_keys(keys: list[str]) -> str:
    return " ".join(keys)


def classify_phase(cmd: str) -> tuple[str, str, str, str]:
    if cmd in NOT_APPLICABLE_COMMANDS:
        return ("不适用", "明确不适用", "—", NOT_APPLICABLE_COMMANDS[cmd])
    if cmd in P1_CORE_COMMANDS:
        entry, target_status, tc = P1_CORE_COMMANDS[cmd]
        return ("P1", target_status, entry, f"已完成实现；验收覆盖：{tc}")
    if cmd in P2_IMPLEMENTED_COMMANDS:
        entry, target_status, note = P2_IMPLEMENTED_COMMANDS[cmd]
        return ("P2", target_status, entry, f"P2 已实现；{note}")
    if any(kw in cmd for kw in P3_KEYWORDS):
        return ("P3", "待实现", "规划预留", "P3 构建/控制台/插件与迁移阶段，原插件兼容标注未验证")
    return ("P2", "待实现", "规划中", "P2 细分命令，待按优先级继续补齐")


def main() -> int:
    if not SUBLIME_PACKAGE.exists():
        print(f"未找到参考静态包：{SUBLIME_PACKAGE}", file=sys.stderr)
        return 1

    command_entries: dict[str, set[str]] = defaultdict(set)
    command_mac_keys: dict[str, list[str]] = defaultdict(list)
    command_win_keys: dict[str, list[str]] = defaultdict(list)
    command_sample_args: dict[str, list[str]] = defaultdict(list)
    command_contexts: dict[str, set[str]] = defaultdict(set)

    mac_binding_count = 0
    win_binding_count = 0

    with zipfile.ZipFile(SUBLIME_PACKAGE, "r") as zf:
        for entry_label, filename in ENTRY_FILES:
            data = load_jsonc_from_zip(zf, filename)
            if filename.endswith(".sublime-menu"):
                recs: list[dict[str, Any]] = []
                walk_menu(data, [], recs)
                for rec in recs:
                    cmd = rec["command"]
                    command_entries[cmd].add(entry_label)
                    if rec["args"]:
                        arg_str = json.dumps(rec["args"], ensure_ascii=False, separators=(",", ":"))
                        if arg_str not in command_sample_args[cmd] and len(command_sample_args[cmd]) < 2:
                            command_sample_args[cmd].append(arg_str)
            elif filename.endswith(".sublime-commands"):
                for item in data:
                    cmd = item.get("command")
                    if not cmd:
                        continue
                    command_entries[cmd].add(entry_label)
                    if item.get("args"):
                        arg_str = json.dumps(item["args"], ensure_ascii=False, separators=(",", ":"))
                        if arg_str not in command_sample_args[cmd] and len(command_sample_args[cmd]) < 2:
                            command_sample_args[cmd].append(arg_str)
            elif filename.endswith(".sublime-keymap"):
                is_mac = "(OSX)" in filename
                if is_mac:
                    mac_binding_count = len(data)
                else:
                    win_binding_count = len(data)
                for item in data:
                    cmd = item.get("command")
                    if not cmd:
                        continue
                    command_entries[cmd].add(entry_label)
                    ks = fmt_keys(item.get("keys", []))
                    if ks:
                        target_list = command_mac_keys[cmd] if is_mac else command_win_keys[cmd]
                        if ks not in target_list and len(target_list) < 2:
                            target_list.append(ks)
                    for ctx in item.get("context", []):
                        key = ctx.get("key")
                        if key:
                            command_contexts[cmd].add(key)

    # 统计六处原方案静态口径（不含 Win 键位，用于与任务书 267 计数交叉核对）
    mac_six_cmds = {
        cmd
        for cmd, entries in command_entries.items()
        if any(e != "Win默认键位" for e in entries)
    }

    sorted_cmds = sorted(
        command_entries.keys(),
        key=lambda c: (
            {"P1": 0, "P2": 1, "P3": 2, "不适用": 3}[classify_phase(c)[0]],
            c,
        ),
    )

    counts_by_phase = defaultdict(int)
    for cmd in sorted_cmds:
        counts_by_phase[classify_phase(cmd)[0]] += 1

    lines: list[str] = [
        "# FrostNote（手记）｜Sublime Text 4 Build 4215 功能对照基线",
        "",
        "> 本文件由只读基线脚本 `scripts/extract-sublime-baseline.py` 基于 Sublime Text 4 **Build 4215** 静态默认包提取生成。",
        "> **独立运行声明**：FrostNote 为完全独立、严格纯离线的 macOS + Windows 编辑器，构建产物与运行时**不依赖、不调用、不修改** Sublime Text。本表仅用于追踪功能对齐进度，严禁删除未支持项。",
        "",
        "## 1. 基线统计摘要",
        "",
        f"- **静态基线版本**：Sublime Text 4 Build 4215",
        f"- **Mac 默认键位条目数**：`{mac_binding_count}` 条",
        f"- **Windows 默认键位条目数**：`{win_binding_count}` 条",
        f"- **Mac 六处静态入口去重命令数**（主菜单 / Mac 默认键位 / 命令面板 / 编辑区右键 / 标签右键 / 侧栏右键）：`{len(mac_six_cmds)}` 个",
        f"- **双端七处静态入口去重总命令数**（含 Windows 默认键位）：`{len(sorted_cmds)}` 个",
        f"- **分阶段分布**：P1 核心 `{counts_by_phase['P1']}` 项 ｜ P2 进阶 `{counts_by_phase['P2']}` 项 ｜ P3 工具与扩展 `{counts_by_phase['P3']}` 项 ｜ 明确不适用 `{counts_by_phase['不适用']}` 项",
        "",
        "## 2. 状态定义与兼容边界",
        "",
        "- **状态枚举**：`待实现` ｜ `部分支持` ｜ `行为等价` ｜ `原格式兼容` ｜ `已验证` ｜ `明确不适用`",
        "- **兼容三层分离**：功能行为等价 ≠ 原配置格式可直接读取 ≠ 原 Python 插件可直接运行。P3 原 Python 插件在未通过独立宿主隔离实测前，统一标注为「未验证」。",
        "",
        "## 3. 全量命令对照清单",
        "",
        "| 阶段 | 原命令标识 (`command`) | 来源入口 | 典型参数 / 上下文 | 默认键位 (Mac / Win) | FrostNote 入口 | 状态 | 验收与差异说明 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]

    for cmd in sorted_cmds:
        phase, status, fn_entry, note = classify_phase(cmd)
        entries_str = "、".join(sorted(command_entries[cmd]))
        args_part = "；".join(command_sample_args[cmd]) if command_sample_args[cmd] else "—"
        ctx_part = "、".join(sorted(command_contexts[cmd])[:3]) if command_contexts[cmd] else ""
        arg_ctx = f"`{args_part}`" if args_part != "—" else "—"
        if ctx_part:
            arg_ctx = f"{arg_ctx}（ctx: `{ctx_part}`）" if arg_ctx != "—" else f"ctx: `{ctx_part}`"
        mac_k = " / ".join(f"`{k}`" for k in command_mac_keys[cmd]) if command_mac_keys[cmd] else "—"
        win_k = " / ".join(f"`{k}`" for k in command_win_keys[cmd]) if command_win_keys[cmd] else "—"
        keys_col = f"Mac: {mac_k}<br/>Win: {win_k}"
        # 转义竖线防止破坏表格
        arg_ctx = arg_ctx.replace("|", "\\|")
        note = note.replace("|", "\\|")
        lines.append(
            f"| {phase} | `{cmd}` | {entries_str} | {arg_ctx} | {keys_col} | {fn_entry} | {status} | {note} |"
        )

    OUTPUT_DOC.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_DOC.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        f"已生成 {OUTPUT_DOC}：Mac 键位 {mac_binding_count} 条，Win 键位 {win_binding_count} 条，"
        f"Mac 六处去重命令 {len(mac_six_cmds)} 个，双端总计 {len(sorted_cmds)} 个。"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
