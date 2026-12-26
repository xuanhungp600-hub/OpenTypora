import fs from 'node:fs'
import path from 'node:path'

// Substitute only the two OS path pickers in the disposable WebView. The
// actual application, parser, editor, native validation and filesystem writes
// run normally. Never install a test switch in the shipping application.
async function pickNext(page, action, answer) {
  await page.evaluate(
    ({ action, answer }) => {
      if (!window.inkPicker) {
        const fetchOriginal = window.fetch
        window.inkPicker = { requests: [] }
        const names = ['open', 'save'].map((kind) =>
          window.__TAURI_INTERNALS__.convertFileSrc('plugin:dialog|' + kind, 'ipc'),
        )
        window.fetch = function (url, options) {
          const i = names.indexOf(String(url))
          if (i < 0) return fetchOriginal.call(this, url, options)
          const state = window.inkPicker
          const kind = i ? 'save' : 'open'
          state.requests.push({ kind, options: JSON.parse(options.body).options })
          const result = state.kind === kind ? state.answer : null
          state.kind = ''
          return Promise.resolve(
            new Response(JSON.stringify(result), {
              headers: { 'Tauri-Response': 'ok', 'Content-Type': 'application/json' },
            }),
          )
        }
        window.inkPicker.restore = () => {
          window.fetch = fetchOriginal
          delete window.inkPicker
        }
      }
      Object.assign(window.inkPicker, { kind: action, answer })
    },
    { action, answer },
  )
}

async function inspectSvg(page, base, target) {
  const xml = fs.readFileSync(target, 'utf8')
  const result = await page.evaluate(async (xml) => {
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
    await image.decode()
    const scale = Math.min(4, 900 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(image.naturalWidth * scale)
    canvas.height = Math.ceil(image.naturalHeight * scale)
    const g = canvas.getContext('2d', { willReadFrequently: true })
    g.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = g.getImageData(0, 0, canvas.width, canvas.height).data
    const zones = [0, 0, 0, 0, 0]
    const colors = new Set()
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 70) continue
      zones[Math.floor((((i / 4) % canvas.width) * zones.length) / canvas.width)]++
      colors.add([pixels[i], pixels[i + 1], pixels[i + 2]].join(','))
    }
    g.globalCompositeOperation = 'destination-over'
    g.fillStyle = 'white'
    g.fillRect(0, 0, canvas.width, canvas.height)
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      safe:
        doc.documentElement.localName === 'svg' &&
        !doc.querySelector('parsererror,style,script,image,use,foreignObject,[style],[href]') &&
        !/\bvar\s*\(|\son\w+\s*=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(xml),
      paths: doc.querySelectorAll('path').length,
      text: [...doc.querySelectorAll('text')].map((n) => n.textContent).join('/'),
      colors: colors.size,
      zones,
      png: canvas.toDataURL(),
    }
  }, xml)
  const { png, ...info } = result
  fs.writeFileSync(
    path.join(base, path.basename(target, '.svg') + '-readback.png'),
    Buffer.from(png.split(',')[1], 'base64'),
  )
  return info
}

