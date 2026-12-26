/** One short editing pass on the packaged frontend. Serve dist from disk to a
 *  disposable Edge profile, with no desktop permissions or access to drafts. */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const resume = process.argv.includes('--resume')
const out = 'output/playwright/writing-0.3' + (resume ? '-resume' : '')
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1200, height: 820 } })
const log = { checks: [], errors: [] }
page.setDefaultTimeout(3200)
page.on('pageerror', (e) => log.errors.push(String(e)))
await page.route('**/*', async (route) => {
  const u = new URL(route.request().url())
  if (u.origin !== 'http://localhost' || !/^\/(?:assets\/[-a-zA-Z0-9._]+)?$/.test(u.pathname))
    return route.abort()
  return route.fulfill({
    path: path.resolve('dist', u.pathname === '/' ? 'index.html' : u.pathname.slice(1)),
  })
})
const key = (k) => page.keyboard.press(k)
const type = (t) => page.keyboard.insertText(t)
const active = page.locator('#pages > section:not([hidden]) .cm-editor')
const screenshot = (name) => page.screenshot({ path: out + '/' + name + '.png' })
try {
  await page.goto('http://localhost/')
  await page.locator('#tabs .tab').first().waitFor()
  await key('Control+n')
  await active.locator('.cm-placeholder').waitFor()
  await type('# 纸上花园')
  await key('Enter')
  await type('第一段')
  await key('Shift+Enter')
  await type('下一行')
  await key('Enter')
  await key('Control+u')
  await type('划线')
  await key('Control+u')
  await type('正文')
  await key('Enter')
  if (!resume) {
    await type('|章节|进度|')
    await key('Enter')
    const cell = page.locator('.if-cell')
    await cell.waitFor()
    await cell.fill('序言')
    await cell.press('Control+Enter')
    await cell.waitFor()
    await cell.fill('正文')
    await cell.press('Escape')
    assert.equal(await active.locator('.if-grid tbody tr').count(), 2)
    log.checks.push('表头回车、单元格输入、Ctrl+Enter 增行、Esc 返回正文')
    await type('$$')
    await key('Enter')
    await type('x^2')
    await page.locator('.if-math-preview .katex').first().waitFor()
    await key('Control+Enter')
    await type('在这里继续写。')
    await active.locator('.if-block .katex').first().waitFor()
    log.checks.push('公式块补齐、浮动预览与 Ctrl+Enter 退出')
  } else {
    await type('在这里继续写。')
  }
  await key('F8')
  await key('F9')
  await page.locator('body.focus.typewriter #pages > section:not([hidden]) .if-lit').first().waitFor()
  await page.waitForTimeout(260)
  const position = await active.locator('.if-lit').last().boundingBox()
  assert.ok(position && Math.abs(position.y + position.height / 2 - 410) < 55, JSON.stringify(position))
  await screenshot('focus')
  log.checks.push('F8 专注、F9 当前行居中')
  await key('F9')
  await key('F8')
  await key('Control+Home')
  await key('Control+/')
  await active.locator('.cm-lineNumbers').waitFor()
  const source = (await active.locator('.cm-content .cm-line').allTextContents()).join('\n')
  assert.ok(source.includes('# 纸上花园\n\n第一段  \n下一行\n\n<u>划线</u>正文'), source)
  if (!resume) {
    assert.match(source, /\|\s*序言\s*\|/)
    assert.match(source, /\|\s*正文\s*\|/)
    assert.ok(source.includes('$$\nx^2\n$$\n\n在这里继续写。'), source)
  }
  log.checks.push('回车分段、Shift+Enter 换行、Ctrl+U 退出及源码一致性')
  await key('Control+/')
  await key('Control+p')
  await page.locator('dialog[open] #commands.quick').waitFor()
  await key('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  log.checks.push('Ctrl+P 快速打开')
  await screenshot('writing')
  assert.deepEqual(log.errors, [])
  log.ok = true
} catch (error) {
  log.ok = false
  log.errors.push(String(error))
  await screenshot('diagnostic')
  process.exitCode = 1
} finally {
  console.log(log)
  await writeFile(out + '/result.json', JSON.stringify(log, null, 2))
  await browser.close()
}
