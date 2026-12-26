# 测试记录与读回图

[验收步骤](../ACCEPTANCE.md) · [0.4.0 原版报告](../../RELEASE-0.4.0.md) · [版本沿革](../../CHANGELOG.md) · [返回首页](../../README.md)

这些资料来自 2026 年 12 月 26 日的 Windows 测试。运行编号按北京时间的「时分秒-毫秒」记录。历史记录里带 `Z` 的时间为 UTC。下表中的 JSON 是从既有报告逐字段抽取的公开副本，保留分组、失败、复测、计数与程序摘要。没有重新执行这些测试。

| 记录 | 可以核对的内容 | 对应检查 |
| --- | --- | --- |
| [desktop.json](desktop.json) | 两次最终包运行，逐项断言名、真假、图形分区、采用哪次结果 | [桌面入口](../../tools/field-040.ps1) · [桌面驱动](../../tests/field-040.mjs) · [文件与图形](../../tests/filing-040.mjs) |
| [maintenance.json](maintenance.json) | 两个不同安装包、维护工具、检查项原名、扩展文件及菜单预演 | [安装维护](../../tools/check-setup.ps1) · [可选集成](../../tools/check-integrations.ps1) |
| [development.json](development.json) | 八次开发运行、语言样本、导出内容、Rust 按用例名分组的结果 | [语言样本](../../tests/languages.mjs) · [导出检查](../../tools/check-exports.py) · [Rust 源码](../../src-tauri/src) |
| [history.json](history.json) | 0.1.0 的首次与复位、0.2.0 的中断与续验、0.3.0 的 11 项结果 | [0.1.0](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.1.0/tests) · [0.2.0](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.2.0/tests) · [0.3.0](https://github.com/xuanhungp600-hub/OpenTypora/tree/v0.3.0/tests) |

为保护使用者，只保留与判定直接相关的字段。排除本机目录、用户资料、窗口内容、正文、个人配置、完整日志、调用栈和注册表标识。图片来自隔离样稿。这里的摘要用于辨认受测程序，原始环境和完整日志没有公开。

## 最终安装包的两次运行

两份 `build.json` 记录了相同的三个 SHA-256。两次均从安装包提取，`extracted` 和 `markerOnly` 均为真。

| 文件 | SHA-256 |
| --- | --- |
| 0.4.0 x64 安装程序 | `c8acb93383df9e166ddc5e0d88241977d63616a868c932b03a2d4d83d7db0004` |
| 安装程序中的主程序 | `3cb927e04d8aa62c679af88bcf85d1a0673db438117114d9a58def0130ce991b` |
| 免安装主程序 | `2a11696f36efae82ad91bb77ec221c34dad4df895873907d72a0b352db942214` |

| 分组 | 213312-959 首轮 | 213405-290 复测 | 计入 |
| --- | --- | --- | ---: |
| `links` | 通过 | 未重跑 | 7 |
| `codeDelta` | 通过 | 未重跑 | 8 |
| `tableKeys` | 通过 | 未重跑 | 4 |
| `lineClipboard` | 通过 | 未重跑 | 5 |
| `fileLinks` | 通过 | 未重跑 | 6 |
| `fileDefaults` | 通过 | 未重跑 | 6 |
| `vectorFiles` | 第一项通过，第二项误报，组内中止 | 十项通过 | 10 |
| `persistence` | 通过 | 未重跑 | 1 |
| **最终采用** | **7 组 37 项** | **1 组 10 项** | **47** |

首轮 `ok` 为 `false`，有 39 条断言记录。其中 37 条属于完整通过的七组，余下两条来自未完成的图形组。汇总时用复测的整组替换这两条。两次运行的页面异常数与警告数均为零。断言失败依然原样保留。

## 公式留白为什么会误报

首轮把图形横向等分成五区，要求每区都有可见像素。编号公式的结果为 `[0, 815, 709, 862, 947]`。下图左侧有一段留白，中间的公式和右侧的编号都完整。

![读回的编号公式，左侧留白，中间为 S 等于 x 加 2，右侧为括号 1](numbered.png)

复核后调整[图形检查](../../tests/filing-040.mjs)，同时核对字形路径、正文区和右端编号。复测得到相同的分区值和 8 条字形路径。行内公式仍要求所有分区都有内容，读回值为 `[442, 273, 483, 276, 413]`。这一判据用于发现曾出现过的只保留第一片段问题。

![完整行内公式 7 加 α 加 1](inline.png)

图形组还读回了下面两张图。流程图检查三个中文节点、连线与颜色，时序图检查参与者与消息文字。PNG、JPEG 另行检查写盘。最后核对标签、源码及原文件。

![中文流程图从起稿经过校对到定稿](flowchart.png)

![时序图中 Alice 发出 Check，Bob 回复 Done](sequence.png)

## 复核统计

下载或克隆 `main` 分支，在仓库根目录用 PowerShell 7 读取下列 JSON 即可。此段只检查公开记录中的分组与计数，不会启动墨栖。

```powershell
$desktop = Get-Content -LiteralPath './docs/evidence/desktop.json' -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
$mapping = $desktop.acceptedRunByGroup
$total = 0
foreach ($name in $mapping.Keys) {
    $set = $desktop.runs[$mapping[$name]].groups[$name]
    if (!$set.passed -or @($set.checks | Where-Object { !$_.ok }).Count) { throw "未通过 $name" }
    $total += $set.checks.Count
}
if ($mapping.Count -ne 8 -or $total -ne 47 -or $total -ne $desktop.acceptedChecks) { throw '桌面计数有误' }
$setup = Get-Content -LiteralPath './docs/evidence/maintenance.json' -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
$dev = Get-Content -LiteralPath './docs/evidence/development.json' -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
[pscustomobject]@{
    Desktop = $total
    FinalSetup = $setup.package.checks.Count
    EarlierSetup = $setup.earlierCandidate.checks.Count
    Labels = $dev.languages.preview.Count
    Active = $dev.languages.activeTokens.Count
    Exports = $dev.exports.checks.Count
    RustNames = $dev.rustByName.Count
}
```

输出各列依次应为 `47`、`4`、`24`、`171`、`23`、`15`、`23`。这些列有不同的统计对象和构建来源，不能相加为一个总通过数。

## 其余记录的读法

- **安装维护**　`package` 对应最终包，`earlierCandidate` 对应较早的安装包。两者维护工具摘要相同，安装包摘要不同。最终的四项都出现在较早的 24 项中。`integration.status` 和 `integration.whatIf` 是菜单项数量。扩展验证使用独立配置。
- **开发期**　`runs` 保留每次运行成功组的断言数、失败组名、页面异常和警告计数。`languages.preview` 记录输入标签和高亮标记数，未知标签 `customunknown` 预期为零。`activeTokens` 来自另一组真实编辑样本。`exports.checks` 记录输出结构、页数、图片或回读指标。`warning` 为真表示读取器发出了警告。
- **Rust**　`rustByName` 以完整测试名为键。同名多次出现保留各条结果。`available_pandoc_formats` 先失败，在后续记录中通过。不能凭最后一条通过推断每一版都跑过全部测试。
- **旧版**　0.1.0 的 `failed` 保留最初复位失败。0.2.0 第一次的 `ok` 为假，第二次只记录后续检查。0.3.0 的 `history` 说明历史入口检查通过，异常断电恢复没有对应结果。

更多测试步骤、手工检查建议及未覆盖场景见[验收方法和结论](../ACCEPTANCE.md)。
