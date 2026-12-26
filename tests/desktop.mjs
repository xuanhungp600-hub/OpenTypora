/** Run against an isolated, installed InkFold process using the local WebView2 CDP port.
 *  tests/dialog.ps1 interacts only with this process's named dialogs.
 */
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { exerciseEditor } from './editor.mjs'
const base = path.resolve('output/playwright')
const workspace = path.join(base, 'workspace')
const pid = fs.readFileSync(path.join(base, 'pid.txt'), 'utf8').trim()
const port = Number(
  fs.readFileSync(path.join(base, 'test-profile/EBWebView/DevToolsActivePort'), 'utf8').split('\n')[0],
)
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
const page = browser
  .contexts()[0]
  .pages()
  .find((p) => p.url().startsWith('http://tauri.localhost/'))
assert.ok(page)
const report = { time: new Date().toISOString(), passed: {}, failed: {}, errors: [] }
const only = process.argv.slice(2)
const name = '墨栖验收'
page.on('pageerror', (e) => report.errors.push(String(e)))
page.on('console', (msg) => {
  if (msg.type() === 'error') report.errors.push(msg.text().slice(0, 300))
})
page.setDefaultTimeout(5200)
const el = (s) => page.locator(s)
const click = (s) => el(s).click()
const shortcut = (s) => page.keyboard.press('Control+' + s)
const saveReport = () =>
  fs.writeFileSync(
    path.join(base, 'acceptance' + (only.length ? '-' + only.join('-') : '') + '.json'),
    JSON.stringify(report, null, 2),
  )
