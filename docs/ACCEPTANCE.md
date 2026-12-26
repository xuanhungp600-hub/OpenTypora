# 墨栖 0.4.0 验收方法与结论

[首页](../README.md) · [逐项记录与读回图](evidence/README.md) · [随包报告](../RELEASE-0.4.0.md) · [安装与回退](INSTALL.md) · [版本沿革](../CHANGELOG.md)

## 结论与适用范围

2026 年 12 月 26 日，Windows x64 最终安装包中的墨栖主程序通过 **8 组共 47 项桌面断言**。同一安装包提供的维护程序通过 **4 项隔离检查**。记录支持用这一版进行本地 Markdown 写作、编辑代码和表格、组织文件和交付常见格式。首次使用重要资料前，建议先用副本试一次保存、重开和导出。

| 样本 | 实际检查了什么 | 证据 |
| --- | --- | --- |
| 0.4.0 最终包 | 实际 WebView2 窗口、编辑与本机写盘。首轮 7 组 37 项，图形组修正检查方法后 10 项 | [桌面逐项结果](evidence/desktop.json) |
| 0.4.0 安装维护 | 最终包 4 项。另一个较早候选包 24 项，已含同样的 4 项 | [程序摘要和维护用例](evidence/maintenance.json) |
| 不同开发构建 | 171 个语言标签、23 个活动编辑样本、15 项导出内容检查、23 个不同名称的 Rust 测试通过记录 | [分组和指标](evidence/development.json) |
| 0.1.0 至 0.3.0 | 从首版桌面操作到连续写作、整篇试写与长文修正 | [历史记录](evidence/history.json) |

这些数字分别描述断言、检查项、语言样本和测试名。它们不能相加，也不能用来推算功能覆盖百分比。本页整理已有证据。下方给出的复现步骤供读者在自己电脑上检查，尚未在所有环境逐项重复。

## 用自己的电脑试写