export async function filing(ctx) {
  const {
    base,
    file,
    el,
    page,
    active,
    content,
    shot,
    check,
    group,
    cmd,
    waitUntil,
    openFile,
    enterMode,
    gotoTab,
    key,
    type,
    newDoc,
    source,
    settings,
    option,
    toggle,
    done,
    save,
    pages,
    quit,
  } = ctx
  const selected = () => el('#tabs .selected').getAttribute('title')
  const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem('inkfold.prefs')))
  const write = (name, src) => fs.writeFileSync(file(name), src, { flag: 'wx' })
  const closePickers = () => page.evaluate(() => window.inkPicker?.restore())
  const latestPicker = () => page.evaluate(() => window.inkPicker.requests.at(-1))
  const drop = (paths) =>
    page.evaluate(
      (paths) =>
        window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
          event: 'tauri://drag-drop',
          payload: { paths, position: { x: 320, y: 250 } },
        }),
      paths,
    )

  await group('tableKeys', async () => {
    await newDoc()
    await type('| 物品 | 件数 |\n| --- | ---: |\n| 纸 | 2 |\n| 笔 | 8 |\n\n合计')
    const grid = active.locator('.if-grid')
    const field = active.locator('input.if-cell')
    const cell = (r, c) => grid.locator('[data-pos="' + r + '-' + c + '"]')
    await cell(1, 0).click()
    await field.waitFor()
    await key('Alt+ArrowDown')
    check(
      'Alt+Down moves a body row and retains focus',
      (await cell(2, 0).textContent()) === '纸' && (await field.inputValue()) === '纸',
    )
    await key('Alt+ArrowRight')
    check(
      'Alt+Right moves header, contents and alignment',
      (await cell(0, 0).textContent()) === '件数' &&
        (await cell(2, 1).textContent()) === '纸' &&
        (await cell(0, 0).evaluate((n) => n.style.textAlign)) === 'right',
    )
    await key('Control+Alt+Shift+l')
    check(
      'Ctrl+Alt+Shift+L removes only the active body row',
      (await grid.locator('tr').count()) === 2 && (await cell(1, 1).textContent()) === '笔',
    )
    await key('Control+z')
    check(
      'undo restores just that row',
      (await cell(2, 1).textContent()) === '纸' && (await cell(1, 1).textContent()) === '笔',
    )
  })

  await group('lineClipboard', async () => {
    await newDoc()
    await type('第一行保留\n第二行也保留')
    await key('Control+Home')
    const action = (name) =>
      content.evaluate((node, name) => {
        const data = new DataTransfer()
        data.setData('text/plain', '原有剪贴板')
        const keystroke = new KeyboardEvent('keydown', {
          key: name === 'copy' ? 'c' : 'x',
          code: name === 'copy' ? 'KeyC' : 'KeyX',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
        node.dispatchEvent(keystroke)
        const event = new ClipboardEvent(name, { clipboardData: data, bubbles: true, cancelable: true })
        node.dispatchEvent(event)
        return {
          key: keystroke.defaultPrevented,
          handled: event.defaultPrevented,
          text: data.getData('text/plain'),
        }
      }, name)
    const first = await action('copy'),
      second = await action('cut')
    check(
      'empty selection leaves text and clipboard substitute intact',
      [first, second].every((r) => r.key && r.handled && r.text === '原有剪贴板') &&
        (await content.innerText()).includes('第一行保留'),
      { first, second },
    )
    await key('Shift+ArrowRight')
    const selection = await action('copy')
    check('normal selection still copies', !selection.key && selection.text === '第', selection)
    await key('Control+Home')
    await settings('writing')
    await toggle('copyEmptyLine')
    await done()
    await content.focus()
    const line = await action('copy'),
      guard = await action('cut')
    check(
      'copy preference is independent from cut',
      !line.key && line.text === '第一行保留' && guard.key && guard.text === '原有剪贴板',
      { line, guard },
    )
    await settings('writing')
    await toggle('cutEmptyLine')
    await done()
    await content.focus()
    const cut = await action('cut')
    check(
      'enabled cut acts on one line',
      !cut.key && cut.text === '第一行保留' && (await content.innerText()).trim() === '第二行也保留',
      cut,
    )
    await key('Control+z')
    check('undo restores original first line', (await content.innerText()).includes('第一行保留'))
    await settings('writing')
    await toggle('copyEmptyLine', false)
    await toggle('cutEmptyLine', false)
    await done()
  })

  await group('fileLinks', async () => {
    const doc = '摘录.md',
      md = '附录 #2 (原件)%.md',
      extra = '手册 [1] & 2.pdf',
      dir = '资料 组'
    write(doc, '参考条目')
    write(md, '# 完整附录\n\n引用来源。')
    write(extra, 'local inert attachment')
    fs.mkdirSync(file(dir))
    await enterMode('edit')
    await openFile(doc)
    await enterMode('source')
    await content.focus()
    await key('Control+a')
    try {
      await pickNext(page, 'open', [file(md)])
      await cmd('格式', 'fileLink')
      await waitUntil(async () => (await content.innerText()).includes('%23'))
      const raw = await source()
      check(
        'use selected title and encode reserved characters',
        raw === '[参考条目](附录%20%232%20%28原件%29%25.md)' && (await latestPicker()).options.multiple,
        raw,
      )
      await settings('settings')
      await option('dropAction', 'link')
      await done()
      await content.focus()
      await key('Control+End')
      await type('\n\n')
      await drop([file(extra), file(dir)])
      await waitUntil(async () => (await content.innerText()).includes('资料%20组/'))
      const links = await source()
      check(
        'synthetic Tauri drop inserts a file and folder with a single edit',
        links.includes('手册%20%5B1%5D%20%26%202.pdf)  \n') &&
          links.endsWith('[资料 组](资料%20组/)') &&
          (await selected()).endsWith(doc),
        links,
      )
      await key('Control+z')
      check('one undo removes both dropped items', !(await source()).includes('手册'))
      await key('Control+y')
      await enterMode('preview')
      const entries = await el('#preview a').evaluateAll((nodes) =>
        nodes.map((a) => [a.textContent, decodeURIComponent(a.getAttribute('href'))]),
      )
      check(
        'links round-trip, including literal punctuation',
        entries.length === 3 &&
          entries[0][1] === md &&
          entries[1][0] === extra &&
          entries[1][1] === extra &&
          entries[2][1] === dir + '/',
        entries,
      )
      const resolved = await page.evaluate(
        ([path, relative]) => window.__TAURI_INTERNALS__.invoke('document_link', { path, relative }),
        [file(doc), extra],
      )
      check(
        'non-documents resolve as inert attachments',
        resolved[0] === 'attachment' && resolved[1] === file(extra),
      )
      await el('#preview a').first().click()
      await waitUntil(async () => (await selected()).endsWith(md))
      check(
        'open relative document without altering its source',
        fs.readFileSync(file(md), 'utf8').endsWith('引用来源。'),
      )
      await enterMode('edit')
      await settings('settings')
      await option('dropAction', 'open')
      await done()
    } finally {
      await closePickers()
    }
  })

  await group('fileDefaults', async () => {
    await enterMode('edit')
    await gotoTab('study.md')
    await cmd('文件', 'newWindow')
    await waitUntil(() => pages().length >= 2, 9000)
    const aux = pages().find((p) => p !== page)
    try {
      await aux.locator('#tabs .selected').waitFor({ timeout: 8000 })
      await page.bringToFront()
      await settings('settings')
      await option('defaultExtension', 'markdown')
      await toggle('restore', false)
      await toggle('recordRecent', false)
      await el('#clearHistory').click()
      await done()
      await aux.keyboard.press('Control+n')
      await aux.locator('#tabs .selected[title$=".markdown"]').waitFor({ timeout: 4500 })
      await aux.keyboard.press('Control+Shift+3')
      const remote = await prefs()
      check(
        'a second real window follows the extension and preserves disabled history',
        !remote.recordRecent &&
          !remote.restore &&
          !remote.recent.length &&
          !remote.recentDirs.length &&
          remote.defaultExtension === 'markdown',
      )
      await quit(aux)
      await waitUntil(() => pages().length === 1)
      await page.bringToFront()
      await newDoc()
      check('new tab uses preferred extension', (await selected()).endsWith('.markdown'))
      await type('中文首存')
      const disk = file('首存.markdown')
      await pickNext(page, 'save', disk)
      await key('Control+s')
      await waitUntil(() => fs.existsSync(disk))
      const request = await latestPicker()
      check(
        'save picker gets default suffix and first filter, native writer persists text',
        request.options.defaultPath.endsWith('.markdown') &&
          request.options.filters[0].extensions[0] === 'markdown' &&
          fs.readFileSync(disk, 'utf8') === '中文首存',
        request,
      )
      await cmd('文件', 'treeCreate')
      await el('#response').fill('归档页')
      await el('#modal .primary').click()
      await el('#tabs .selected[title$="归档页.markdown"]').waitFor()
      check('new file in the tree has correct suffix', fs.existsSync(file('归档页.markdown')))
      await key('Control+w')
      await key('Control+Shift+t')
      await waitUntil(async () => (await el('#toast').textContent()).includes('没有可重新打开'))
      const state = await prefs()
      check(
        'no stale recently closed items or new records',
        !state.recent.length &&
          !state.recentDirs.length &&
          (await selected()).endsWith('首存.markdown') &&
          fs.existsSync(file('归档页.markdown')),
      )
      write('清单.csv', '栏目,数量\n墨,5\n')
      await drop([file('清单.csv')])
      await el('#tabs .selected[title="清单.markdown"] .unsaved').waitFor()
      check(
        'import as draft follows the same extension, keeps CSV intact',
        fs.readFileSync(file('清单.csv'), 'utf8') === '栏目,数量\n墨,5\n' &&
          !fs.existsSync(file('清单.markdown')),
      )
      await settings('settings')
      await option('defaultExtension', 'md')
      await toggle('restore')
      await toggle('recordRecent')
      await done()
    } finally {
      if (!aux.isClosed()) await quit(aux)
      await page.bringToFront()
      await closePickers()
    }
  })

  await group('vectorFiles', async () => {
    const name = '独立图形.md'
    const sample = [
      '# 校对记录',
      '',
      '见公式 $\\eqref{sum}$。',
      '',
      '$$',
      'S = x + 2 \\label{sum}',
      '$$',
      '',
      '行内 $7 + \\mathbb{\\alpha} + 1$。',
      '',
      '```mermaid',
      'flowchart LR',
      'A[起稿] --> B[校对] --> C[定稿]',
      '```',
      '',
      '```sequence',
      'Alice->Bob: Check',
      'Bob-->Alice: Done',
      '```',
      '',
      '最后一段。',
    ].join('\n')
    write(name, sample)
    await enterMode('edit')
    await openFile(name)
    await settings('writing')
    await option('mathEngine', 'auto')
    await option('equationNumbers', 'all')
    await done()
    await enterMode('preview')
    const preview = el('#preview')
    await preview.locator('figure.diagram img').nth(1).waitFor({ timeout: 16000 })
    await preview.locator('.math-display .katex').waitFor()
    const info = {}
    const output = async (target, filename, kind = 'svg') => {
      const disk = file(filename + '.' + kind)
      await pickNext(page, 'save', disk)
      await target.click({ button: 'right' })
      const saveAs = kind === 'jpg' ? 'JPEG' : kind.toUpperCase()
      await el('#popup [data-visual=save' + saveAs + ']').click()
      await waitUntil(async () => fs.existsSync(disk) || (await el('#toast.bad:visible').count()) > 0, 12000)
      if (!fs.existsSync(disk)) throw Error(filename + ' ' + (await el('#toast').textContent()))
      await waitUntil(async () => (await el('#toast').textContent()).includes(filename + '.' + kind))
      if (kind !== 'svg') return fs.readFileSync(disk)
      const report = await inspectSvg(page, base, disk)
      info[filename] = report
      save('vectors', info)
      const options = (await latestPicker()).options
      check(
        filename + ' saved as a visible static SVG',
        report.safe &&
          report.zones.some((n) => n > 20) &&
          options.defaultPath.endsWith('.svg') &&
          options.filters[0].extensions.join() === 'svg',
        report,
      )
      return report
    }
    try {
      await shot('vector-document')
      const katex = await output(preview.locator('.math-display'), '公式编号')
      check(
        'resolved formula number is present at the right edge',
        // MathJax centers S = x + 2, leaving the left margin empty.
        // Five expression paths plus three paths for (1) at the right.
        katex.paths >= 8 &&
          katex.zones.slice(1, 4).every((n) => n > 0) &&
          katex.zones[4] > 0 &&
          (await preview.locator('.math-display').getAttribute('data-equation')) === '1',
        katex,
      )
      const diagram = await output(preview.locator('figure.diagram img').first(), '流程图')
      check(
        'Mermaid keeps all labels, connectors and color',
        diagram.text === '起稿/校对/定稿' &&
          diagram.paths >= 4 &&
          diagram.colors >= 3 &&
          diagram.zones.every((n) => n > 0),
        diagram,
      )
      const sequence = await output(preview.locator('figure.diagram img').nth(1), '时序图')
      check(
        'sequence labels survive',
        sequence.text.includes('Alice') && sequence.text.includes('Check') && sequence.text.includes('Done'),
        sequence,
      )
      const png = await output(preview.locator('.math-display'), '位图', 'png')
      const jpg = await output(preview.locator('figure.diagram img').first(), '预览图', 'jpg')
      check(
        'PNG and JPEG path selection and native writes still work',
        png.readUInt32BE(0) === 0x89504e47 &&
          jpg.readUInt16BE(0) === 0xffd8 &&
          jpg.readUInt16BE(jpg.length - 2) === 0xffd9,
        [png.length, jpg.length],
      )
      await settings('writing')
      await option('mathEngine', 'mathjax')
      await done()
      const inline = preview.locator('.math-inline .ink-math-image').nth(1)
      await inline.waitFor({ timeout: 9000 })
      const jax = await output(inline, '行内公式')
      check('MathJax SVG retains all five pieces', jax.paths >= 5 && jax.zones.every((n) => n > 0), jax)
      const raw = await source()
      check(
        'source, label and document on disk are unchanged',
        raw === sample && fs.readFileSync(file(name), 'utf8') === sample,
      )
      await settings('writing')
      await option('mathEngine', 'auto')
      await option('equationNumbers', 'none')
      await done()
    } finally {
      await closePickers()
    }
  })
}
