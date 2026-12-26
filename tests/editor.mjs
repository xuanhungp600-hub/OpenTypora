import assert from 'node:assert/strict'

/** Exercise a disposable tab in the running WebView2 app using Playwright.
 *  The caller supplies a clean preference profile and handles final dismissal. */
export async function exerciseEditor(page) {
  const active = '#pages > section:not([hidden]) .cm-editor'
  const editor = page.locator(active)
  const content = editor.locator('.cm-content')
  const live = page.locator(active + '.if-live')
  const source = page.locator(active + '.if-source')
  const grid = live.locator('.if-grid')
  const cell = live.locator('input.if-cell')
  const find = editor.locator('.cm-search')
  const show = (locator) => locator.waitFor({ state: 'visible', timeout: 5000 })
  const shortcut = async (key) => {
    await content.focus()
    await page.keyboard.press('Control+' + key)
  }

  await page.keyboard.press('Control+n')
  await show(live.locator('.cm-placeholder'))
  await content.focus()
  await page.keyboard.insertText('# 本地编辑')
  await show(live.locator('.if-h1').filter({ hasText: '本地编辑' }))
  await shortcut('z')
  await show(live.locator('.cm-placeholder'))
  await shortcut('y')
  await show(live.locator('.if-h1').filter({ hasText: '本地编辑' }))

  await shortcut('/')
  await show(source.locator('.cm-lineNumbers'))
  assert.match(await content.innerText(), /# 本地编辑/)
  await shortcut('End')
  for (const line of [
    '',
    '**青墨** 与 $a^2$，青墨',
    '',
    '| 项目 | 数量 |',
    '| --- | --- |',
    '| 纸张 | 2 |',
    '',
    '- [ ] 核对成稿',
  ]) {
    await page.keyboard.press('Enter')
    if (line) await page.keyboard.insertText(line)
  }
  await shortcut('/')
  await show(live.locator('.if-strong').filter({ hasText: '青墨' }))
  await show(live.locator('.katex'))
  await show(grid.locator('tbody td').filter({ hasText: '纸张' }))
  assert.equal(await grid.locator('tbody tr').count(), 1)

  await grid.locator('tbody td').first().click()
  await show(cell)
  await cell.fill('宣纸')
  await cell.press('Tab')
  await show(cell)
  assert.equal(await cell.inputValue(), '2')
  await cell.fill('12')
  await cell.blur()
  await show(grid.locator('td').filter({ hasText: '宣纸' }))
  await grid.locator('tbody td').last().hover()
  await grid.locator('[data-action="add-row"]').click()
  await show(grid.locator('tbody tr').nth(1))
  await show(cell)
  await cell.blur()
  assert.equal(await grid.locator('tbody tr').count(), 2)

  const task = live.locator('input.if-task')
  assert.equal(await task.isChecked(), false)
  await task.click()
  await show(live.locator('input.if-task:checked'))

  await shortcut('f')
  const query = find.locator('input[name="search"]')
  const replace = find.locator('input[name="replace"]')
  await show(query)
  await query.fill('青墨')
  await query.press('Tab')
  await replace.fill('松烟')
  await replace.press('Tab')
  await find.locator('button[name="replaceAll"]').click()
  await show(live.locator('.if-strong').filter({ hasText: '松烟' }))
  await find.locator('button[name="close"]').click()

  // Verify source text, so a transient widget-only change cannot pass.
  await shortcut('/')
  await show(source)
  const markdown = await content.innerText()
  assert.equal(markdown.match(/松烟/g)?.length, 2)
  assert.doesNotMatch(markdown, /青墨/)
  assert.match(markdown, /\*\*松烟\*\* 与 \$a\^2\$/)
  assert.match(markdown, /\|\s*宣纸\s*\|\s*12\s*\|/)
  assert.match(markdown, /- \[x\] 核对成稿/)
  await shortcut('/')
  await show(live.locator('.if-grid tbody tr').nth(1))
  return { undoRedo: true, source: true, inlineMath: true, task: true, tableRows: 2, replacements: 2 }
}
