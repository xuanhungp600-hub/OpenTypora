# 墨栖版本沿革

[项目首页](README.md) · [下载与安装](docs/INSTALL.md) · [验收方法](docs/ACCEPTANCE.md) · [全部发行页](https://github.com/xuanhungp600-hub/OpenTypora/releases)

四个版本的原始归档日期均为 2026 年 12 月 26 日（北京时间）。标签由当时留存的发行源码 ZIP 依次导入。GitHub 上的提交和发布时间反映公开归档的时间。每个标签保留对应版本的文件和说明，后续整理的手册与测试资料在 `main` 分支。

| 版本 | 适合查阅的内容 | 原版源码 | 安装包与校验 |
| --- | --- | --- | --- |
| [0.4.0](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.4.0) | 代码、数学、导出、安装和卸载 | [160 个文件](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.4.0) | [安装版](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-x64-setup.exe) · [摘要](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/SHA256SUMS.txt) |
| [0.3.0](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.3.0) | 中文长文、脚注与本地历史 | [107 个文件](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.3.0) | [安装版](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.3.0/InkFold-0.3.0-x64-setup.exe) · [摘要](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.3.0/SHA256SUMS.txt) |
| [0.2.0](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.2.0) | 连续录入、专注与打字机模式 | [105 个文件](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.2.0) | [安装版](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.2.0/InkFold-0.2.0-x64-setup.exe) · [摘要](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.2.0/SHA256SUMS.txt) |
| [0.1.0](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.1.0) | 本地写作和三种导出 | [97 个文件](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.1.0) | [安装版](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.1.0/InkFold-0.1.0-x64-setup.exe) · [摘要](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.1.0/SHA256SUMS.txt) |

> 日常使用建议选择 [0.4.0](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.4.0)。历史版本提供给需要重现问题或查阅演变的读者。各版免安装程序都名为 `InkFold.exe`，请按版本分目录保存。旧版可能写入当前用户的共享配置，比较旧版时请使用独立的 Windows 测试账户或虚拟机。

## 0.4.0 · 技术写作与安装维护

[完整交付包](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip) · [与 0.3.0 的源码差异](https://github.com/xuanhungp600-hub/OpenTypora/compare/v0.3.0...v0.4.0) · [当版说明](https://github.com/xuanhungp600-hub/OpenTypora/blob/v0.4.0/README.md) · [发行报告](RELEASE-0.4.0.md)

- **代码块**　支持两段式全选、只复制代码正文、切换语言、注释、整理缩进、行号与自动换行。粘贴内层围栏时可延长外层标记，避免提前结束代码块。未知语言名原样保留。
- **公式和图表**　增加 MathJax、公式编号、交叉引用、化学式、兼容的 flow 与 sequence 语法。公式和图表可分别保存为 SVG、PNG、JPEG。
- **表格和文件**　可用键盘或拖动排列行列，批量对齐、转置、粘贴 CSV 或 TSV。补充多窗口、相对附件、文件树操作及图片整理。创建链接目标前需要确认。
- **导入导出**　扩展到 13 类内置导出，可以多格式交稿，保存排版预设，读取 YAML 出版信息。支持 DOCX、ODT、EPUB、HTML、OPML 和表格数据导入。复杂排版往返后请核对原件。
- **安装维护**　按当前用户自选安装路径，支持原位更新、修复、迁移、保留数据卸载、确认清理默认数据，以及单独确认删除正在运行的安装包。增加可选 VS Code 扩展和资源管理器菜单。

试写期间修正了切换代码语言时的焦点、文内查找刷新、折叠区链接、公式首尾空白和行内公式图像截断等问题。最终包的桌面抽查有一组因公式留白误报，复查同一二进制后，8 组共 47 项断言通过。另有 4 项安装维护检查。详见[首次失败和复测图](docs/evidence/README.md#公式留白为什么会误报)。

## 0.3.0 · 写完一篇长文之后

[发行文件](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.3.0) · [与 0.2.0 的源码差异](https://github.com/xuanhungp600-hub/OpenTypora/compare/v0.2.0...v0.3.0) · [当版说明](https://github.com/xuanhungp600-hub/OpenTypora/blob/v0.3.0/README.md)

根据 0.2.0 的整篇试写，修改了六处频繁打断写作的操作。

| 0.2.0 试写时遇到的情况 | 0.3.0 的处理 |
| --- | --- |
| 嵌套列表续写和退级容易偏离预期 | 在行尾按层级续写，空项可退级 |
| 表格增行后难确认光标在哪一列 | 新行回到第一列，显示当前单元格位置 |
| 查找栏遮挡操作 | 调整编辑区和浮层，改善查找与导出菜单切换 |
| 段内换行导出后合并 | Shift+Enter 写入 Markdown 标准的行尾双空格硬换行 |
| 预览后难以回到原段落 | 加入预览跟随、双击定位，改进锚点与脚注跳转 |
| 落款与注释单独占据末页 | 调整紧凑打印和分隔线分页。同一篇样稿从三页变成两页 |

另加入脚注插入、查看原图、图片缩放、视图列宽和本地版本历史。历史默认关闭，每个路径至多保留十份正文，不包含附件。隔离的文稿副本留下 11 项通过记录，包含三种导出和历史入口。历史恢复与异常断电没有专项实测。

## 0.2.0 · 连续写作

[发行文件](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.2.0) · [与 0.1.0 的源码差异](https://github.com/xuanhungp600-hub/OpenTypora/compare/v0.1.0...v0.2.0) · [当版说明](https://github.com/xuanhungp600-hub/OpenTypora/blob/v0.2.0/README.md)

- 写作模式下按 Enter 分段，用 Shift+Enter 在段内换行。此版换行显示仍受软换行偏好影响。
- 支持列表和引用续写、退出行内格式、表格增行、围栏与公式补齐、公式浮动预览。
- F8 和 F9 切换专注与打字机模式。Ctrl+P 用于快速打开，打印移至 Ctrl+Alt+P。

前端测试首轮完成表格和公式后，定位到了隐藏的标签页。调整定位后续验专注、打字机、分段、下划线和快速打开。随后在桌面版写完中文图文稿，保存、重开并交付 PDF、网页和 Word。整篇试写暴露的问题见 0.3.0 记录。

## 0.1.0 · 本地写作初版

[发行文件](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.1.0) · [当版说明](https://github.com/xuanhungp600-hub/OpenTypora/blob/v0.1.0/README.md) · [三版测试摘要](docs/evidence/history.json)

- 在写作、源码、整篇预览之间切换，支持文件树、大纲、多标签和文件夹搜索。
- 编辑表格、任务列表和图片，渲染代码高亮、公式与 Mermaid。支持 PDF、HTML、DOCX 导出。
- 提供本地 CSS 主题、JavaScript 文本处理插件、快捷键与草稿恢复。

桌面报告保留了预览、三种导出、导航、扩展、编辑与草稿检查。关闭隐藏标签时首次复位超时，调整定位后单独复位成功。旧版结果只用于说明当时的覆盖范围。
