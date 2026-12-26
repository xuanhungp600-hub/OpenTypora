// Run with a disposable WebView2 profile, copied test article and guide-only session.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
const base = path.resolve(process.argv[2]),
  pid = process.argv[3],
  work = path.join(base, 'article')
const port = Number(
  fs.readFileSync(path.join(base, 'profile/EBWebView/DevToolsActivePort'), 'utf8').split('\n')[0],
)
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
const page = browser
  .contexts()[0]
  .pages()
  .find((p) => p.url().startsWith('http://tauri.localhost/'))
page.setDefaultTimeout(3600)
const el = (s) => page.locator(s),
  click = (s) => el(s).click(),
  key = (k) => page.keyboard.press(k),
  type = (t) => page.keyboard.insertText(t)
const active = el('#pages > section:not([hidden]) .cm-editor')
const log = {}
const check = (n, v) => {
  log[n] = v
  console.log(n, v)
  if (!v) process.exitCode = 1
}
page.on('pageerror', (e) => check(String(e), false))
const photo = (n) => page.screenshot({ path: path.join(base, n + '.png') })
try {
  await el('.selected[title$="阅读.md"]').waitFor()
  if ((await el('.tab').count()) !== 2) throw Error('expected isolated sample')
  await key('Control+Home')
  await key('Control+Shift+r')
  await el('#preview .diagram img').waitFor({ timeout: 9000 })
  check('preview breaks', (await el('#preview p').filter({ hasText: '第一站' }).locator('br').count()) === 1)
  await el('#preview a').filter({ hasText: '通勤记录' }).click()
  await click('#modes [data-cmd=edit]')
  await pause(180)
  check('anchor', /^行 17，/.test(await el('#position').innerText()))
  await key('Control+h')
  await active.locator('.cm-search').waitFor()
  for (const kind of ['pdf', 'docx', 'html']) {
    const file = path.join(work, 'output.' + kind)
    if (fs.existsSync(file)) throw Error('not a fresh export folder')
    await click('#actions [data-menu="导出"]')
    if (kind === 'pdf') await photo('overlay')
    await click('#popup [data-cmd=' + kind + ']')
    await pause(350)
    execFileSync(
      'pwsh.exe',
      ['-NoProfile', '-File', 'tests/dialog.ps1', pid, '导出 ' + kind.toUpperCase(), file],
      { timeout: 15000, windowsHide: true },
    )
    for (let i = 0; i < 130 && !fs.existsSync(file); i++) await pause(100)
    check(kind, fs.statSync(file).size > 1024)
    await pause(160)
  }
  await active.locator('.cm-search button[name=close]').click()
  await key('Control+End')
  await pause(180)
  check('notes', (await active.locator('sup.if-note').count()) > 0)
  await photo('notes')
  await click('#sideFoot [data-cmd=settings]')
  await el('[data-toggle=revisions]').check()
  await click('.dismiss')
  await active.locator('.cm-content').focus()
  await key('Control+End')
  await key('Enter')
  await type('- 明天带什么')
  await key('Enter')
  await key('Tab')
  await type('书')
  await key('Enter')
  await type('纸')
  await key('End')
  await key('Enter')
  await key('Shift+Tab')
  await type('不用带打卡表')
  await key('Enter')
  await key('Enter')
  await type('第一行')
  await key('Shift+Enter')
  await type('第二行')
  await key('Enter')
  await type('|日期|早程|晚程|')
  await key('Enter')
  const cell = el('input.if-cell')
  await cell.fill('周二')
  await cell.press('Tab')
  await cell.fill('10')
  await cell.press('Tab')
  await cell.fill('5')
  await cell.press('Control+Enter')
  check('column', (await cell.getAttribute('aria-label')) === '表格第 3 行第 1 列')
  await cell.fill('周三')
  await photo('writing')
  await cell.press('Escape')
  await key('Control+s')
  await pause(500)
  const md = fs.readFileSync(path.join(work, '把通勤时间还给阅读.md'), 'utf8').replaceAll('\r', '')
  console.log(md.slice(-172))
  check('list', md.includes('- 明天带什么\n  - 书\n  - 纸\n- 不用带打卡表\n\n第一行'))
  check('hard break', md.includes('第一行  \n第二行'))
  check('table saved', md.includes('| 周三 |  |  |'))
  await click('#menus [data-menu=文件]')
  await click('#popup [data-cmd=versions]')
  check('history', (await el('#revisionText').innerText()).includes('第一站'))
  await click('.dismiss')
} catch (e) {
  console.log(String(e))
  check('interrupted', false)
  await photo('error').catch(() => {})
} finally {
  fs.writeFileSync(path.join(base, 'result.json'), JSON.stringify(log, null, 2))
  if (await el('dialog[open]').count()) await key('Escape')
  if ((await page.title()).includes('阅读.md') && (await el('.tab').count()) === 2) {
    await active.locator('.cm-content').focus()
    await key('Control+w')
    await pause(200)
    if (await el('dialog[open] [value=discard]').count()) await click('dialog [value=discard]')
    await click('#panels [data-cmd=files]')
    if (await el('#sideBody [data-cmd=detach]').count()) await click('#sideBody [data-cmd=detach]')
    await click('#panels [data-cmd=outline]')
  }
  if ((await el('.tab').count()) === 1 && (await page.title()).includes('使用指南'))
    await click('#frame [data-cmd=quit]').catch(() => {})
  await browser.close()
}
