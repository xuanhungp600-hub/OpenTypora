import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { unzipSync, strFromU8 } from 'fflate'

// These are small, independent samples. Clipboard events stay on the test page.
export async function delivery(ctx) {
  const {
    file,
    page,
    el,
    active,
    content,
    shot,
    check,
    group,
    cmd,
    waitUntil,
    openFile,
    enterMode,
    key,
    type,
    newDoc,
    source,
    settings,
    done,
    option,
    toggle,
    bundle,
    save,
  } = ctx
  const clipboard = () => page.evaluate(() => window.copied.text)
  const selected = () =>
    content.evaluate((node) => {
      const data = new DataTransfer()
      node.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
      return data.getData('text/plain')
    })
  const paste = (text) =>
    content.evaluate((node, value) => {
      const data = new DataTransfer()
      data.setData('text/plain', value)
      data.setData('text/html', '<strong>ignore formatting</strong>')
      return !node.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    }, text)
  await group('wordCounts', async () => {
    await newDoc()
    const sample = '墨栖😀 Ink_Fold a-b\n\n测试'
    await type(sample)
    check(
      'short document status includes the latest edit',
      (await el('#count').innerText()).startsWith('6 字'),
    )
    await key('Control+a')
    await el('#count').click()
    const rows = await el('#modal .ink-info tbody tr').evaluateAll((lines) =>
      lines.map((tr) => Array.from(tr.cells, (cell) => cell.textContent)),
    )
    check(
      'selection and totals agree on words, Unicode, paragraphs and bytes',
      [
        [0, 6],
        [1, 4],
        [2, 2],
        [3, Array.from(sample).length],
        [5, 2],
        [6, 3],
        [7, Buffer.byteLength(sample)],
      ].every(([row, value]) => rows[row][1] === String(value) && rows[row][2] === String(value)),
      rows,
    )
    await done()
  })
  await group('markupCode', async () => {
    const body = async () => (await active.locator('.if-code-body').allTextContents()).join('\n')
    await newDoc()
    await type('```html')
    await key('Enter')
    await type('<p></p>')
    for (let i = 0; i < 4; i++) await key('ArrowLeft')
    await key('Enter')
    await type('文字')
    const original = '<p>\n    文字\n</p>'
    check('paired HTML tags indent and keep the closing line', (await body()) === original, await body())
    await key('Control+a')
    await key('Control+Alt+/')
    check(
      'multi-line HTML uses one comment pair',
      (await body()) === '<!-- ' + original + ' -->',
      await body(),
    )
    await key('Control+Alt+/')
    check('toggle restores the code and the selection', (await selected()) === original, await body())
    await key('ArrowRight')
    await key('Enter')
    await type('<br>')
    await key('Enter')
    await type('下一行')
    check('void elements do not indent the next line', (await body()).endsWith('<br>\n下一行'), await body())
    await newDoc()
    await type('```css')
    await key('Enter')
    await type('  p { color: red; }  ')
    await key('Control+Alt+/')
    check('CSS keeps exterior whitespace', (await body()) === '  /* p { color: red; } */  ', await body())
    await key('Control+z')
    check('undo removes just the comment', (await body()) === '  p { color: red; }  ', await body())
  })
  await group('cards', async () => {
    await newDoc()
    const sample = '  ```python\n  print(42)\n  ```\n\n```txt\n```\n\n保留正文'
    await type(sample)
    await key('Shift+Home')
    const cards = active.locator('.if-code-card')
    const card = cards.first()
    const copy = card.locator('[data-action=copyCode]')
    const language = card.locator('[data-action=codeLanguage]')
    await card.hover()
    await copy.waitFor()
    check(
      'writing view shows the language once',
      await card.locator('pre').evaluate((node) => getComputedStyle(node, '::before').display === 'none'),
    )
    await shot('hover-code')
    await copy.click()
    const copied = await clipboard()
    check(
      'hover copies literal indentation and keeps prose selection',
      copied === '  print(42)' && (await selected()) === '保留正文',
      { copied, selection: await selected() },
    )
    await card.hover()
    await language.click()
    await el('.ink-picker input').fill('rust')
    await key('Enter')
    await card.locator('[data-lang=rust]').waitFor()
    check(
      'hover language change maps the previous selection',
      (await selected()) === '保留正文' && (await cards.count()) === 2,
    )
    await cards.last().hover()
    await cards.last().locator('[data-action=copyCode]').click()
    check(
      'empty block keeps clipboard intact',
      (await clipboard()) === copied && (await el('#toast').innerText()).includes('为空'),
    )
    await cmd('视图', 'readOnly')
    await card.hover()
    check(
      'read-only hides language changes',
      !(await language.isVisible()) && (await content.getAttribute('contenteditable')) === 'false',
    )
    await paste('不要改变文档')
    await card.hover()
    await copy.click()
    check('read-only permits code copy', (await clipboard()) === copied)
    await cmd('视图', 'readOnly')
    const raw = await source()
    check('only the language changed', raw === sample.replace('python', 'rust'), raw)
  })
  await group('innerFences', async () => {
    await newDoc()
    await type('```markdown')
    await key('Enter')
    await type('``')
    await type('`')
    const expanded = await source()
    check(
      'typing third backtick safely grows both outer fences',
      expanded.trimEnd() === '````markdown\n```\n````',
      expanded,
    )
    await content.focus()
    await key('Control+z')
    const undo = await source()
    check('one undo restores both marks and prior text', undo.trimEnd() === '```markdown\n``\n```', undo)
    await newDoc()
    await type('~~~text\nold\n~~~  \n\n尾声')
    await active.locator('.if-code-card pre code').click()
    await key('Control+a')
    check('inner block selected', (await selected()) === 'old')
    const insert = '~~~python\r\nprint(42)\r\n~~~~~'
    check('plain paste handled inside code', await paste(insert))
    const pasted = await source()
    check(
      'wider inner tilde fence, CRLF conversion and trailing spaces',
      pasted === '~~~~~~text\n~~~python\nprint(42)\n~~~~~\n~~~~~~  \n\n尾声',
      pasted,
    )
    await content.focus()
    await key('Control+z')
    check('undo returns exact original outer whitespace', (await source()) === '~~~text\nold\n~~~  \n\n尾声')
    await newDoc()
    await type('```txt\n```\n\n尾声')
    await active.locator('.if-code-card pre').click()
    await type('首行')
    const empty = await source()
    check('typing into empty fence adds one body line', empty === '```txt\n首行\n```\n\n尾声', empty)
  })
  await group('delimiter', async () => {
    const { blockText, inlineCode } = await import('../src/interchange.ts')
    const long = 'x`'.repeat(133000) + '```end'
    const code = blockText(long, 'md')
    check(
      'long selections use safe linear block and inline delimiters',
      code === '`````md\n' + long + '\n`````' && inlineCode(long) === '`````' + long + '`````',
    )
  })
  const profile = async (mode, engine = 'auto', compat = false) => {
    await settings('writing')
    await option('mathEngine', engine)
    await option('equationNumbers', mode)
    await toggle('legacyMath', compat)
    await toggle('mathBreaks', compat)
    await done()
  }
  const root = el('#preview')
  await group('grammar', async () => {
    await newDoc()
    const lines = active.locator('.if-code-body')
    const body = async () => (await lines.allTextContents()).join('\n')
    await type('```structured-text')
    await key('Enter')
    await type('IF Ready THEN')
    await key('Enter')
    await type('Level := 42;')
    const expected = 'IF Ready THEN\n    Level := 42;'
    check(
      'structured text tokens and Enter',
      (await body()) === expected && (await lines.locator('.hljs-keyword').count()) >= 2,
      await body(),
    )
    await key('Control+a')
    await key('Control+Alt+/')
    check('structured text comment', (await body()) === '(* ' + expected + ' *)', await body())
    await key('Control+Alt+/')
    await key('ArrowRight')
    await key('Control+Enter')
    await type('```pseudocode')
    await key('Enter')
    await type('DECLARE Notes : ARRAY[1:5] OF STRING\nOPENFILE "data" FOR READ\nWHILE NOT EOF("data")')
    await key('Enter')
    await type('READFILE "data", Notes[1]')
    const tokens = await lines.locator('.ink-token').allTextContents()
    check(
      'IGCSE keywords, built-ins and indentation',
      ['DECLARE', 'ARRAY', 'STRING', 'OPENFILE', 'EOF', 'READFILE'].every((t) => tokens.includes(t)) &&
        (await body()).includes('\n    READFILE'),
      tokens,
    )
    await enterMode('preview')
    const codes = await root.locator('pre code').evaluateAll((nodes) =>
      nodes.map((n) => ({
        text: n.textContent,
        highlighted: n.querySelectorAll('span.hljs-keyword').length,
      })),
    )
    check(
      'both inactive grammars preserve code',
      codes.length === 2 && codes[0].text.trimEnd() === expected && codes.every((c) => c.highlighted >= 2),
      codes,
    )
    await shot('grammar')
  })
  await group('headingLinks', async () => {
    await enterMode('edit')
    const name = '标题导航.md'
    const sample = [
      '[旧跳转](#ab-1) · [跳到末段](#a---b)',
      '[TOC]',
      '## A–B',
      '## A–B',
      '## A—B',
      '## X—Y',
      '## XY',
      '末行',
    ].join('\n\n')
    fs.writeFileSync(file(name), sample, { flag: 'wx' })
    await openFile(name)
    await enterMode('preview')
    await root.locator('nav.toc a').first().waitFor()
    const links = await root.evaluate((p) => ({
      ids: Array.from(p.querySelectorAll('h2'), (n) => n.id),
      hrefs: Array.from(p.querySelectorAll('nav.toc a'), (n) => n.getAttribute('href')),
      old: p.querySelector('#ab-1')?.closest('h2')?.id,
      xy: p.querySelectorAll('[id="xy"]').length,
    }))
    check(
      'dash mapping, duplicates and canonical IDs win collisions',
      links.ids.join('/') === 'a--b/a--b-1/a---b/x---y/xy' &&
        links.ids.every((id, i) => links.hrefs[i] === '#' + id) &&
        links.old === 'a--b-1' &&
        links.xy === 1,
      links,
    )
    await root.locator('a[href="#ab-1"]').click()
    await enterMode('edit')
    await waitUntil(async () => /行 7，/.test(await el('#position').innerText()))
    check('legacy duplicate target returns to the original source line', true)
    await key('Control+End')
    await active
      .locator('a[href="#a---b"]')
      .filter({ hasText: '跳到末段' })
      .first()
      .click({ modifiers: ['Control'] })
    await waitUntil(async () => /行 9，/.test(await el('#position').innerText()))
    check('canonical writing-mode link', true)
    const dir = await bundle(['html', 'docx'], name, 'heading-exports')
    const html = fs.readFileSync(path.join(dir, '标题导航.html'), 'utf8')
    const xml = strFromU8(unzipSync(fs.readFileSync(path.join(dir, '标题导航.docx')))['word/document.xml'])
    const targets = [...xml.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1])
    const bookmarks = [...xml.matchAll(/<w:bookmarkStart[^>]*w:name="([^"]+)"/g)].map((m) => m[1])
    check(
      'HTML aliases and Word links resolve without rewriting the Markdown',
      ['ab-1', 'a--b-1', 'a---b'].every((id) => html.includes('id="' + id + '"')) &&
        targets.length >= 7 &&
        targets.every((t) => bookmarks.includes(t)) &&
        fs.readFileSync(file(name), 'utf8') === sample,
      { targets, bookmarks },
    )
  })
  await group('tableTools', async () => {
    await newDoc()
    await type('| 名称 | 数量 | 颜色 |\n| --- | :---: | --- |\n| 铅笔 | 1 | 青 |\n| 本子 | 2 | 白 |\n\n尾段')
    const grid = active.locator('.if-grid')
    const input = active.locator('input.if-cell')
    const cell = (r, c) => grid.locator('[data-pos="' + r + '-' + c + '"]')
    const aligned = () =>
      grid.locator('th').evaluateAll((nodes) => nodes.map((n) => n.style.textAlign).join('/'))
    await cell(0, 0).click({ modifiers: ['Control'] })
    await cell(0, 2).click({ modifiers: ['Control'] })
    await grid.locator('[data-action=align]').click()
    await el('#popup [data-align="---:"]').click()
    await input.waitFor()
    check('non-adjacent columns align together', (await aligned()) === 'right/center/right', await aligned())
    await key('Control+z')
    check(
      'undo from the active cell restores all three styles',
      (await aligned()) === 'left/center/left',
      await aligned(),
    )
    await cell(0, 1).click()
    await cell(0, 2).click({ modifiers: ['Shift'] })
    await grid.locator('[data-action=resize]').click()
    check(
      'Shift range preselects only the two requested columns',
      (await el('#alignColumns :checked').count()) === 2 && (await el('#columnAlign').inputValue()) === '',
    )
    await el('#columnAlign').selectOption('---:')
    await shot('align-columns')
    await el('#modal button[value=resize]').click()
    await input.waitFor()
    check('dialog keeps the other columns intact', (await aligned()) === 'left/right/right', await aligned())
    await input.click({ button: 'right' })
    await el('#popup [data-table-op=left]').click()
    await input.waitFor()
    check(
      'insert left from the active cell menu',
      (await grid.locator('th').count()) === 4 && (await cell(0, 3).textContent()) === '颜色',
    )
    await input.click({ button: 'right' })
    await el('#popup [data-table-op=drop-col]').click()
    await input.waitFor()
    await key('Escape')
    const drag = async (handle, destination) => {
      await grid.hover()
      const a = await handle.boundingBox(),
        b = await destination.boundingBox()
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 })
      await page.mouse.up()
    }
    await drag(cell(0, 0).locator('.if-drag-column'), cell(0, 2))
    check(
      'column drag moves header, data and alignment',
      (await cell(0, 2).textContent()) === '名称' &&
        (await cell(1, 2).textContent()) === '铅笔' &&
        (await aligned()) === 'right/right/left',
      await grid.locator('table').innerText(),
    )
    await key('Escape')
    await drag(cell(1, 0).locator('.if-drag-row'), cell(2, 1))
    const raw = await source()
    check(
      'body row drag keeps header and Markdown order',
      raw.includes('| 数量 | 颜色 | 名称 |\n| ---: | ---: | --- |\n| 2 | 白 | 本子 |\n| 1 | 青 | 铅笔 |'),
      raw,
    )
  })
  await group('tabularPaste', async () => {
    await newDoc()
    const pasteText = (field, text) =>
      field.evaluate((node, value) => {
        const data = new DataTransfer()
        data.setData('text/plain', value)
        node.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      }, text)
    const grid = active.locator('.if-grid')
    const sample = '标签\t说明\t数量\r\n"青|白"\t"一行\n二行"\t3\r\n'
    await pasteText(content, sample)
    await grid.locator('td').first().waitFor()
    check(
      'plain TSV paste makes a table with a multiline cell',
      (await grid.locator('td br').count()) === 1 && (await grid.locator('td').count()) === 3,
    )
    await grid.locator('td').first().click()
    const field = active.locator('input.if-cell')
    await pasteText(field, '"记录""A"""\t"新\n内容"\t5\r\n')
    await field.waitFor()
    await field.click({ button: 'right' })
    await el('#popup [data-table-op=copy-row]').click()
    check(
      'quoted TSV round trip in row clipboard',
      (await clipboard()) === '"记录""A"""\t"新\n内容"\t5',
      await clipboard(),
    )
    const text = await source()
    check(
      'multiline data remains on a single Markdown row',
      text.includes('| 记录"A" | 新<br>内容 | 5 |'),
      text,
    )
  })
  const settled = async () => {
    await root.locator('.math-display').first().waitFor()
    await root.locator('.math-pending').first().waitFor({ state: 'detached', timeout: 22000 })
    return root.locator('.math').evaluateAll((nodes) =>
      nodes.map((n) => ({
        tex: n.dataset.tex,
        annotation: n.querySelector('annotation')?.textContent,
        tag: n.dataset.equation,
        to: n.dataset.equationLink,
        line: n.dataset.line,
        failed: n.classList.contains('math-error'),
        missing: n.classList.contains('math-unresolved'),
        engine: n.dataset.engine || 'katex',
        display: n.classList.contains('math-display'),
        visible: n.querySelector('.katex-html')?.textContent || n.querySelector('math mtext')?.textContent,
        image: n.querySelector('img')?.naturalWidth,
        rows: n.querySelectorAll('math mtr,math mlabeledtr').length,
      })),
    )
  }
  await group('mathLayout', async () => {
    await newDoc()
    await profile('none', 'auto', true)
    await key('Control+Shift+1')
    await content.focus()
    await type(
      [
        '# 公式与字形',
        '局部定义 $\\begingroup\\def\\localx{7}\\localx\\endgroup + \\bbalpha + \\mathbb{1}$。',
        '下一式保持独立 $\\localx$。',
        '$$\nx=1\\\\y=2\n$$',
        '$$\n' + 'x+'.repeat(85) + 'y\n$$',
      ].join('\n\n'),
    )
    await key('Control+Shift+r')
    // Read in the same turn as the shortcut, without waiting for rendering or the stats timer.
    const initial = await page.evaluate(() => ({
      preview: !!document.querySelector('#modes [data-cmd=preview].active'),
      heading: document.querySelector('.outlineList [data-line]')?.getAttribute('title'),
    }))
    check(
      'preview immediately includes the last heading in the outline',
      initial.preview && initial.heading === '公式与字形',
      initial,
    )
    const shapes = await settled()
    save('math-layout', shapes)
    const inlineInk = await root
      .locator('.math-inline')
      .first()
      .locator('img')
      .evaluate(async (img) => {
        await img.decode()
        const canvas = document.createElement('canvas')
        const w = (canvas.width = img.naturalWidth)
        const h = (canvas.height = img.naturalHeight)
        const draw = canvas.getContext('2d')
        draw.drawImage(img, 0, 0)
        const pixels = draw.getImageData(0, 0, w, h).data
        const ink = [0, 0, 0, 0, 0]
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (pixels[(y * w + x) * 4 + 3] > 40) ink[Math.floor((5 * x) / w)]++
          }
        return { w, h, ink }
      })
    save('inline-ink', inlineInk)
    check(
      'local macro and blackboard Greek glyphs render offline',
      shapes[0].engine === 'mathjax' &&
        inlineInk.w > 60 &&
        inlineInk.ink.every((n) => n > 3) &&
        shapes[0].tex === shapes[0].annotation &&
        !shapes[0].failed &&
        (await root.locator('.math-inline').first().locator('math').textContent()).includes('α'),
      { inlineInk, shapes },
    )
    check(
      'local definition does not leak into the next formula',
      shapes[1].failed && shapes[1].tex === '\\localx',
      shapes[1],
    )
    const widths = await root
      .locator('.math-display')
      .evaluateAll((nodes) => nodes.map((n) => ({ actual: n.scrollWidth, available: n.clientWidth })))
    check(
      'short equations fit and long equations remain scrollable',
      shapes[2].rows === 2 &&
        widths[0].actual === widths[0].available &&
        widths[1].actual > widths[1].available,
      widths,
    )
    await shot('math-layout')
    await profile('none')
    await enterMode('edit')
  })
  await group('references', async () => {
    await enterMode('edit')
    const name = '公式校核.md'
    const sample = [
      '# 面积推导',
      '',
      '前向引用 $\\eqref{area}$，手工标签 $\\ref{custom}$。',
      '',
      '```text',
      '$$ x \\label{area} $$',
      '```',
      '',
      '$$',
      '\\begin{align}',
      'x &= 2\\notag \\\\',
      'S &= x^2 \\label{area} % \\tag{unused}',
      '\\end{align}',
      '$$',
      '',
      '$$',
      'w=1\\tag{B-2}\\label{custom}',
      '$$',
      '',
      '```math',
      'y=x+1 \\label{next}',
      '```',
      '',
      '后向引用 $\\ref{next}$。',
    ].join('\n')
    fs.writeFileSync(file(name), sample, { flag: 'wx' })
    await openFile(name)
    await profile('ams')
    await enterMode('preview')
    let bits = await settled()
    save('equations-ams', bits)
    const tagged = (xs) =>
      xs
        .filter((x) => x.display)
        .map((x) => x.tag || '-')
        .join('/')
    check(
      'AMS modes skip code, unnumbered rows and ordinary displays',
      tagged(bits) === '1/B-2/-' && bits.filter((b) => b.missing).length === 1 && !bits.some((b) => b.failed),
      bits,
    )
    check(
      'AMS references, manual tags, comments and source annotations',
      bits[0].to === '9' &&
        bits[1].to === '16' &&
        bits.every((b) => b.tex === b.annotation) &&
        bits[2].tex.includes('% \\tag{unused}'),
      bits,
    )
    await profile('all')
    bits = await settled()
    save('equations-all', bits)
    check(
      'manual labels leave numbering intact, math fence gets next number',
      tagged(bits) === '1/B-2/2' && bits.at(-1).to === '20' && bits.every((b) => !b.missing && !b.failed),
      bits,
    )
    const widths = await root
      .locator('.math-display')
      .evaluateAll((nodes) => nodes.map((n) => [n.clientWidth, n.scrollWidth]))
    check(
      'short AMS tags do not create horizontal scrollbars',
      widths.every(([a, b]) => a === b),
      widths,
    )
    await shot('equations')
    await root.locator('[data-equation-link="9"]').click()
    await enterMode('edit')
    await waitUntil(async () => /行 9，/.test(await el('#position').innerText()))
    check('preview reference jumps back to the correct source line', true)
    await key('Control+End')
    await active.locator('[data-equation-link="9"]').first().waitFor()
    check('writing resolves forward references', (await active.locator('[data-equation="1"]').count()) === 1)
    const dir = await bundle(['html', 'htmlPlain', 'docx'], name, 'equation-exports')
    const html = fs.readFileSync(path.join(dir, '公式校核.html'), 'utf8')
    const plain = fs.readFileSync(path.join(dir, '公式校核.plain.html'), 'utf8')
    const label = await page.evaluate((markup) => {
      const node = new DOMParser().parseFromString(markup, 'text/html')
      return node.querySelector('#ink-eq-9 mtable')?.textContent
    }, plain)
    check('standalone MathML includes the actual AMS number', label?.includes('(1)'), label || 'missing')
    const xml = strFromU8(unzipSync(fs.readFileSync(path.join(dir, '公式校核.docx')))['word/document.xml'])
    const targets = [...xml.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1])
    const anchors = [...xml.matchAll(/<w:bookmarkStart[^>]*w:name="([^"]+)"/g)].map((m) => m[1])
    check(
      'HTML and MathML exports contain links and targets',
      [html, plain].every((s) =>
        [9, 16, 20].every(
          (line) => s.includes('href="#ink-eq-' + line + '"') && s.includes('id="ink-eq-' + line + '"'),
        ),
      ),
    )
    check(
      'DOCX equation links resolve to distinct bookmarks',
      new Set(targets).size >= 3 && targets.every((t) => anchors.includes(t)),
      { targets, anchors },
    )
    check('equation processing leaves saved sample unchanged', fs.readFileSync(file(name), 'utf8') === sample)
    for (const ext of ['docx', 'plain.html']) {
      const target = 'equations-' + ext.replace('.', '-') + '.' + ext
      fs.copyFileSync(path.join(dir, '公式校核.' + ext), file(target), fs.constants.COPYFILE_EXCL)
      const nameInTab = path.parse(target).name + '.md'
      const result = spawnSync(ctx.exe, [file(target)], { cwd: ctx.base, windowsHide: true, timeout: 9000 })
      if (result.error) throw result.error
      await el('#tabs .selected[title="' + nameInTab + '"] .unsaved').waitFor({ timeout: 9000 })
      const markdown = await source()
      save('reference-import-' + ext, { markdown })
      check(
        ext + ' reimports plain TeX references without synthetic anchors',
        ['\\eqref{area}', '\\ref{custom}', '\\ref{next}'].every((ref) =>
          markdown.includes('$' + ref + '$'),
        ) && !/\]\(#(?:sec\d+|ink-eq-\d+)\)/.test(markdown),
        markdown,
      )
      await enterMode('edit')
    }
    await ctx.gotoTab(name)
    await enterMode('preview')
    await profile('ams', 'mathjax')
    bits = await settled()
    save('equations-jax', bits)
    const pixels = await root.locator('#ink-eq-9 img').evaluate(async (img) => {
      await img.decode()
      const canvas = document.createElement('canvas')
      const w = (canvas.width = img.naturalWidth)
      const h = (canvas.height = img.naturalHeight)
      const draw = canvas.getContext('2d')
      draw.drawImage(img, 0, 0)
      const data = draw.getImageData(0, 0, w, h).data
      let center = 0,
        right = 0
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 50) continue
        const x = ((i - 3) / 4) % w
        if (x > w * 0.27 && x < w * 0.73) center++
        if (x > w * 0.79) right++
      }
      return { w, h, center, right }
    })
    await shot('equations-jax')
    check(
      'MathJax SVG contains visible content and a separate label',
      pixels.center > 12 && pixels.right > 5 && pixels.w !== 300,
      pixels,
    )
    check(
      'MathJax renders tags and preserves raw TeX',
      bits.every((b) => b.engine === 'mathjax' && b.image > 0 && b.annotation === b.tex) &&
        tagged(bits) === '1/B-2/-',
      bits,
    )
    await profile('none')
    await enterMode('edit')
  })
  await group('legacyMath', async () => {
    await newDoc()
    await profile('none', 'auto', true)
    await type(
      '兼容 $ x + y $。重复引用 $\\ref{dup}$。未定义 $\\ref{none}$。\n\n$$\nx=1\\tag{A}\\label{dup}\n$$\n\n$$\ny=2\\tag{B}\\label{dup}\n$$\n\n$$\na=1\\\\b=2\\newline c=3\n$$',
    )
    await enterMode('preview')
    const bits = await settled()
    save('equations-legacy', bits)
    check(
      'old dollar spacing and explicit line breaks',
      bits[0].tex === ' x + y ' && bits.at(-1).rows === 3 && bits.at(-1).tex === bits.at(-1).annotation,
      bits,
    )
    check(
      'ambiguous and missing references are marked and not actionable',
      bits.filter((b) => b.missing).length === 2 && !bits.some((b) => b.to) && !bits.some((b) => b.failed),
      bits,
    )
    await profile('none')
    await newDoc()
    await type('费用 $15 和 $30，严格 $ x $，有效 $x$。')
    await enterMode('preview')
    check(
      'strict inline dollars leave prices and spaced dollars intact',
      (await root.locator('.math').count()) === 1 &&
        (await root.locator('.math').first().getAttribute('data-tex')) === 'x',
    )
    await enterMode('edit')
  })
  await group('visuals', async () => {
    await newDoc()
    const sample = '```mermaid\nflowchart LR\nA[草稿] --> B[成文]\n```\n\n$$\n2+2=4\n$$\n\n末段'
    await type(sample)
    const shape = active.locator('figure.diagram img')
    const math = active.locator('.math-display')
    const action = async (node, id) => {
      await node.click({ button: 'right', timeout: 11000 })
      await el('#popup [data-visual="' + id + '"]').click()
    }
    await action(shape, 'html')
    check('diagram copies self-contained image HTML', /^<img\b[^>]*src="data:image\//.test(await clipboard()))
    await action(shape, 'edit')
    await active.locator('.if-code-body').first().waitFor()
    check(
      'edit opens diagram source',
      (await active.locator('.if-code-body').allTextContents()).join('\n').includes('flowchart LR'),
    )
    await key('Control+End')
    await action(shape, 'remove')
    check(
      'remove chosen diagram only',
      !(await active.locator('figure.diagram').count()) && (await math.count()) === 1,
    )
    await key('Control+z')
    await shape.waitFor({ timeout: 12000 })
    await action(math, 'remove')
    check(
      'remove one equation without changing diagram',
      (await shape.count()) === 1 && !(await math.count()),
    )
    await key('Control+z')
    await cmd('格式', 'refreshMath')
    await shape.waitFor({ timeout: 12000 })
    await math.waitFor()
    const raw = await source()
    check('undo restores both sources through forced refresh', raw === sample, raw)
  })
  await group('reloadImage', async () => {
    await enterMode('edit')
    const name = 'refresh.md'
    fs.writeFileSync(file(name), '# 外部改图\n\n![样本](new-image.png)\n', { flag: 'wx' })
    await openFile(name)
    await enterMode('preview')
    const image = root.locator('img[data-image="new-image.png"]')
    await image.waitFor({ state: 'attached' })
    check('initial image does not exist', !(await image.getAttribute('src')))
    fs.copyFileSync(file('picture.png'), file('new-image.png'), fs.constants.COPYFILE_EXCL)
    await cmd('格式', 'refreshImages')
    await root.locator('img[data-image="new-image.png"][src]').waitFor({ state: 'attached' })
    await waitUntil(() => image.evaluate((img) => img.complete && img.naturalWidth === 1))
    check(
      'reload recovers newly available local file',
      (await image.getAttribute('src')).startsWith('data:image/png'),
    )
    await enterMode('edit')
  })
}