准备 Windows 10 或 11 x64、WebView2 和[已校验的程序](INSTALL.md#核对下载)。保留正在使用的文稿。可按[独立配置步骤](INSTALL.md#免安装版)启动免安装版，在新的文件夹中保存[代码与写作对照.md](../examples/代码与写作对照.md)的副本。使用安装版也请另存样稿，避免覆盖随包原件。

这份样稿包含七段编程或标记语言、三段图表示例、目录、脚注、提示框、公式、任务与表格。下表是一条从空白文稿到交稿的手工检查路径。

| 步骤 | 操作 | 应当看到的结果 |
| --- | --- | --- |
| 1. 写一段中文 | Ctrl+N，新建后输入标题和两段话。在一段中按 Shift+Enter，选词按 Ctrl+B，再按 Ctrl+/ | 标题、段落空行、硬换行与成对加粗标记都在。撤销和重做后文字仍完整 |
| 2. 重开文件 | Ctrl+S 保存到有中文与空格的测试目录，关闭标签，Ctrl+O 重开 | 内容与保存前一致。确认路径、编码和换行符 |
| 3. 导航和查找 | 打开样稿副本，切换大纲和文件树，用 Ctrl+P 找文件，Ctrl+F 查找 `sum`，在副本里替换一次后撤销 | 跳转到正确位置，撤销仅还原本次修改。Ctrl+Tab 能在两篇文稿间切换 |
| 4. 代码 | 点击 Python 正文，Ctrl+A 一次，Ctrl+Alt+/ 注释再取消，试 Tab 和 Shift+Tab，Ctrl+Enter 离开 | 首次全选仅覆盖代码正文。围栏、语言名、缩进和相邻正文完整。连续按两次 Ctrl+A 可扩展到全文 |
| 5. 表格 | 在「结果」表格里用 Tab 和 Enter 移动，Ctrl+Enter 插入一行，填值后用 Alt+方向键调整顺序 | 行列内容和对齐关系随移动保留。Ctrl+Z 可逐步撤销 |
| 6. 图片和链接 | 在已保存的副本插入一张自备测试图片，保存重开。添加一个指向另一篇样稿的相对链接 | 资源文件和 Markdown 引用对应，预览能打开目标。新建缺失目标先要求确认 |
| 7. 数学和图表 | 按 Ctrl+Shift+R 查看求和公式、流程图与时序图。右键图形另存 SVG，重新打开文件 | 中文标签、连线和符号完整。可对照[编号公式与图形样例](evidence/README.md#公式留白为什么会误报) |
| 8. 交稿 | 选择多格式导出，将 PDF、HTML、Word 输出到新目录。用各自阅读器打开，再将 DOCX 导回墨栖 | 检查首尾段落、表格、脚注、图片与代码。导入得到文稿副本，原 DOCX 不应被改写 |
| 9. 个性化 | 导入[随包主题和插件](EXTENDING.md)，设一组按键，在测试段落上运行后撤销 | 主题可切回，选区外的文字不变，撤销恢复选区内容。清理行尾空格可能影响硬换行 |
| 10. 恢复 | 在隔离配置里新建一份测试草稿，保持启动恢复开启，退出时保留草稿，再用同一独立配置打开 | 核对草稿内容。切换到另一配置不应看到这份草稿。真实文稿请另存并备份 |

升级和卸载的复现只使用可丢弃的测试账户、虚拟机或下文的隔离脚本。请勿在日常账户里用「彻底卸载」来试验草稿保护。

## 最终包怎样检查

构建记录为 Windows x64、Node.js 24.16.0、Rust 1.101.0 MSVC、Tauri CLI 2.13.1 和 NSIS 3.13。TypeScript、Vite、Rust release 和 NSIS 完成。Vite 提示主代码块较大，压缩处理后的主块约 2.6 MB。没有做可重复的冷启动性能测量。

用 7-Zip 从安装程序提取实际负载，比较安装包、免安装主程序、安装负载的 [SHA-256](evidence/README.md#最终安装包的两次运行)。Tauri 在安装负载中写入安装类型标识。测试在内存中投影标识后比对全部字节，两份 EXE 本身保持不变。用独立的恢复目录和 WebView2 配置启动，通过 Playwright 连接本机窗口，最终文件写入由 Rust 执行。

| 分组 | 数量 | 具体通过标准 |
| --- | ---: | --- |
| `links` | 7 | 引用链接与图片、折叠区、HTML 属性过滤、创建前确认及只创建指定目标 |
| `codeDelta` | 8 | Python 别名、退格退一级、注释与取消、代码全选和复制、选区缩进、JavaScript 注释及撤销 |
| `tableKeys` | 4 | 移动行列同时保留焦点和对齐，删除一行后可精确撤销 |
| `lineClipboard` | 5 | 复制和剪切偏好独立，空选区与普通选区按设置工作，整行剪切可撤销 |
| `fileLinks` | 6 | 保留选中文字，路径特殊字符编码，两个拖入项目可一次撤销，附件仅定位，相对文稿可打开 |
| `fileDefaults` | 6 | 第二个真实窗口同步后缀和历史偏好，新建、首次保存、文件树和 CSV 导入遵循设置 |
| `vectorFiles` | 10 | 编号公式、行内公式、中文流程图、时序图的静态 SVG 读回，PNG/JPEG 写盘，标签与原文保留 |
| `persistence` | 1 | 隔离样稿原文件保持不变 |

首轮图形组中止时，自动检查误把编号公式左边的空白当成内容缺失。调整判断后只复测该组，使用同一安装包。首次失败保留在 [213312-959 和 213405-290 的对照记录](evidence/README.md#公式留白为什么会误报) 中。

### 安装、卸载和集成

- 最终包验证维护程序与构建产物一致、明确选择后只删除当前安装包测试副本、程序和卸载项已移除、安装目录之外的测试文稿逐字节不变。
- 较早候选包使用相同的 NSIS 模板和 Rust 维护工具，运行 24 项。覆盖中文及空格、205 单元路径边界、拒绝已有内容的目录、菜单冲突回滚、文件占用、跨目录迁移、保留或清理草稿、修复旧版卸载器、保留用户修改的文件等。向导检查用隔离目录和专用注册表分支。正常中文卸载向导只查看至确认页后取消。
- VSIX 在独立 VS Code 配置中安装，核对了扩展清单、文件、注册位置和免安装路径查找。资源管理器脚本的 `Status` 和 `Install -WhatIf` 各列出 15 项。没有在日常环境实际注册或遍历点击所有菜单。

## 从源码复现

先按[开发指南](../CONTRIBUTING.md#制作本地发行包)生成本机程序与 NSIS 安装包。请在 Windows 的 PowerShell 7 中进入源码根目录。确认 `7z.exe` 可从 PATH 调用，Node.js 和 WebView2 可用。脚本要读取构建目录里的文件，单独下载一个安装包无法直接代替这一步。

### 桌面和安装维护

```powershell
Get-Command 7z.exe -ErrorAction Stop
pwsh -NoProfile -File tools/field-040.ps1 -Groups 'links,codeDelta,tableKeys,lineClipboard,fileLinks,fileDefaults,vectorFiles,persistence'
pwsh -NoProfile -File tools/check-setup.ps1 -Only Package
```

- 桌面脚本会生成 `output/playwright/field-0.4.0-…` 目录，终端输出 `FIELD_DIRECTORY=`。看 `build.json` 中的 `extracted`、安装包及主程序摘要，再查 `result.json` 的 `ok`、`groups` 和 `checks`。缺少 7-Zip 时脚本可回退到免安装程序，`extracted=false` 的结果只代表该程序。
- 维护脚本需要 7-Zip 和 NSIS，找不到编译器时可用 `-MakeNsis` 指向本机 `makensis.exe`。终端的 `SETUP_FIELD=` 指向结果目录。核对 `result.json` 的 `mode`、`passed` 和 `checks`。
- 如需扩展安装测试，使用 `-Only All`。要覆盖 0.3.0 缺失卸载器的修复场景，先将该版[发行页](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.3.0)中的 `InkFold.exe`、`README.md`、`LICENSE`、`THIRD-PARTY-NOTICES.txt` 放入 `output/versions/0.3.0/`。缺少它们时脚本会走新装路径，不能宣称复现了旧版修复。
- 可选扩展检查依赖 `code.cmd` 和已生成的 VSIX。运行 `pwsh -NoProfile -File tools/check-integrations.ps1`，查看 `output/integrations/field-…/result.json`。它会向独立扩展目录安装 VSIX。

### 代码语言与导出内容

语言检查可单独运行 `pwsh -NoProfile -File tools/field-040.ps1 -Groups 'languages,active'`。检查 `languages.json` 中的缺失、原文变化和未高亮项，另看 `active.json` 的样本。语言别名与主语言分别作为输入，未知标签应保持原文字面内容。

要复现开发期的 15 项文件内容检查，先生成出版样稿及多个导出文件。需要 Python 3.10 或更新版本，建议在独立的 Python 环境里安装以下依赖。可选的 Pandoc 提供额外的文本格式回读。检测到 FFmpeg 时会增加静音 WebM 样例。

```powershell
python -m pip install pymupdf pypdf python-docx lxml
pwsh -NoProfile -File tools/field-040.ps1 -Groups 'publication,exports,landscape'
```

从上一次命令输出复制 `FIELD_DIRECTORY=` 后面的完整路径。在同一仓库根目录运行下列命令，在提示处粘贴刚才的路径。

```powershell
$run = Read-Host '粘贴本次 FIELD_DIRECTORY 对应的目录'
python -X utf8 tools/check-exports.py "$run" --only 'a4,epub,html,landscape,odt,opml,plain,png,publication,rst,rtf,tex,textile,wiki,word'
```

检查生成的 `artifacts-*.json` 中每一项的 `ok` 和读回指标。目录必须在本项目的 `output/playwright/` 之下。这里刻意选取原记录中的 15 项，JPEG 写盘另见图形组。重新构建产生的摘要、分页数量和像素值可能随环境变化。请保留本次环境和测试数据的对应关系。

## 开发期间发现了什么

| 运行编号 | 发现与后续处理 |
| --- | --- |
| 164650-846、172730-026 | 代码复制后语言栏焦点异常，后续代码组通过。128 个主名称加别名和补充样本共 171 项，170 个有高亮，1 个未知标签按原文回退。另有 23 个活动编辑样本。第二次运行仍有数学组失败 |
| 181511-537 | 24 组中 22 组通过，查找导航和链接未通过。单独读回的 15 项导出内容通过，DOCX 样稿含 7 张图片、7 种代码样式和 1 张表格。PDF 检查 A4、横向 A5 和 Letter。部分 TeX 与 OPML 脚注回读有降级警告 |
| 183918-116、202804-868 | 查找刷新、折叠区链接和数学组修正后通过。文件组首次在辅助窗口写入前读取，调整等待后通过。代码卡片、公式引用和旧式公式仍有三个失败组 |
| 203439-435 | 校正只读控件断言，修复语言名重复和公式首尾空白处理。上述三组共 22 项通过 |
| 210828-747、211431-609 | 先有 14 组 67 项通过。查看截图时发现行内公式图像只保留第一片段，改为单画布并增加分区检查，另修正预览大纲。之后 5 组 32 项通过 |
| Rust 定向检查 | 按测试名合并六份输出，23 个不同的用例留有通过记录。最初 Pandoc 的 ODT 输出方式导致失败，修正后单独通过 |

[早期版本记录](evidence/history.json)还保留了 0.1.0 收尾复位的失败和复测、0.2.0 隐藏标签误定位前后的结果，以及 0.3.0 的 11 项文稿检查。各版的实际改动和试写问题见[版本沿革](../CHANGELOG.md)。

## 尚需实机验证的场景

剪贴板检查使用替身，拖放由合成的 Tauri 事件触发，文件选择器由测试页提供路径。系统剪贴板跨程序交换、资源管理器真实拖放、原生文件对话框、回收站、不同中文输入法组词仍需分开验证。图床只做本机回环模拟。未做全场景物理断网试验。

Word 的检查针对 DOCX 结构，未覆盖 Word 客户端逐页视觉排版。所有 Mermaid 图形、极端公式嵌套、任意第三方文档往返、长期运行、异常断电及不同 Windows 版本组合也没有穷尽。草稿和历史为本地明文，不应作为唯一备份。

如发现问题，请记录版本、文件摘要、操作步骤、实际与预期表现，配一份可公开的最小样稿，在 [Issues](https://github.com/xuanhungp600-hub/OpenTypora/issues) 报告。避免公开真实配置、个人文稿、未处理的错误堆栈或完整测试目录。
