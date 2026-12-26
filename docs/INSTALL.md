# 安装、升级与卸载墨栖 0.4.0

[首页](../README.md) · [使用手册](USER-GUIDE.md) · [所有发行版](https://github.com/xuanhungp600-hub/OpenTypora/releases) · [测试方法](ACCEPTANCE.md)

## 下载前

墨栖 0.4.0 提供 Windows 10 / 11 x64 程序。安装版与免安装版使用同一套编辑功能，都需要 **Microsoft Edge WebView2 Runtime**。此版安装程序跳过运行时下载。

- 联网电脑缺少运行时时，可在 [Microsoft 官方下载页](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) 选择 Evergreen Bootstrapper。
- 给离线电脑安装时，先在联网电脑下载 **Evergreen Standalone Installer / x64**，和墨栖一起带到目标电脑。先装运行时，再启动墨栖。[微软的运行时分发说明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)介绍了两种安装方式。
- 正文编辑、公式、本地图表和 13 类内置导出都能离线运行。无需预装 Office、Pandoc、Rust 或 Node.js。文档的联网图片、用户主动配置的上传和外部服务另计。

| 要做的事 | 下载哪个文件 |
| --- | --- |
| 安装、升级、修复、移到另一目录或卸载 | [InkFold-0.4.0-x64-setup.exe](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-x64-setup.exe) |
| 直接试用或使用独立配置 | [InkFold.exe](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold.exe) |
| 保存一套可离线查阅的安装文件、示例和源码 | [InkFold-0.4.0-Windows-x64.zip](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip) |
| 自行编译 | [InkFold-0.4.0-source.zip](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-source.zip) |

## 核对下载

发行 EXE 没有商业代码签名。请从[项目发行页](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.4.0)获取文件。在下载目录打开 PowerShell，按实际下载的文件选一行执行。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\InkFold-0.4.0-x64-setup.exe'
Get-FileHash -Algorithm SHA256 -LiteralPath '.\InkFold.exe'
Get-FileHash -Algorithm SHA256 -LiteralPath '.\InkFold-0.4.0-Windows-x64.zip'
Get-FileHash -Algorithm SHA256 -LiteralPath '.\InkFold-0.4.0-source.zip'
```

| 文件 | SHA-256 |
| --- | --- |
| 安装包 | `c8acb93383df9e166ddc5e0d88241977d63616a868c932b03a2d4d83d7db0004` |
| 免安装 EXE | `2a11696f36efae82ad91bb77ec221c34dad4df895873907d72a0b352db942214` |
| Windows 完整 ZIP | `832fe4a04a3d33c2b3cfe1c2cf73ccb593c402a2bc7d7c87e9175d11b1949fe7` |
| 发行源码 ZIP | `97e3e6f612fe8846bf7e0a15c01fbe68eba15e3e2a1583d67c7ca355e5489a54` |

大小写不影响摘要。若不一致，请停止运行并重新获取原文件。哈希用于检查字节是否相符，不能替代发行者身份签名。安装后的主程序带有 Tauri 安装类型标记，与免安装 EXE 的哈希不同，具体核对方法见[验收报告](../RELEASE-0.4.0.md)。

## 安装版

1. 保存文稿，退出墨栖和使用默认配置的免安装实例。双击 `InkFold-0.4.0-x64-setup.exe`。
2. 在向导中选择安装位置。可直接输入路径或点击「浏览」，例如 `D:\应用\墨栖`。按当前账户安装，选择有写权限的本地独立空目录。
3. 支持中文与空格。完整路径最长 205 个 UTF-16 单元。不要选盘符根目录、联接、资料目录或嵌套的安装目录。想用资源管理器菜单时，请避开含百分号的路径。
4. 核对位置，按需勾选桌面快捷方式和右键菜单。安装程序不会更改默认文件关联。
5. 启动墨栖，用 `Ctrl+N` 和 `Ctrl+S` 新建并保存一篇笔记。请把文章和附件放入自己的文档文件夹。

## 免安装版

将 `InkFold.exe` 放在希望长期使用的位置，双击即可。**默认会与安装版共用偏好、草稿和最近记录**。把程序复制到 U 盘只会带走程序文件。

希望单独试写时，在 EXE 所在文件夹打开一个新的 PowerShell 窗口。以下命令将在可写位置建立一个名为 `试写配置` 的目录，环境变量只在这个窗口和由它启动的子进程中生效。

```powershell
$folder = Join-Path $PWD.Path '试写配置'
$env:INKFOLD_HOME = [IO.Directory]::CreateDirectory($folder).FullName
$env:WEBVIEW2_USER_DATA_FOLDER = [IO.Directory]::CreateDirectory((Join-Path $folder 'WebView2')).FullName
& '.\InkFold.exe'
```

以后要继续使用这个配置，请从同一位置再次执行上述命令。直接双击 EXE 将按启动环境选择配置。不同实例请勿共用同一 WebView2 数据目录。独立配置下还有 `InkFoldData`，退出所有相关窗口并核实草稿后再处理。

## 完整交付包

1. 下载 [Windows 完整 ZIP](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip) 和[旁边的校验文件](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-Windows-x64.zip.sha256)。首先核对 ZIP 本身。
2. 解压到一个新的文件夹，再进入 `InkFold-0.4.0`。这里有安装程序、免安装 EXE、原版源码 ZIP、VSIX、右键菜单脚本、说明、许可证、第三方声明、三个示例和校验表。
3. 想完整核对时，在含 `SHA256SUMS.txt` 的这个目录执行以下命令。使用 PowerShell 读取 UTF-8，保留中文示例文件名。

```powershell
$entries = Get-Content -LiteralPath '.\SHA256SUMS.txt' -Encoding UTF8
if ($entries.Count -ne 12) { throw '校验表项数不符' }
$checked = @{}
foreach ($entry in $entries) {
    if ($entry -notmatch '^([a-fA-F0-9]{64})  ((?:examples/)?[^\\/:]+)$') { throw '校验表格式不符' }
    $expected = $Matches[1]
    $name = $Matches[2]
    if ($checked.ContainsKey($name)) { throw "校验表存在重复项 $name" }
    $checked[$name] = $true
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $name -ErrorAction Stop).Hash
    if ($actual -ne $expected) { throw "校验失败 $name" }
    Write-Output "通过 $name"
}
```

选择一种启动方式就够了。安装版建议安装到解压目录之外的新目录。需要源码的读者也可以只下载源码 ZIP。GitHub 的「Source code (zip)」和「Source code (tar.gz)」按标签自动生成，与项目自己制作的压缩包封装不同。

## 从源码安装

按[构建说明](../CONTRIBUTING.md)准备开发环境，解压发行源码或检出 `v0.4.0`，在含 `package.json` 的根目录执行 `npm ci` 和 `npm run bundle`。完成后在 `src-tauri/target/release/bundle/nsis/` 查找安装包，免安装主程序在 `src-tauri/target/release/inkfold.exe`。首次准备依赖可能联网。

## 从 0.3.0 升级与移动目录

1. 先把未保存的草稿另存，备份重要文稿、图片、主题和插件。关闭全部窗口后，可另存默认配置目录 `%LOCALAPPDATA%\org.inkfold.editor`，以及自己明确指定的独立配置目录。会话和历史可能含明文内容，请勿将备份公开。
2. 运行 0.4.0 安装包，选择「更新、修复或更换安装位置」。继续使用原目录即可原位更新。想换位置时选新的可写空目录。无需先进行彻底卸载。
3. 若提示占用，请先退出相应实例再重试。更新后核对原文稿、设置和草稿，确认无误再处理自己的备份。
4. 需要回退时，另存新文稿，退出墨栖，使用 0.4.0 向导选择保留数据卸载，再从 [0.3.0 历史页](https://github.com/xuanhungp600-hub/OpenTypora/releases/tag/v0.3.0) 下载对应程序。旧版对新设置和草稿的兼容性未经完整验证，避免直接让旧版写入唯一的配置副本。

## 可选集成

- **VS Code**　下载 [VSIX](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0.vsix)，在扩展视图的「…」中选择「从 VSIX 安装」。在受信任工作区中右键本地文档，选择「在墨栖中打开」。免安装版可在 VS Code 的 `inkfold.executable` 中填写完整 EXE 路径。[扩展说明](../integrations/vscode/README.md)
- **资源管理器**　可在安装向导勾选。免安装用户可下载[脚本](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-Explorer.ps1)并放在 EXE 旁。请先阅读脚本，按需执行下列命令。Windows 11 可在「显示更多选项」中查找菜单。系统策略不允许运行脚本时可跳过。

```powershell
# 查看已注册的菜单
.\InkFold-Explorer.ps1 -Action Status
# 只预览改动
.\InkFold-Explorer.ps1 -Action Install -Executable "$PWD\InkFold.exe" -WhatIf
```

确认要注册时，单独运行 `.\InkFold-Explorer.ps1 -Action Install -Executable "$PWD\InkFold.exe"`。日后可用 `.\InkFold-Explorer.ps1 -Action Remove` 移除。另装的 VSIX 应从 VS Code 扩展列表卸载。

## 卸载与清理

**先另存草稿。** 如果需要保留主题、插件或历史，请先备份。重新运行 0.4.0 安装程序，根据实际需求选择。

| 选项 | 后果 |
| --- | --- |
| 卸载程序，保留设置、草稿和历史版本 | 清理本次安装所拥有的程序、快捷方式及注册项。需要时可再次运行安装程序清理此前保留的数据。 |
| 彻底卸载，清除当前用户的墨栖数据 | 经确认移除默认数据，包括默认配置的草稿、历史、偏好、插件、主题与缓存。默认免安装版也会受影响。 |
| 退出向导后也删除当前运行的安装包 | 仅在从安装包启动的彻底卸载或清理完成页提供。默认不勾选，需复核路径再确认。文件被占用、替换或权限不足时可能保留。 |

Windows「已安装的应用」中的卸载入口也可选择清除数据，不会删除下载的安装包。未修改的随附文件按清单处理。自行保存的文稿、图片、改过的示例、其他副本、整包 ZIP、独立配置、单独安装的扩展和系统共享运行时不会随默认卸载一起删除。安装目录中有用户文件时，目录会保留。

## 常见问题

| 遇到的情况 | 先检查 |
| --- | --- |
| 双击后没有进入编辑器 | 核对 x64 系统及 WebView2 Runtime，并查看是否已将请求转交现有窗口。 |
| 目录无法选择 | 换一个可写、独立的本地空目录，检查路径长度、联接、占用和资料目录冲突。 |
| 免安装版打开了以前的标签 | 默认共享配置。需要分开时按上面的独立配置方法启动。 |
| 下载到的是一堆代码 | 进入 [Releases](https://github.com/xuanhungp600-hub/OpenTypora/releases/latest)，选择带 `x64-setup.exe` 的附件或 `InkFold.exe`。 |
| Word 与预览的分页不同 | Word 会按字体和页面环境重新排版。固定版面优先检查 PDF，需要后续编辑则使用 DOCX。 |
