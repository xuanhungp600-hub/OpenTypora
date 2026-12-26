# 参与墨栖开发

[首页](README.md) · [版本沿革](CHANGELOG.md) · [主题与插件](docs/EXTENDING.md) · [复现验收](docs/ACCEPTANCE.md)

欢迎改进中文写作、代码编辑、导入导出和 Windows 体验。如果只需要改变颜色、按键或处理一段文字，可以先试试[扩展指南](docs/EXTENDING.md)。想修复一个问题，先用一份可公开的小文稿说明怎样触发它。

## 在 Windows x64 上启动

0.4.0 发行构建记录使用 Node.js 24.16.0、Rust 1.101.0 MSVC、Tauri CLI 2.13.1 和 NSIS 3.13。它们是当时的环境记录。请准备 Git、Node.js 24 与 npm、Rust MSVC、Visual Studio 的「使用 C++ 的桌面开发」和 Windows SDK、[WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)。以下命令在 PowerShell 7 中运行。

```powershell
git clone https://github.com/xuanhungp600-hub/OpenTypora.git
Set-Location OpenTypora
git switch -c fix/writing
npm ci
```

要复现某个发行版本，先在单独目录克隆，将上面的建分支命令换成 `git switch --detach v0.4.0`。也可以解压[原版源码 ZIP](https://github.com/xuanhungp600-hub/OpenTypora/releases/download/v0.4.0/InkFold-0.4.0-source.zip)，在含 `package.json` 的目录开始执行 `npm ci`。标签的 README 是该版随包手册，`main` 还包含公开介绍、截图和补充验收材料。

开发运行会打开桌面程序。建议先保存并关闭已有实例，使用专门的开发配置。在新 PowerShell 窗口的仓库根目录运行以下命令。重新使用同一目录会沿用开发时的配置，换一个目录名即可从空白配置开始。

```powershell
$profileRoot = [IO.Directory]::CreateDirectory((Join-Path $PWD.Path 'output/dev-profile')).FullName
$env:INKFOLD_HOME = $profileRoot
$env:WEBVIEW2_USER_DATA_FOLDER = [IO.Directory]::CreateDirectory((Join-Path $profileRoot 'WebView2')).FullName
npm run desktop
```

Tauri 会启动 Vite，默认使用本机 1420 端口。`npm run dev` 只运行前端，适合调整样式。文件对话框、本机读写、系统窗口和 PDF 导出需要桌面宿主。开发配置中也可能含有文稿明文，请勿提交。

## 从哪里开始改

| 想改的行为 | 可以先看的文件 |
| --- | --- |
| 菜单、命令、窗口、标签和快捷键 | [main.ts](src/main.ts) · [config.ts](src/config.ts) · [documents.ts](src/documents.ts) |
| 光标附近的 Markdown、回车及选择 | [editor.ts](src/editor.ts) · [editor-live.ts](src/editor-live.ts) · [writing-input.ts](src/writing-input.ts) · [editor-actions.ts](src/editor-actions.ts) |
| 代码块和表格 | [code-tools.ts](src/code-tools.ts) · [code-languages.ts](src/code-languages.ts) · [editor-table.ts](src/editor-table.ts) · [tabular.ts](src/tabular.ts) |
| 预览、公式、图表、导出 | [render.ts](src/render.ts) · [equations.ts](src/equations.ts) · [vector.ts](src/vector.ts) · [export.ts](src/export.ts) · [export-word.ts](src/export-word.ts) |
| 数据交换与原生文件操作 | [bridge.ts](src/bridge.ts) · [Rust 入口](src-tauri/src/main.rs) · [文件与恢复](src-tauri/src/storage.rs) · [分模块实现](src-tauri/src/storage) |
| 桌面打包、安装和可选集成 | [Tauri 配置](src-tauri/tauri.conf.json) · [安装模板](src-tauri/installer/inkfold.nsi) · [维护工具](src-tauri/installer) · [集成目录](integrations) |

写作和源码视图共享 Markdown 文本。改编辑行为时，请在视图间来回切换，核对原始字符、选区和撤销结果。预览正确仍可能在复制或导出时丢失信息。改本地文件逻辑时，同时考虑磁盘已变化、同名文件、取消操作和另存副本，避免静默覆盖。

## 按改动范围检查

```powershell
npm run build
cargo test --release --manifest-path src-tauri/Cargo.toml
```

- `npm run build` 运行 TypeScript 检查和 Vite 构建。`npm test` 对应上面的 Rust 测试命令。Windows 缺少桌面工具或 SDK 时，先处理编译器报告的第一个错误。
- Pandoc 属于可选转换器。若找不到它，`available_pandoc_formats` 会提前返回。核对转换器时请先确认 `pandoc --version`，并使用 `cargo test --release --manifest-path src-tauri/Cargo.toml available_pandoc_formats -- --nocapture` 阅读实际输出。
- 改 UI 时，使用[示例文章](examples/代码与写作对照.md)的副本。改安装、导出或窗口行为时，按[验收指南](docs/ACCEPTANCE.md)选择对应的隔离检查。不要将历史脚本直接指向自己的日常写作窗口。
- 仅修文档时，检查链接、中文排版、命令、版本、文件名和校验值即可。报告失败时保留触发条件和修正过程。

## 制作本地发行包

请使用独立干净的工作目录。首次获取 npm、Cargo 依赖及 NSIS 工具可能需要联网。日常使用已安装的墨栖无需这些开发工具。以下步骤适用于 0.4.0 标签，先完成 `npm ci` 和上面的编译检查。

```powershell
cargo fetch --locked --manifest-path src-tauri/Cargo.toml
cargo fetch --locked --manifest-path src-tauri/installer/Cargo.toml
node tools/notices.mjs
node tools/build-vsix.mjs
npm run bundle
```

1. [声明生成器](tools/notices.mjs)读取已安装的 npm 包和本地 Cargo 源码，**会重新写入** `THIRD-PARTY-NOTICES.txt`。请核对未展开条目、缺失正文及许可证变动。原版报告已列出当时的[清单边界](RELEASE-0.4.0.md#复现校验与回退)。
2. [VSIX 脚本](tools/build-vsix.mjs)生成 `output/integrations/InkFold-0.4.0.vsix`。`npm run bundle` 自动执行 `prebundle`，依据安装工具的 Cargo 锁文件构建维护程序，再运行 Tauri、前端生产构建及 NSIS。请保留默认的 `src-tauri/target` 输出位置。
3. 主程序在 `src-tauri/target/release/inkfold.exe`，安装程序在 `src-tauri/target/release/bundle/nsis/`。完成所需的[桌面和安装维护检查](docs/ACCEPTANCE.md#从源码复现)后，运行下面的归档命令。

```powershell
pwsh -NoProfile -File tools/release.ps1
```

[归档脚本](tools/release.ps1)核对版本与文件，按清单生成源码包、SHA-256 表和 Windows 整包，再按字节读回。`output/versions/0.4.0/` 保存独立归档，重复制作使用带时间后缀的目录。`output/release/` 更新常用副本，`output/packages/` 保存整包及其独立摘要。脚本只生成本地文件。请勿直接把整个 `output` 目录上传。

**如何复现历史资料**　安装程序和归档脚本随包放入根 README。0.4.0 的脚本只收录指定源码路径，后加的 `docs/` 不会自动随包分发。要得到当时的文档布局，请从对应标签构建。工具链、依赖缓存、编译路径和压缩时间都可能影响输出摘要。核实原版文件时，请用该版本的 [Release 附件](https://github.com/xuanhungp600-hub/OpenTypora/releases)和校验表。

## 提交问题与改进

1. 在 [Issues](https://github.com/xuanhungp600-hub/OpenTypora/issues) 查找已有问题。报告时写明墨栖版本、安装方式、Windows 环境、编辑模式、最短操作、预期和实际结果。排版问题请附可公开的最小 Markdown，而非整篇私人文档。
2. Fork 仓库，在独立分支中修改。新增依赖时说明用途、许可证和离线影响。保留相应锁文件。版本升级涉及根 `package.json`、Tauri 配置、两个 Cargo 清单以及 VS Code 扩展清单。
3. 提交 Pull Request 时说明变更原因、验证范围与尚未验证的部分。贴图前检查窗口标题、文件树、账户名和路径。请勿提交草稿、恢复文件、WebView2 配置、密钥、构建缓存或第三方专有资源。
4. 贡献应为自己有权提供的内容，项目自有代码与文档按 [MIT](LICENSE) 分发。首页的免费分享倡议不改变许可证。
