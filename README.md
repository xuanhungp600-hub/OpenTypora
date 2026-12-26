<p align="center">
  <img src="src-tauri/icons/128x128.png" alt="墨栖图标" width="76">
</p>

<h1 align="center">墨栖 InkFold</h1>
<p align="center"><strong>给 Windows 的本地 Markdown 编辑器</strong><br>离线写作 · 文件自管 · 完全开源 · 无需账号、订阅或激活</p>
<p align="center">
  <a href="https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-x64-setup.exe"><strong>下载 0.4.0 安装版</strong></a>　·　
  <a href="https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold.exe">免安装版</a>　·　
  <a href="https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip">完整交付包</a>　·　
  <a href="https://github.com/xuanhungp600-hub/OpenTypora/releases">历史版本</a>
</p>

墨栖让你在同一页里写正文、改代码、排表格、看公式。光标移入一段文字就能修改 Markdown 标记，移开后看到排好的内容。最后按 `Ctrl+S`，得到一份可以用其他编辑器继续打开的普通 `.md` 文件。

**第一次使用？** Windows 10 / 11 x64 需要已安装 WebView2 Runtime。先看[安装与升级](docs/INSTALL.md)，或直接翻看[完整使用手册](docs/USER-GUIDE.md)、[快捷键](docs/USER-GUIDE.md#默认快捷键)和[验收记录](docs/ACCEPTANCE.md)。

![墨栖实际预览窗口，左侧显示大纲，右侧为含中文标题、目录、脚注、公式与提示框的示例文章](docs/images/preview.png)

*0.4.0 开发期间的真实桌面截图。可以用[同一份示例文章](examples/代码与写作对照.md)试写。*

## 为什么做 OpenTypora

我喜欢写 Markdown 时那种很简单的感觉。敲下一个标题，接着写第一段。写到一半，需要一张表、几行代码或一道公式，就在那一页加上去。写完合上电脑，明天打开，光标还能回到上次停下的地方。

我也希望，哪怕有一天换了电脑、断了网，或者这款软件没人维护了，写过的东西仍在自己手里。一个不顺手的快捷键可以自己换，一种喜欢的排版可以自己做，遇到反复要做的事，还可以写个插件。从这个念头出发，就有了 OpenTypora，也有了它的中文名字「墨栖」。

**OpenTypora 是仓库名，墨栖 InkFold 是软件名。** 项目参考了 Typora 公开可见的写作习惯，使用 Rust、Tauri 2、TypeScript 和 CodeMirror 6 独立开发。项目与 Typora 官方无隶属或合作关系，未使用其源代码、专有图标或主题。各项功能的差异见[版本对照说明](RELEASE-0.4.0.md#常用操作对照)。

## 开源与作者的心愿

所有功能免费。项目自有源码、配置、构建脚本、示例和文档按 [MIT](LICENSE) 开放。你可以下载使用、Fork、修改、添加功能、编写主题或插件，也欢迎把改进分享回来。

> **请不要拿去商用，也请不要倒卖。** 如果朋友想用，发给他这个仓库的链接就好。我希望每个人都能免费得到完整的软件和源码。
>
> 这是作者的倡议，不构成额外授权条件。[MIT 许可证](https://opensource.org/license/mit)允许商业使用。复制或再分发时，请按许可证要求保留版权和授权声明。第三方库和字体遵循[各自的许可](THIRD-PARTY-NOTICES.txt)。

## 选一个适合你的下载

| 想怎么用 | 下载 | 下载之后 |
| --- | --- | --- |
| 日常使用，或从旧版升级 | [Windows x64 安装程序](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-x64-setup.exe) | 双击，选择安装位置。升级前先保存并退出墨栖。 |
| 只想试写 | [InkFold.exe](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold.exe) | 直接启动。默认与安装版共用设置和草稿，[可以隔离](docs/INSTALL.md#免安装版)。 |
| 一次备齐全部资料 | [完整 ZIP](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip) · [校验值](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip.sha256) | 解压后选安装版或免安装版，里面也有示例、源码、说明和扩展。 |
| 自己改功能和编译 | [原版源码 ZIP](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-source.zip) · [v0.4.0 标签](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.4.0) | 阅读[构建与贡献指南](CONTRIBUTING.md)。 |
| 从 VS Code 把当前文档交给墨栖 | [VSIX 扩展](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0.vsix) | 先准备墨栖，再在 VS Code 选择「从 VSIX 安装」。 |

[版本详情及哈希](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.4.0) · [SHA256SUMS.txt](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/SHA256SUMS.txt) · [资源管理器菜单](integrations/InkFold-Explorer.ps1)

程序未附商业代码签名。请在运行前[核对 SHA-256](docs/INSTALL.md#核对下载)。离线电脑要另行准备 WebView2，完整 ZIP 不含该运行时。

## 从一篇文章开始

1. 按 **Ctrl+N** 新建文稿，输入 `# 我的第一篇笔记`，按 Enter 写正文。在写作模式下，Enter 分段，Shift+Enter 在段内换行。
2. 选中几个字按 **Ctrl+B**。用 **Ctrl+T** 插入表格，Tab 横移，Enter 下移。想专心写时按 **F8**，让光标所在行靠近窗口中央可按 **F9**。
3. 单独一行输入三个反引号和 `python` 后按 Enter，试着写两行代码。**Ctrl+Enter** 离开代码块。按 **Ctrl+/** 检查原文，按 **Ctrl+Shift+R** 看整篇。
4. 按 **Ctrl+S** 保存到自己的文件夹。在「导出」选择 PDF、HTML 或 Word。需要多份时选择「多格式导出」，在新目录中查看成稿。

## 0.4.0 能做什么

| 场景 | 能用到的功能 |
| --- | --- |
| 笔记和长文 | 所见即所得与源码切换、脚注、目录、YAML、任务列表、引用、折叠区、专注和打字机模式 |
| 在文档之间查找 | 文件树、大纲、多标签、多窗口、快速打开、文件夹搜索、正则替换、行列定位 |
| 写技术文档 | 围栏与语言选择、语法高亮、行号、缩进、注释、内外层围栏处理。代码只显示，不在文章中执行。 |
| 表格和图片 | 行列移动、转置、批量对齐、复制到表格软件、图片缩放和整理、相对链接及附件定位 |
| 公式和图表 | KaTeX 与 MathJax、化学式、编号与交叉引用、Mermaid、常用 flow 与 sequence、单图导出 |
| 导入与交稿 | 13 类内置导出、批量导出和排版预设。内置导入 DOCX、ODT、EPUB、HTML、OPML、CSV、TSV。 |
| 自定义 | 四套内置主题、CSS 主题、快捷键、本地 JavaScript 插件、可选的 VS Code 与资源管理器集成 |

<details>
<summary>查看真实操作截图 · 代码、表格与图表</summary>

**代码块内选区和语言切换**

![墨栖中 Python 和 JavaScript 围栏编辑，代码正文独立选中](docs/images/code.png)

**选择多列调整表格对齐**

![调整表格的对话框同时选中数量与颜色列](docs/images/table.png)

**流程图与时序图**

![预览视图中的流程图和时序图](docs/images/diagrams.png)

</details>

[完整操作手册](docs/USER-GUIDE.md) · [主题、插件和快捷键](docs/EXTENDING.md) · [安装、升级、卸载与回退](docs/INSTALL.md) · [提交问题](https://github.com/xuanhungp600-hub/OpenTypora/issues/new)

## 这版怎样验收

我们用一篇包含多语言代码、表格、公式和图表的中文文稿，检查编辑、保存、导出和重新导入。最终安装包经隔离桌面抽查，首轮 7 组 37 项通过。图形组的检查误把公式左侧空白当成缺字，修正判据后单独复测 10 项通过。

| 证据范围 | 结论 |
| --- | --- |
| 最终安装包 | 8 组 47 项桌面断言通过，另有 4 项安装维护检查通过 |
| 同模板的较早候选包 | 24 项隔离维护检查通过，包含上述 4 项 |
| 多个开发构建 | 171 个代码标签样本、23 个活动编辑样本、15 项导出内容检查、23 个不同 Rust 用例的通过记录 |

不同构建的结果分开记录。真实中文输入法、跨应用剪贴板、Word 客户端的逐页排版和异常断电恢复仍需专项验证。自动保存和版本历史默认关闭，请为重要文稿另做备份。

[如何复现测试](docs/ACCEPTANCE.md) · [逐项记录和失败修正](docs/evidence/README.md) · [原版验收报告](RELEASE-0.4.0.md)

## 从源码构建

准备 Node.js 24、Rust MSVC、Visual Studio 的 C++ 桌面工具、Windows SDK 和 WebView2。首次准备依赖需要联网或已有离线缓存。希望开发版与日常文稿分开时，请在启动前按[独立配置说明](CONTRIBUTING.md#在-windows-x64-上启动)设置开发目录。

```powershell
git clone https://github.com/xuanhungp600-hub/OpenTypora.git
Set-Location OpenTypora
npm ci
npm run desktop
```

要复现当时的发行源码，请在安装依赖前执行 `git switch --detach v0.4.0`。源码目录、运行测试、生成安装包和贡献方式见[开发指南](CONTRIBUTING.md)。

## 版本沿革

[0.4.0 代码、公式与安装维护](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.4.0) · [0.3.0 长文与历史](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.3.0) · [0.2.0 连续写作](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.2.0) · [0.1.0 初版](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.1.0)

[查看更新日志](CHANGELOG.md) · [所有发行文件](https://github.com/xuanhungp600-hub/OpenTypora/releases) · [第三方声明](THIRD-PARTY-NOTICES.txt)