const photo = async (id) => page.screenshot({ path: path.join(base, id + '.png'), timeout: 5000 })
const wait = async (fn, n = 120) => {
  for (let i = 0; i < n; i++) {
    if (await fn()) return
    await sleep(100)
  }
  throw Error('Timed out; toast: ' + (await el('#toast').textContent()))
}
async function test(id, fn) {
  if (only.length && !only.includes(id)) return
  try {
    report.passed[id] = (await fn()) ?? true
    console.log('PASS', id, report.passed[id])
  } catch (e) {
    report.failed[id] = String(e.stack ?? e).slice(0, 1200)
    console.error('FAIL', id, report.failed[id])
    await photo(id + '-failed').catch(() => {})
    process.exitCode = 1
  }
  saveReport()
}
async function dialog(title, file) {
  await sleep(350)
  execFileSync('pwsh.exe', ['-NoProfile', '-File', 'tests/dialog.ps1', pid, title, path.resolve(file)], {
    timeout: 14000,
    windowsHide: true,
  })
}
const active = '#pages > section:not([hidden]) .cm-editor'
const toggle = async (id) => {
  if (!(await el('#modes [data-cmd="' + id + '"].active').count()))
    await click('#modes [data-cmd="' + id + '"]')
}
const first = async () => {
  await click('.tab[title$="墨栖验收.md"]')
  await toggle('edit')
}
try {
  await el('#modes button').first().waitFor()
  await test('preview', async () => {
    await first()
    await click('#sideBody [data-line]:nth-child(4)')
    await toggle('preview')
    await el('#preview .diagram img').waitFor({ timeout: 10000 })
    await el('#preview img[alt="墨栖"]').waitFor()
    const r = await el('#preview').evaluate((n) => ({
      tables: n.querySelectorAll('table').length,
      formulas: n.querySelectorAll('.katex').length,
      tasks: n.querySelectorAll('input[type=checkbox]').length,
      hljs: n.querySelectorAll('code.hljs span').length,
      images: [...n.querySelectorAll('img')].map((i) => [i.alt, i.naturalWidth, i.naturalHeight]),
      footnotes: n.querySelectorAll('.footnotes li').length,
      headings: n.querySelectorAll('h1,h2').length,
    }))
    await el('#preview .math-display').first().scrollIntoViewIfNeeded()
    await photo('preview')
    assert.ok(
      r.images.length >= 2 &&
        r.images.every((v) => v[1] > 0) &&
        r.formulas >= 2 &&
        r.tables === 1 &&
        r.tasks === 3 &&
        r.hljs > 0 &&
        r.headings === 5,
      JSON.stringify(r),
    )
    return r
  })
  for (const kind of ['html', 'docx', 'pdf']) {
    await test(kind, async () => {
      const out = path.join(workspace, name + '.' + kind)
      assert.ok(!fs.existsSync(out), 'Output already exists; use a clean test folder')
      await click('#actions [data-menu="导出"]')
      await click('#popup [data-cmd=' + kind + ']')
      await dialog('导出 ' + kind.toUpperCase(), out)
      await wait(() => fs.existsSync(out) && fs.statSync(out).size > 128, 180)
      const buffer = fs.readFileSync(out)
      if (kind === 'html') {
        const html = buffer.toString('utf8')
        for (const marker of [
          '欢迎使用墨栖',
          'data:image/svg+xml',
          'data:image/png',
          'base64,',
          '<table',
          'katex',
          'hljs',
        ])
          assert.ok(html.includes(marker), marker)
      } else if (kind === 'docx') {
        assert.equal(buffer.subarray(0, 2).toString(), 'PK')
      } else assert.equal(buffer.subarray(0, 5).toString(), '%PDF-')
      return { bytes: buffer.length }
    })
  }
  await test('navigation', async () => {
    await first()
    await click('#panels [data-cmd=files]')
    await click('#tree [data-path$="第二页.md"]')
    await el('.selected[title$="第二页.md"]').waitFor()
    await el(active + ' .cm-content').focus()
    await shortcut('End')
    await page.keyboard.insertText('，已保存')
    await shortcut('s')
    await wait(() => fs.readFileSync(path.join(workspace, '第二页.md'), 'utf8').endsWith('，已保存'))
    await shortcut('Shift+f')
    await el('#folderQuery').fill('独立中文记录')
    await el('#folderQuery').press('Enter')
    await click('#hits [data-hit="0"]')
    assert.match(await el('#position').innerText(), /行 3/)
    await click('#panels [data-cmd=outline]')
    await click('#sideFoot [data-cmd=night]')
    await photo('night')
    assert.equal(await el('html').getAttribute('data-theme'), 'night')
    await click('#sideFoot [data-cmd=night]')
    await shortcut('w')
    return { files: true, saved: true, folderSearch: true, theme: true }
  })
  await test('plugins', async () => {
    await first()
    await click('#sideFoot [data-cmd=settings]')
    await click('[data-page=theme]')
    await click('#importCSS')
    await dialog('选择可信的 CSS 主题', 'examples/靛青.css')
    await el('[data-skin=custom].chosen').waitFor()
    await click('[data-skin=light]')
    await click('[data-page=keys]')
    await el('[data-key=focus]').focus()
    await page.keyboard.press('F9')
    assert.equal(await el('[data-key=focus]').inputValue(), 'F9')
    await click('#resetKeys')
    await click('[data-page=plugins]')
    await click('#installPlugin')
    await dialog('选择可信的插件文件', 'examples/清理行尾空格.js')
    await el('[data-remove]').first().waitFor()
    await click('.dismiss')
    await shortcut('n')
    await page.keyboard.insertText('空格   ')
    await click('#menus [data-menu=扩展]')
    await click('#popup [data-cmd="plugin.0"]')
    await wait(
      async () =>
        (await el(active + ' .cm-line')
          .first()
          .textContent()) === '空格',
    )
    await shortcut('z')
    assert.equal(
      await el(active + ' .cm-line')
        .first()
        .textContent(),
      '空格   ',
    )
    await shortcut('w')
    await click('dialog [value=discard]')
    return { customTheme: true, hotkey: true, plugin: true, undo: true }
  })
  await test('editor', async () => {
    if (await el('dialog[open]').count()) await click('.dismiss')
    await first()
    return exerciseEditor(page)
  })
  await test('draft', async () => {
    const session = path.join(process.env.LOCALAPPDATA, 'org.inkfold.editor/session.json')
    await wait(() => fs.existsSync(session) && fs.readFileSync(session, 'utf8').includes('松烟'), 35)
    return { snapshot: true }
  })
  await test('reset', async () => {
    if (Object.keys(report.failed).length) return 'Kept open for diagnosis'
    const valid = await el('.tab').allInnerTexts()
    assert.ok(
      valid.every(
        (s) =>
          s.includes('墨栖验收') || s.includes('未命名') || s.includes('使用指南') || s.includes('第二页'),
      ),
    )
    await click('#menus [data-menu=帮助]')
    await click('#popup [data-cmd=help]')
    for (const tab of await el('.tab:not([title="使用指南.md"])')
      .all()
      .then((a) => a.reverse())) {
      await tab.hover()
      await tab.locator('.tabClose').click()
      if (await el('dialog[open]').count()) await click('dialog [value=discard]')
    }
    await click('#panels [data-cmd=files]')
    if (await el('[data-cmd=detach]').count()) await click('[data-cmd=detach]')
    await click('#panels [data-cmd=outline]')
    await toggle('edit')
    await photo('welcome')
    await click('#frame [data-cmd=quit]')
  })
} finally {
  saveReport()
  console.log('Renderer errors:', report.errors)
  await browser.close().catch(() => {})
}
