'use strict'
const vscode = require('vscode')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { installedEditor, localEditor } = require('./lookup')

async function open(uri) {
  if (process.platform !== 'win32' || !vscode.workspace.isTrusted) return
  const editor = vscode.window.activeTextEditor
  if (!(uri instanceof vscode.Uri)) uri = editor?.document.uri
  if (
    !uri ||
    uri.scheme !== 'file' ||
    !/\.(md|markdown|mdown|mkd|mkdn|mdwn|mdtxt|mtext|mdx|qmd|rmd|txt)$/i.test(uri.fsPath) ||
    !path.isAbsolute(uri.fsPath) ||
    uri.fsPath.startsWith('\\\\')
  ) {
    return vscode.window.showWarningMessage('请先打开或保存本地 Markdown 或文本文件。')
  }
  // Never trust workspace-supplied executables or send text via the shell.
  const explicit = vscode.workspace.getConfiguration('inkfold').inspect('executable')?.globalValue
  const exe = explicit || (await installedEditor())
  if (!localEditor(exe)) {
    const action = await vscode.window.showErrorMessage(
      '找不到墨栖。请设置本机 InkFold.exe 路径。',
      '打开设置',
    )
    if (action) await vscode.commands.executeCommand('workbench.action.openSettings', 'inkfold.executable')
    return
  }
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
  if (doc?.isDirty) {
    const choice = await vscode.window.showWarningMessage(
      '此文件有未保存的更改。墨栖将读取磁盘上的文件。',
      '保存并打开',
      '仅打开磁盘版本',
    )
    if (!choice || (choice === '保存并打开' && !(await doc.save()))) return
  }
  const cursor = doc && editor?.document === doc ? editor.selection.active : undefined
  const args = cursor
    ? ['--goto', uri.fsPath + ':' + (cursor.line + 1) + ':' + (cursor.character + 1)]
    : [uri.fsPath]
  const child = spawn(exe, args, {
    cwd: path.dirname(exe),
    shell: false,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.once('error', (err) => vscode.window.showErrorMessage('无法启动墨栖。' + err.message))
  child.unref()
}
exports.activate = (context) => {
  context.subscriptions.push(
    vscode.commands.registerCommand('inkfold.open', (uri) =>
      open(uri).catch((e) => vscode.window.showErrorMessage(String(e))),
    ),
  )
}
