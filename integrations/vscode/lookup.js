'use strict'
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

function localEditor(exe) {
  if (
    typeof exe !== 'string' ||
    !/^[a-z]:\\/i.test(exe) ||
    /[\x00-\x1f"<>|:*?]/.test(exe.slice(2)) ||
    !/^inkfold\.exe$/i.test(path.basename(exe))
  ) return false
  try {
    return fs.statSync(exe, { throwIfNoEntry: false })?.isFile() || false
  } catch {
    return false
  }
}

async function installedEditor() {
  // The command is constant. No file name, workspace content or user setting
  // ever enters PowerShell. UTF-8 preserves non-ASCII folders on all locales.
  const system = process.env.SystemRoot
  if (system && /^[a-z]:\\/i.test(system)) {
    try {
      const probe = path.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      const lookup =
        '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);' +
        "$key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\InkFold contributors\\InkFold');" +
        "if($key){[Console]::Write([string]$key.GetValue('',''))}"
      const { stdout } = await promisify(execFile)(
        probe, ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', lookup],
        { windowsHide: true, shell: false, timeout: 4000, maxBuffer: 4096, encoding: 'utf8' },
      )
      if (/^[a-z]:\\/i.test(stdout)) {
        const candidate = path.join(stdout, 'inkfold.exe')
        if (localEditor(candidate)) return candidate
      }
    } catch {
      // Local policy can disable PowerShell. Default and manual paths still work.
    }
  }
  return process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'InkFold', 'inkfold.exe')
}

module.exports = { installedEditor, localEditor }
