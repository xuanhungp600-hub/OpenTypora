import assert from 'node:assert/strict'
import { prepareDelta, delta } from './delta-040.mjs'
import { delivery } from './delivery-040.mjs'
import { filing } from './filing-040.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { corpus, probes, samples } from './languages.mjs'
import { exerciseEditor } from './editor.mjs'
const [stage, base, groups = 'all', exitMode = 'close'] = process.argv.slice(2)
if (!base || !path.resolve(base).startsWith(path.resolve('output/playwright') + path.sep))
  throw Error('Expected test workspace')
const work = path.join(base, 'article'),
  exe = path.join(base, 'app', 'inkfold.exe')
const file = (name) => path.join(work, name)
const save = (name, value) =>
  fs.writeFileSync(path.join(base, name + '.json'), JSON.stringify(value, null, 2))
if (stage === 'prepare') {
  prepareDelta(file)
  const text = fs.readFileSync('examples/代码与写作对照.md', 'utf8').replace(/\r/g, '')
  fs.writeFileSync(
    file('study.md'),
    text +
      '\n\n$$\n\\dv{f}{x} + \\text{Å}\n$$\n\n## 插图\n\n![青墨](picture.png)\n\n<!-- pagebreak -->\n\n本地校核结束 42。\n',
  )
  fs.writeFileSync(file('languages.md'), corpus)
  fs.writeFileSync(
    file('test.md'),
    '# 文件操作\n\n墨栖 42\n\n![插图](picture.png)\n\n```text\n![示例](no-such-file.png)\n```\n',
  )
  fs.writeFileSync(
    file('image-note.md'),
    '# 附图\n\n![原图](picture.png)\n\n![同一图](./picture.png)\n\n```txt\n![例](picture.png)\n```\n',
  )
  fs.writeFileSync(file('data.csv'), '姓名,次数\n"小明,同学",42\n')
  fs.writeFileSync(file('sheet.tsv'), '物品\t数量\n签字笔\t21\n')
  fs.writeFileSync(file('search.txt'), '🍃 Run42 more\nRun423\n')
  fs.writeFileSync(file('tmp-ignore.md'), 'Run42\n')
  fs.writeFileSync(file('.hidden.md'), 'Run42\n')
  fs.writeFileSync(
    file('picture.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  process.exit(0)
}
const port = Number(
  fs.readFileSync(path.join(base, 'profile', 'EBWebView', 'DevToolsActivePort'), 'utf8').split('\n')[0],
)
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
const pages = () =>
  browser
    .contexts()
    .flatMap((c) => c.pages())
    .filter((p) => p.url().startsWith('http://tauri.localhost/'))
let page
for (let i = 0; i < 80 && !page; i++) {
  page = pages()[0]
  if (!page) await delay(150)
}
if (!page) throw Error('Isolated desktop window unavailable')
const result = { ok: false, groups: {}, errors: [], warnings: [], checks: [] }
page.setDefaultTimeout(5000)
let activeGroup = 'startup'
page.on('pageerror', (err) => {
  const msg = activeGroup + ' ' + String(err.stack || err).slice(0, 1200)
  console.log('PAGE ERROR', msg)
  result.errors.push(msg)
})
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && result.warnings.length < 30)
    result.warnings.push(m.text().slice(0, 260))
})
const el = (s) => page.locator(s),
  key = (k) => page.keyboard.press(k),
  type = (s) => page.keyboard.insertText(s)
const active = el('#pages>section:not([hidden]) .cm-editor')
const content = active.locator('.cm-content')
const shot = (name) => page.screenshot({ path: path.join(base, name + '.png') })
const cmd = async (group, id, sub) => {
  await el('#menus [data-menu="' + group + '"]').click()
  if (sub) await el('#popup [data-sub="' + sub + '"]').click()
  await el('#popup [data-cmd="' + id + '"]').click()
}
const enterMode = async (id) => {
  if (!(await el('#modes [data-cmd="' + id + '"].active').count()))
    await el('#modes [data-cmd="' + id + '"]').click()
}
const gotoTab = async (title) => {
  await el('#tabs .tab[title$="' + title + '"]')
    .first()
    .click()
  await el('#tabs .selected[title$="' + title + '"]').waitFor()
}
const newDoc = async () => {
  await enterMode('edit')
  await key('Control+n')
  await active.locator('.cm-placeholder').waitFor()
  await content.focus()
}
const check = (name, ok, detail = '') => {
  result.checks.push({ name, ok: !!ok, detail })
  console.log(
    (ok ? 'OK ' : 'FAIL ') + name,
    (detail && typeof detail !== 'string' ? JSON.stringify(detail) : detail).slice(0, 350),
  )
  if (!ok) throw Error(name + ' ' + JSON.stringify(detail).slice(0, 420))
}
const source = async () => {
  await enterMode('source')
  await active.locator('.cm-lineNumbers').waitFor()
  return (await content.locator('.cm-line').allTextContents()).join('\n')
}
const waitUntil = async (f, ms = 4600) => {
  const start = Date.now()
  while (!(await f())) {
    if (Date.now() - start > ms) throw Error('Timeout ' + f.toString().slice(0, 190))
    await delay(90)
  }
}
const settings = async (section) => {
  await key('Control+,')
  await el('#modal[open] #categories').waitFor()
  await el('#modal [data-page="' + section + '"]').click()
}
const toggle = (name, value = true) => el('#modal [data-toggle="' + name + '"]').setChecked(value)
const option = (name, value) => el('#modal [data-option="' + name + '"]').selectOption(value)
const done = async () => {
  await el('#modal[open] .dismiss').click()
  await el('#modal[open]').waitFor({ state: 'hidden' })
}
const openFile = async (name) => {
  const filename = file(name)
  if (await el('#tabs .tab[title$="' + name + '"]').count()) return gotoTab(name)
  const output = spawnSync(exe, [filename], { cwd: base, windowsHide: true, timeout: 9000 })
  if (output.error) throw output.error
  await el('#tabs .selected[title$="' + name + '"]').waitFor()
}
const group = async (name, fn) => {
  if (
    groups !== 'all' &&
    !groups.split(',').includes(name) &&
    !(name.startsWith('import-') && groups.split(',').includes('imports'))
  )
    return
  activeGroup = name
  const before = result.checks.length
  try {
    if (await el('#modal[open]').count()) await done()
    if (await el('#popup:visible').count()) await key('Escape')
    if (await el('body.focus').count()) await key('F8')
    if (await el('body.typewriter').count()) await key('F9')
    await fn()
    result.groups[name] = { passed: true, checks: result.checks.length - before }
  } catch (e) {
    let hint = ''
    try {
      hint =
        ((await el('#toast:visible').count()) ? await el('#toast').innerText() : '') +
        ' ' +
        ((await el('#modal[open]').count()) ? (await el('#modal').innerText()).slice(0, 220) : '')
      await shot('issue-' + name)
    } catch {}
    result.groups[name] = { passed: false, error: String(e.stack || e).slice(0, 1050), hint }
    console.log('GROUP FAILED', name, String(e).slice(0, 450), hint)
  }
  save('result', result)
}
const quit = async (p) => {
  if (p.isClosed()) return
  if (await p.locator('dialog[open]').count()) await p.locator('dialog[open] .dismiss').click()
  if (await p.locator('body.focus').count()) await p.keyboard.press('F8')
  await p
    .locator('#frame [data-cmd=quit]')
    .click({ timeout: 2600 })
    .catch(() => {})
  try {
    await p.locator('dialog[open] button[value="keep"]').click({ timeout: 1800 })
  } catch {}
}
try {
  await el('#tabs .selected[title$="study.md"]').waitFor({ timeout: 12000 })
  assert.equal(await el('#tabs .tab').count(), 1, 'Expected clean session')
  // Limit clipboard capture to this disposable page. Do not access or overwrite
  // the system clipboard. Record only data produced by this sample application.
  await page.evaluate(() => {
    window.copied = { text: '', formats: [] }
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (s) => {
          window.copied = { text: s, formats: ['text/plain'] }
        },
        write: async (list) => {
          const i = list[0],
            formats = i.types
          const b = await i.getType(formats[0])
          window.copied = {
            text: formats[0].startsWith('text/') ? await b.text() : '',
            formats,
            size: b.size,
          }
        },
        readText: async () => window.copied.text,
      },
      configurable: true,
    })
  })
  await group('startup', async () => {
    await waitUntil(async () => (await el('#position').textContent()) === '行 2，列 3')
    check('cold start --goto', true)
    await content.focus()
    await key('Control+Home')
  })
  await group('review', async () => {
    await cmd('帮助', 'about')
    check('version', (await el('#modal').innerText()).includes('0.4.0'))
    await done()
    await enterMode('preview')
    await el('#preview .diagram img').nth(2).waitFor({ timeout: 17000 })
    await el('#preview img[data-image][src]').waitFor()
    const info = await el('#preview').evaluate((node) => ({
      languages: Array.from(node.querySelectorAll('pre.code-block'), (b) => [
        b.dataset.lang,
        b.querySelectorAll('code span').length,
      ]),
      charts: Array.from(node.querySelectorAll('figure img'), (i) => i.naturalWidth),
      math: node.querySelectorAll('.math math').length,
      alerts: node.querySelectorAll('.ink-alert').length,
      tasks: node.querySelectorAll('input[type=checkbox]').length,
      yaml: !!node.querySelector('pre.frontmatter'),
      headings: node.querySelectorAll('nav.toc a').length,
      tables: node.querySelectorAll('table').length,
      notes: !!node.querySelector('section.footnotes'),
      breaks: node.querySelectorAll('.page-break').length,
    }))
    save('preview', info)
    check(
      'seven code fences',
      info.languages.length === 7 && info.languages.every(([, n]) => n > 0),
      info.languages,
    )
    check(
      'mermaid, flow and sequence',
      info.charts.length === 3 && info.charts.every((w) => w > 5),
      info.charts,
    )
    check(
      'math, YAML, TOC, alert, table, tasks, footnote, break',
      info.math >= 2 &&
        info.yaml &&
        info.headings >= 4 &&
        info.alerts === 1 &&
        info.tables === 1 &&
        info.tasks === 2 &&
        info.notes &&
        info.breaks === 1,
      info,
    )
    await shot('review')
    await el('#preview .math-display').first().click({ button: 'right' })
    await el('#popup [data-visual=mathml]').click()
    await page.waitForFunction(() => window.copied.text.includes('<math'))
    check('MathML clipboard payload', await page.evaluate(() => window.copied.text.includes('annotation')))
    const chart = el('#preview .diagram img').first()
    await chart.click({ button: 'right' })
    await el('#popup [data-visual=png]').click()
    await page.waitForFunction(() => window.copied.formats.includes('image/png'), null, { timeout: 9000 })
    check('diagram PNG clipboard payload', await page.evaluate(() => window.copied.size > 300))
    await el('#preview .toc a').filter({ hasText: '结构' }).first().click()
    await shot('charts')
    await enterMode('edit')
    const target = fs.readFileSync(file('study.md'), 'utf8').split('\n').indexOf('## 结构') + 1
    check(
      'reading anchor',
      (await el('#position').innerText()).startsWith('行 ' + target + '，'),
      await el('#position').innerText(),
    )
  })
  await group('languages', async () => {
    await enterMode('edit')
    await openFile('languages.md')
    await enterMode('preview')
    await el('#preview pre.code-block').first().waitFor()
    const entries = await el('#preview pre.code-block').evaluateAll((nodes) =>
      nodes.map((n) => [
        n.dataset.lang,
        n.querySelector('code')?.textContent?.replace(/\n$/, ''),
        n.querySelectorAll('code span[class]').length,
      ]),
    )
    const probesById = new Map(entries.map(([id, text, n]) => [id, { text, n }]))
    const missing = Object.keys(samples).filter((id) => !probesById.has(id))
    const changed = Object.keys(samples).filter((id) => probesById.get(id)?.text !== samples[id])
    const plain = Object.keys(samples).filter((id) => id !== 'customunknown' && !probesById.get(id)?.n)
    save('languages', {
      principal: Object.keys(probes).length,
      total: entries.length,
      missing,
      changed,
      plain,
      entries,
    })
    check('language source identity', !missing.length && !changed.length, { missing, changed })
    check('highlighted syntax probes', plain.length === 0, { plain, count: entries.length })
    check(
      'unknown language stays inert',
      probesById.get('customunknown')?.n === 0 && (await el('#preview script').count()) === 0,
    )
  })
  await group('code', async () => {
    await newDoc()
    await page.keyboard.type('```python', { delay: 22 })
    await key('Enter')
    await active.locator('.if-code-body').waitFor()
    await type('def total(items):')
    await key('Enter')
    await type('return sum(items)')
    const python = 'def total(items):\n    return sum(items)'
    const body = async () => (await active.locator('.if-code-body').allTextContents()).join('\n')
    check('typed fence, Python automatic indent', (await body()) === python, await body())
    await key('Control+a')
    await key('Tab')
    check(
      'multi-line indent',
      (await body()) === '    def total(items):\n        return sum(items)',
      await body(),
    )
    await key('Shift+Tab')
    check('multi-line outdent', (await body()) === python, await body())
    await active.locator('button.ink-language').click()
    await el('.ink-picker input').fill('rust')
    await key('Enter')
    check(
      'picker preserves code',
      (await body()) === python && (await active.locator('.ink-language').innerText()).includes('rust'),
    )
    await active.locator('.if-code-body').last().click({ button: 'right' })
    await el('#popup [data-cmd=copyCode]').click()
    check(
      'context menu copies code without fences',
      (await page.evaluate(() => window.copied.text)) === python,
    )
    check('code copy returns editor focus', await content.evaluate((e) => e === document.activeElement))
    await page.evaluate(() => {
      window.copied.text = ''
    })
    await key('Control+Alt+c')
    check('shortcut copies all code', (await page.evaluate(() => window.copied.text)) === python)
    await key('End')
    await key('ArrowDown')
    await el('.ink-picker input').waitFor()
    await key('ArrowDown')
    await type('回到正文')
    const saved = await source()
    check(
      'arrow through language field to prose',
      saved.includes('```rust\n' + python + '\n```') && saved.endsWith('回到正文'),
      saved,
    )
    await enterMode('edit')
    await key('Enter')
    await key('Control+Alt+k')
    await active.locator('.if-code-actions').waitFor()
    await key('Control+Alt+g')
    await el('.ink-picker input').fill('javascript')
    await key('Enter')
    await type('function total(items) {\nreturn items.reduce((a, b) => {\nreturn a + b\n}, 0)\n}')
    await key('Control+Alt+l')
    await delay(560)
    const js = await body()
    await shot('code')
    check(
      'JavaScript semantic reindent',
      js.includes('\n    return items') && js.includes('\n        return a + b\n    }, 0)\n}'),
      js,
    )
    await key('Control+z')
    check('undo code reindent', !(await body()).includes('    return items'))
    await key('Control+y')
    await key('Control+Enter')
    await type('继续')
    check('Ctrl+Enter leaves fenced code', (await source()).trimEnd().endsWith('继续'))
  })

  await group('active', async () => {
    await newDoc()
    const examples = {
      ...Object.fromEntries(
        [
          'javascript',
          'python',
          'rust',
          'sql',
          'c++',
          'c#',
          'json',
          'powershell',
          'html',
          'yaml',
          'typescript',
          'shell',
          'abap',
          'assembly',
          'vue',
          'go',
          'java',
          'xml',
          'css',
          'php',
          'toml',
          'jsx',
          'markdown',
        ].map((lang) => [lang, samples[lang]]),
      ),
    }
    const observed = {}
    for (const [lang, raw] of Object.entries(examples)) {
      if (Object.keys(observed).length) {
        await key('Control+Enter')
      }
      await type('```' + lang)
      await key('Enter')
      const line = active.locator('.if-code-body')
      await line.first().waitFor()
      await type(raw)
      await line
        .locator('span[class]:not(.cm-widgetBuffer)')
        .first()
        .waitFor({ timeout: 2300 })
        .catch(() => {})
      observed[lang] = {
        body: (await line.allTextContents()).join('\n'),
        tokens: await line.locator('span[class]:not(.cm-widgetBuffer)').count(),
      }
    }
    save('active', observed)
    const lost = Object.keys(observed).filter((id) => observed[id].body !== examples[id])
    const plain = Object.keys(observed).filter((id) => observed[id].tokens < 1)
    check('active fences preserve text', !lost.length, { count: Object.keys(examples).length, lost })
    check('active language tokens', !plain.length, { plain })
    await enterMode('edit')
  })
  await group('fences', async () => {
    await newDoc()
    for (const [lang, raw] of Object.entries({
      mermaid: 'flowchart LR\nA[开头] --> B[结尾]',
      flow: 's=>start: 输入\ne=>end: 输出\ns->e',
      sequence: 'Writer->Reader: Hello',
      math: '\\sqrt{42}',
    })) {
      await type('```' + lang)
      await key('Enter')
      await type(raw)
      const preview = active.locator('.if-fence-preview')
      await preview
        .locator(lang === 'math' ? '.math math' : 'figure img')
        .waitFor({ timeout: 14000, state: 'attached' })
      check(
        'editing ' + lang + ' updates local preview',
        (await preview.isVisible()) && (await content.evaluate((n) => n === document.activeElement)),
      )
      if (lang === 'mermaid') {
        const prev = await preview.locator('img').getAttribute('src')
        await type(' --> C[补记]')
        await waitUntil(
          async () =>
            (await preview.locator('img').getAttribute('src')) !== prev &&
            (await preview
              .locator('figure')
              .getAttribute('data-source')
              .then((s) => s.includes('补记'))),
        )
        check('mermaid refresh and syntax', (await active.locator('.if-code-body span[class]').count()) > 0)
        await shot('live-graph')
      }
      await key('Control+Enter')
      await preview.waitFor({ state: 'hidden' })
    }
    await type('回到普通段落')
    const raw = await source()
    check(
      'preview adds no source artifacts',
      raw.trimEnd().endsWith('回到普通段落') && !raw.includes('<img') && raw.includes('C[补记]'),
      raw,
    )
  })
  await group('preferences', async () => {
    await newDoc()
    await settings('codeOptions')
    await option('codeScheme', 'ink')
    await toggle('sourceWrap', false)
    await done()
    await content.focus()
    await type('https://example.test/ink 以及 [手动](https://example.test/paper)')
    await key('Enter')
    await type('```javascript')
    await key('Enter')
    await type('const word = "墨栖";')
    const bg = await active.locator('.if-code-body').evaluate((n) => getComputedStyle(n).backgroundColor)
    check('active code palette', bg === 'rgb(32, 43, 60)', bg)
    await enterMode('source')
    check('source wrapping off', !(await content.evaluate((e) => e.classList.contains('cm-lineWrapping'))))
    await enterMode('preview')
    check(
      'preview theme and automatic link',
      (await el('#preview [data-code-scheme=ink]').count()) === 1 && (await el('#preview a').count()) === 2,
    )
    await settings('writing')
    await toggle('autoLinks', false)
    await done()
    check(
      'disable bare link only',
      (await el('#preview a').count()) === 1 && (await el('#preview a').innerText()) === '手动',
    )
    await settings('writing')
    await toggle('autoLinks')
    await el('#modal [data-page=codeOptions]').click()
    await option('codeScheme', 'auto')
    await toggle('sourceWrap')
    await done()
    await enterMode('edit')
  })
  await group('switch', async () => {
    await newDoc()
    await type(':smi')
    await key('Control+/')
    await active.locator('.cm-lineNumbers').waitFor()
    await delay(160)
    check(
      'source switch cancels pending suggestions',
      !result.errors.length && !(await active.locator('.cm-tooltip-autocomplete').count()),
    )
    await key('Control+/')
    await type('l')
    await active.locator('.cm-tooltip-autocomplete').waitFor()
    await key('Tab')
    const markdown = await source()
    check('writing suggestions restored', /^:smil[\w+-]*:$/.test(markdown), markdown)
    check('no pending mode exception', !result.errors.length, result.errors)
  })
  await group('math', async () => {
    await newDoc()
    await type(
      '化学 $\\ce{2H2 + O2 -> 2H2O}$。\n\n$$\n\\dv{f}{x} + \\text{Å}\n$$\n\n无效 $\\notarealcommand{x}$。',
    )
    await enterMode('preview')
    const root = el('#preview')
    await root.locator('.math-pending').first().waitFor({ state: 'detached', timeout: 18500 })
    const shapes = await root.locator('.math').evaluateAll((nodes) =>
      nodes.map((n) => ({
        engine: n.dataset.engine || n.className,
        title: n.title,
        tex: n.dataset.tex,
        annotation: n.querySelector('annotation')?.textContent,
        width: n.querySelector('img')?.naturalWidth,
      })),
    )
    save('math', shapes)
    check(
      'chemistry and safe invalid formula',
      (await root.locator('.katex').count()) === 1 && (await root.locator('.math-error').count()) === 1,
      shapes,
    )
    check(
      'offline MathJax fallback, glyphs and TeX',
      shapes.some((s) => s.engine === 'mathjax' && s.width > 10 && s.annotation === s.tex),
      shapes,
    )
    await shot('math')
    await root.locator('.math-display').click({ button: 'right' })
    check('PNG and JPEG menu for formula', (await el('#popup [data-visual^=save]').count()) === 2)
    await el('#popup [data-visual=mathml]').click()
    await page.waitForFunction(
      () => window.copied.text.includes('<math') && window.copied.text.includes('\\dv'),
      null,
      { timeout: 6500 },
    )
    const copied = await page.evaluate(() => window.copied.text)
    save('copied-math', { copied })
    check(
      'compatible MathML includes source',
      await page.evaluate(() => window.copied.text.includes('\\dv') && window.copied.text.includes('<math')),
    )
    await settings('writing')
    await option('mathEngine', 'mathjax')
    await done()
    await root.locator('[data-engine=mathjax] img').first().waitFor()
    await root.locator('.math-pending').first().waitFor({ state: 'detached', timeout: 9000 })
    check('explicit MathJax local engine', (await root.locator('[data-engine=mathjax]').count()) === 2)
    check(
      'offline chemical arrows with portable MathML',
      (await root.locator('math mo').allTextContents()).some((c) => /[→⟶]/.test(c)) &&
        !result.warnings.some((s) => s.includes('Invalid variant: -mhchem')),
    )
    await settings('writing')
    await option('mathEngine', 'auto')
    await done()
    await enterMode('edit')
  })
  await group('codeOptions', async () => {
    await newDoc()
    await settings('codeOptions')
    await toggle('codeNumbers')
    await toggle('codeWrap', false)
    await el('#codeDefault').fill('python')
    await el('#codeDefault').blur()
    await done()
    await content.focus()
    await type('~~~')
    await key('Enter')
    await active.locator('.ink-language').waitFor()
    check(
      'default language and numbers',
      (await active.locator('.ink-language').innerText()) === 'python' &&
        (await active.locator('.if-long-code[data-n="1"]').count()) === 1,
    )
    await key('Backspace')
    check(
      'Backspace removes default language',
      (await active.locator('.ink-language').innerText()) === '代码语言',
    )
    await type('prefix')
    await key('End')
    await content.evaluate((node) => {
      const data = new DataTransfer()
      data.setData('text/plain', '\n~~~\n中文 & text')
      node.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    })
    const raw = await source()
    check('paste nested closing fences', raw.includes('~~~~\nprefix\n~~~\n中文 & text\n~~~~'), raw)
    await key('End')
    await key('Tab')
    await key('Shift+Tab')
    await enterMode('edit')
    await key('Control+Enter')
    await settings('codeOptions')
    await toggle('codeWrap', true)
    await toggle('codeNumbers', false)
    await el('#codeDefault').fill('')
    await el('#codeDefault').blur()
    await done()
  })
  await group('editor', async () => {
    await enterMode('edit')
    const evidence = await exerciseEditor(page)
    check('editor regression', evidence.undoRedo && evidence.task && evidence.replacements === 2, evidence)
    const table = active.locator('.if-grid')
    await table.hover()
    await table.locator('[data-action=resize]').click()
    await el('#newRows').fill('4')
    await el('#newColumns').fill('3')
    await el('#modal button[value=resize]').click()
    await active.locator('input.if-cell').waitFor()
    await key('Escape')
    check(
      'interactive resize',
      (await table.locator('tr').count()) === 4 && (await table.locator('th').count()) === 3,
    )
    await table.hover()
    await table.locator('[data-action=resize]').click()
    await el('#modal button[value=transpose]').click()
    await active.locator('input.if-cell').waitFor()
    await key('Escape')
    check(
      'table transpose',
      (await table.locator('tr').count()) === 3 && (await table.locator('th').count()) === 4,
    )
  })
  await group('writing', async () => {
    await newDoc()
    await type('# 阅读计划')
    await key('Enter')
    await type('第一句。第二句。')
    await key('Enter')
    await type('注意事项')
    await cmd('段落', 'warning', 'alerts')
    await key('Control+End')
    await cmd('段落', 'afterParagraph')
    await type('- 草稿')
    await key('Enter')
    await key('Tab')
    await type('补充')
    await key('Enter')
    await key('Shift+Tab')
    await type('校对')
    await key('Enter')
    await key('Enter')
    await type('完成')
    await key('Control+Shift+m')
    await type('x^2')
    await active.locator('.if-math-preview .katex').first().waitFor()
    await key('Control+Enter')
    await type('继续写作')
    await key('F8')
    await key('F9')
    await el('body.focus.typewriter').waitFor()
    await delay(220)
    await shot('focus')
    await key('F9')
    await key('F8')
    const raw = await source()
    check(
      'writing shortcuts, alerts, lists, math, focus',
      raw.includes('> [!WARNING]') &&
        raw.includes('- 草稿\n  - 补充\n- 校对') &&
        raw.includes('$$\nx^2\n$$') &&
        raw.endsWith('继续写作'),
      raw,
    )
    await enterMode('edit')
    await key('Control+End')
    await key('Shift+Home')
    await el('.ink-float:visible').waitFor()
    await el('.ink-float [data-cmd=bold]').click()
    check('floating tools', (await source()).includes('**继续写作**'))
    await el('#count').click()
    check(
      'statistics',
      await el('#modal .ink-info')
        .innerText()
        .then((s) => s.includes('UTF-8')),
    )
    await done()
    await enterMode('edit')
    await cmd('视图', 'readOnly')
    check('read-only', (await content.getAttribute('contenteditable')) === 'false')
    await el('.lockedBadge').click()
    check('unlock', (await content.getAttribute('contenteditable')) === 'true')
  })
  await group('side', async () => {
    await gotoTab('study.md')
    await enterMode('edit')
    await key('Control+Shift+1')
    await el('#outlineNumbers').click()
    await el('#outlineFold').click()
    check('collapse outline', (await el('.outlineList [data-line]').count()) === 1)
    await el('#outlineFilter').fill('结构')
    check(
      'filter outline',
      (await el('.outlineList [data-line]').count()) === 1 &&
        (await el('.outlineList').innerText()).includes('结构'),
    )
    await el('#outlineFilter').press('Enter')
    await key('Control+Shift+3')
    await el('#tree .treeEntry').first().waitFor()
    check('hidden files', (await el('#tree .treeEntry').filter({ hasText: '.hidden.md' }).count()) === 0)
    await el('[data-cmd=pinFolder]').click()
    await el('#sideFoot [data-cmd=folders]').click()
    check('pinned folder', (await el('#dirList').innerText()).includes('取消固定'))
    await done()
    await settings('settings')
    await toggle('showHidden', true)
    await el('#fileFilter').fill('tmp-*')
    await el('#fileFilter').blur()
    await done()
    await el('#tree .treeEntry').filter({ hasText: '.hidden.md' }).waitFor()
    check(
      'wildcard exclusion',
      (await el('#tree .treeEntry').filter({ hasText: 'tmp-ignore.md' }).count()) === 0,
    )
    await settings('settings')
    await toggle('showHidden', false)
    await done()
    await key('Control+Shift+f')
    await el('#regexp').check()
    await el('#wholeWord').check()
    await el('#folderQuery').fill('Run\\d{2}')
    await key('Enter')
    await el('#hits [data-hit]').first().waitFor()
    check(
      'whole word regex search',
      (await el('#hits [data-hit]').count()) === 1,
      await el('#hits').innerText(),
    )
    await el('#hits [data-hit]').first().click()
    await el('#tabs .selected[title$="search.txt"]').waitFor()
    check(
      'search selects hit',
      (await el('#count').innerText()).includes('已选 5'),
      await el('#count').innerText(),
    )
    await key('Control+p')
    await el('#query').fill('test.md')
    await key('Enter')
    await el('#tabs .selected[title$="test.md"]').waitFor()
  })
  await group('files', async () => {
    await enterMode('edit')
    await openFile('test.md')
    await settings('settings')
    await toggle('revisions')
    await done()
    await cmd('文件', 'properties', 'fileActions')
    check('properties', (await el('#modal .ink-info').innerText()).includes('test.md'))
    await done()
    await cmd('文件', 'reopenEncoding')
    await el('#modal button[value="UTF-8"]').click()
    await cmd('格式', 'organizeImages')
    await el('#modal button[value=named]').click()
    await waitUntil(
      async () =>
        await el('#toast')
          .textContent()
          .then((v) => v.includes('已更新 1 处')),
    )
    await key('Control+s')
    await waitUntil(() => fs.readFileSync(file('test.md'), 'utf8').includes('test.assets/'))
    check(
      'organize ignores code',
      fs.readFileSync(file('test.md'), 'utf8').includes('no-such-file.png') &&
        fs.readdirSync(file('test.assets')).length === 1,
    )
    await cmd('文件', 'versions')
    await el('#revisionText').waitFor()
    check('local history', (await el('#revisionText').innerText()).includes('](picture.png)'))
    await done()
    await cmd('文件', 'renameFile', 'fileActions')
    await el('#response').fill('移动样稿.md')
    await el('#modal .primary').click()
    await el('dialog[open] button[value=copy]').click()
    await waitUntil(
      () =>
        fs.existsSync(file('移动样稿.md')) &&
        fs.readFileSync(file('移动样稿.md'), 'utf8').includes(encodeURIComponent('移动样稿') + '.assets/'),
    )
    check(
      'rename with copied images',
      !fs.existsSync(file('test.md')) &&
        fs.existsSync(file('test.assets')) &&
        fs.existsSync(file('移动样稿.assets')),
    )
    await cmd('文件', 'showInTree', 'fileActions')
    await el('#tree .treeEntry.active').waitFor()
    check('locate file', (await el('#tree .treeEntry.active').innerText()).includes('移动样稿.md'))
    await cmd('视图', 'pinWindow')
    await cmd('视图', 'pinWindow')
    await cmd('文件', 'newWindow')
    await waitUntil(() => pages().length >= 2, 9500)
    const aux = pages().find((p) => p !== page)
    await aux.locator('#tabs .selected').waitFor({ timeout: 8000 })
    check(
      'isolated new window',
      !(await aux.locator('#tabs').innerText()).includes('study.md') &&
        (await aux.locator('#tabs .tab').count()) === 1,
    )
    await aux.locator('.cm-content').focus()
    await aux.keyboard.insertText('窗口草稿')
    await waitUntil(
      () =>
        fs.existsSync(path.join(base, 'InkFoldData')) &&
        fs.readdirSync(path.join(base, 'InkFoldData')).some((v) => v.startsWith('session-aux-')),
    )
    await quit(aux)
    await waitUntil(() => pages().length === 1)
    check(
      'separate window draft',
      fs
        .readdirSync(path.join(base, 'InkFoldData'))
        .some(
          (n) =>
            n.startsWith('session-aux-') &&
            fs.readFileSync(path.join(base, 'InkFoldData', n), 'utf8').includes('窗口草稿'),
        ),
    )
    await page.bringToFront()
  })

  await group('treeNew', async () => {
    await gotoTab('study.md')
    await enterMode('edit')
    await key('Control+Shift+3')
    const top = el('#sideBody .sideHeader')
    await top.locator('button[data-cmd=treeCreate]').click()
    await el('#modal [value=dir]').check()
    await el('#response').fill('专栏')
    await el('#modal .primary').click()
    const dir = el('#tree [data-directory]').filter({ hasText: '专栏' }).first()
    await dir.waitFor()
    check('create local folder', fs.statSync(file('专栏')).isDirectory())
    await dir.click({ button: 'right' })
    await el('#popup [data-tree=newHere]').click()
    await el('#response').fill('周记')
    await el('#modal .primary').click()
    await el('#tabs .selected[title$="周记.md"]').waitFor()
    await waitUntil(() => content.evaluate((e) => document.activeElement === e))
    await type('这份周记写于墨栖。')
    await key('Control+s')
    const saved = file('专栏/周记.md')
    await waitUntil(() => fs.existsSync(saved) && fs.readFileSync(saved, 'utf8').includes('写于墨栖'))
    check(
      'create document, type and save',
      await el('#tree .treeEntry.active')
        .innerText()
        .then((s) => s.includes('周记.md')),
    )
    await dir.click({ button: 'right' })
    await el('#popup [data-tree=newHere]').click()
    await el('#response').fill('周记.md')
    await el('#modal .primary').click()
    await waitUntil(async () => (await el('#toast').textContent()).includes('同名'))
    check('duplicate name keeps existing file', fs.readFileSync(saved, 'utf8').includes('写于墨栖'))
    await settings('settings')
    await option('treeOrder', 'reverse')
    await option('listOrder', 'bytes')
    await done()
    await el('#tree .treeEntry[data-path]').first().waitFor()
    const order = await el('#tree > div > .treeEntry[data-path]').allTextContents()
    check(
      'tree name order',
      order.length > 2 &&
        order.every((v, i) => i === 0 || v.localeCompare(order[i - 1], 'zh-CN', { numeric: true }) <= 0),
      order,
    )
    await key('Control+Shift+2')
    await el('#articles button').first().waitFor()
    check(
      'file list independent by size',
      (await el('#articles button').first().innerText()).includes('languages.md'),
      await el('#articles button').first().innerText(),
    )
    await key('Control+Shift+3')
    await dir.waitFor()
    const item = el('#tree [data-path$="search.txt"]').first()
    await item.dragTo(dir)
    await el('#modal[open] button[value=move]').click()
    await waitUntil(() => fs.existsSync(file('专栏/search.txt')))
    check('confirmed move by dragging', !fs.existsSync(file('search.txt')))
    await cmd('文件', 'undoMove', 'fileActions')
    await el('#modal button[value=undo]').click()
    await waitUntil(() => fs.existsSync(file('search.txt')))
    check(
      'undo local move',
      !fs.existsSync(file('专栏/search.txt')) &&
        fs.readFileSync(file('search.txt'), 'utf8').includes('Run42'),
    )
    await shot('tree')
  })
  await group('images', async () => {
    await enterMode('edit')
    await openFile('image-note.md')
    await enterMode('preview')
    const photo = el('#preview img[data-image][src]').first()
    await photo.click({ button: 'right' })
    await el('#movePhoto').click()
    await el('#picturePath').fill('配图 1.png')
    await el('#modal button[value=copy]').click()
    await waitUntil(() =>
      fs.readFileSync(file('image-note.md'), 'utf8').includes(encodeURIComponent('配图 1')),
    )
    await el('#preview img[data-image*="%20"][src]').first().waitFor()
    check(
      'copy and relink image, original preserved',
      fs.existsSync(file('picture.png')) &&
        fs.readFileSync(file('配图 1.png')).equals(fs.readFileSync(file('picture.png'))),
    )
    await photo.click({ button: 'right' })
    await el('#movePhoto').click()
    await el('#picturePath').fill('重命名.png')
    await el('#modal button[value=move]').click()
    await waitUntil(() =>
      fs.readFileSync(file('image-note.md'), 'utf8').includes(encodeURIComponent('重命名')),
    )
    const raw = fs.readFileSync(file('image-note.md'), 'utf8')
    check(
      'move image updates all references but not code',
      raw.split(encodeURIComponent('重命名')).length === 3 &&
        raw.includes('![例](picture.png)') &&
        !fs.existsSync(file('配图 1.png')),
      raw,
    )
    await photo.click({ button: 'right' })
    await el('#trashPhoto').click()
    await el('#modal .dismiss').click()
    check('cancel recycle has no side effect', fs.existsSync(file('重命名.png')))
    await enterMode('edit')
  })
  let published
  const bundle = async (ids, sample = 'study.md', record = '') => {
    await gotoTab(sample)
    await el('#actions [data-menu="导出"]').click()
    await el('#popup [data-cmd=multiExport]').click()
    if (!ids) await el('#allFormats').check()
    else {
      await el('#allFormats').check()
      await el('#allFormats').uncheck()
      for (const id of ids) await el('[data-format="' + id + '"]').check()
    }
    const count = await el('#manyFormats :checked').count()
    assert.equal(count, ids?.length || 13)
    await el('#modal .primary').click()
    await el('dialog[open] #exportLocation').waitFor({ timeout: 95000 })
    const dir = await el('#exportLocation').textContent()
    const report = await el('#modal').innerText()
    const emitted = fs.readdirSync(dir)
    if (record) save(record, { dir, report, emitted })
    else if (!ids || ids.length > 1) {
      await shot('export')
      published = dir
      save('exports', { dir, report, emitted })
    } else save(ids[0] === 'pdf' ? 'landscape' : 'jpeg', { dir, report, emitted })
    await el('#modal .primary').click()
    check(
      'batch ' + count + ' formats in new directory',
      path.dirname(dir) === work &&
        emitted.length === count &&
        emitted.every((f) => fs.statSync(path.join(dir, f)).size > 120),
      { emitted, report },
    )
    return dir
  }
  const context = {
    base,
    file,
    exe,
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
    gotoTab,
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
    pages,
    quit,
  }
  await delta(context)
  await delivery(context)
  await filing(context)
  await group('exports', async () => {
    await enterMode('edit')
    await gotoTab('study.md')
    await settings('exportOptions')
    await toggle('usePandoc', false)
    await toggle('exportOutline')
    await toggle('readPublishing', false)
    await toggle('exportFront')
    await option('printPaper', 'A4')
    const footer = el('input[data-option=printFooter]')
    await footer.fill('InkFold {title} {page} / {pages}')
    await footer.blur()
    await done()
    await bundle()
    const files = [
      'html',
      'plain.html',
      'docx',
      'pdf',
      'png',
      'odt',
      'epub',
      'rtf',
      'opml',
      'tex',
      'textile',
      'wiki',
      'rst',
    ]
    check(
      'expected file extensions',
      files.every((ext) => fs.existsSync(path.join(published, 'study.' + ext))),
    )
  })
  if (groups !== 'all')
    await group('exchange', async () => {
      await enterMode('edit')
      await gotoTab('study.md')
      await settings('exportOptions')
      await toggle('usePandoc', false)
      await toggle('exportOutline')
      await done()
      await bundle(['docx', 'epub', 'odt', 'html', 'htmlPlain', 'opml', 'rtf', 'tex'])
    })
  await group('jpeg', async () => {
    await settings('exportOptions')
    await option('imageType', 'jpg')
    await option('imageWidth', '800')
    await done()
    const dir = await bundle(['imageExport'])
    check('alternate JPEG format', fs.existsSync(path.join(dir, 'study.jpg')) && dir !== published)
  })
  await group('landscape', async () => {
    await settings('exportOptions')
    await option('printPaper', 'A5')
    await toggle('printLandscape')
    await option('printMargins', 'narrow')
    await done()
    const dir = await bundle(['pdf'])
    check('A5 landscape PDF created', fs.existsSync(path.join(dir, 'study.pdf')))
  })
  const sourceDir = process.env.INKFOLD_FIELD_IMPORT
  if (
    !published &&
    sourceDir &&
    path.resolve(sourceDir).startsWith(path.resolve('output/playwright') + path.sep)
  )
    published = sourceDir
  const verifyImport = async (filename, expected) => {
    const title = path.parse(filename).name + '.md'
    const before = await el('#tabs .tab').count()
    const output = spawnSync(exe, [filename], { cwd: base, windowsHide: true, timeout: 9000 })
    if (output.error) throw output.error
    const selected = el('#tabs .selected[title="' + title + '"]')
    await selected.locator('.unsaved').waitFor({ timeout: 9000 })
    assert.equal(await el('#tabs .tab').count(), before + 1, 'New Markdown tab expected')
    const engine = await el('#toast').textContent()
    assert(engine.includes('内置'), 'Expected native import, saw ' + engine)
    const snapshot = path.join(base, 'InkFoldData', 'session.json')
    let doc
    await waitUntil(() => {
      try {
        const snap = JSON.parse(fs.readFileSync(snapshot, 'utf8'))
        doc = snap.items[snap.active]
        return doc?.name === title && !doc.path && !!doc.text
      } catch {
        return false
      }
    }, 7800)
    check(
      'import ' + path.basename(filename) + ' as editable draft',
      expected.every((word) => doc.text.includes(word)),
      {
        length: doc.text.length,
        head: doc.text.slice(0, 100),
        end: doc.text.slice(-80),
        media: (doc.text.match(/data:image\//g) || []).length,
      },
    )
    const ext = filename.endsWith('.plain.html') ? 'plain.html' : path.extname(filename).slice(1)
    save('imported-' + ext, { text: doc.text.replace(/data:image\/[^)]+/g, '[image]') })
    if (['csv', 'tsv'].includes(ext)) return
    const codes = [
      'javascript',
      'rust',
      'sql',
      'python',
      'json',
      'powershell',
      'html',
      'mermaid',
      'sequence',
      'flow',
    ]
    const missing = codes.filter((id) => !doc.text.includes('```' + id + '\n'))
    const facts = {
      missing,
      indent: doc.text.includes('def total(items):\n    return sum(items)'),
      charts: ['A[输入] --> B[计算]', 'Reader->Writer: Check', 's->op->e'].every((v) => doc.text.includes(v)),
      tasks: ['- [x] 记录正文', '- [ ] 检查结果'].every((v) => doc.text.includes(v)),
      formula:
        doc.text.split('a+b+c').length === 2 &&
        doc.text.includes('\\sum_{i=1}^{3}i=6') &&
        doc.text.includes('\\dv{f}{x}'),
      photo: ext === 'opml' || doc.text.includes('data:image/png;base64,'),
      front: doc.text.startsWith('---\ntitle: ') && doc.text.includes('author: InkFold'),
      source: doc.text.includes('<section aria-label="测试"><strong>中文 &amp; English</strong></section>'),
    }
    check(
      'round trip ' + ext + ' code, charts, tasks, formulas and structure',
      !missing.length && Object.values(facts).every(Boolean),
      facts,
    )
    const structure = {
      toc: (doc.text.match(/^\[TOC\]$/gm) || []).length === 1,
      note: doc.text.includes('是否相同。[^1]') && doc.text.includes('[^1]: 本例仅供排版和写作验证。'),
      tip: doc.text.includes('> [!TIP]\n> 同时保留缩进和空行。'),
      align: /^\| :--- \| ---: \|$/m.test(doc.text),
      title: /^# 在不同语言之间记录同一次求和$/m.test(doc.text),
      section: /^## 实现与检查$/m.test(doc.text),
      noDuplicate: doc.text.split('本例仅供排版和写作验证。').length === 2,
    }
    check(
      'round trip ' + ext + ' heading hierarchy, TOC, footnote, callout and alignment',
      Object.values(structure).every(Boolean),
      structure,
    )
  }
  for (const ext of ['csv', 'tsv', 'docx', 'odt', 'epub', 'html', 'plain.html', 'opml']) {
    if (groups !== 'all' && !groups.split(',').some((g) => ['imports', 'import-' + ext].includes(g))) continue
    await group('import-' + ext, async () => {
      if (ext === 'csv') return verifyImport(file('data.csv'), ['姓名', '小明,同学', '42', '|'])
      if (ext === 'tsv') return verifyImport(file('sheet.tsv'), ['物品', '签字笔', '21', '|'])
      if (!published) throw Error('Use an exported sample for the import test')
      const filename = file('read-' + ext + '.' + ext)
      fs.copyFileSync(path.join(published, 'study.' + ext), filename, fs.constants.COPYFILE_EXCL)
      await verifyImport(filename, ['在不同语言之间记录同一次求和', '本地校核结束', '结果'])
    })
  }
  await group('persistence', async () => {
    await gotoTab('study.md')
    check(
      'original sample remains unchanged',
      fs
        .readFileSync(file('study.md'), 'utf8')
        .startsWith(fs.readFileSync('examples/代码与写作对照.md', 'utf8').replace(/\r/g, '')),
    )
    await enterMode('edit')
    await key('Control+Home')
    await shot('writing')
  })
} catch (e) {
  result.errors.push(String(e.stack || e).slice(0, 1200))
  await shot('unexpected').catch(() => {})
} finally {
  if (exitMode === 'close') {
    for (const p of pages().filter((p) => p !== page))
      await quit(p).catch((e) => result.errors.push(String(e)))
    await quit(page).catch((e) => result.errors.push(String(e)))
    await waitUntil(() => !pages().length || !browser.isConnected(), 6000).catch(() =>
      result.errors.push('Window did not exit cleanly'),
    )
  }
  result.ok =
    !!Object.keys(result.groups).length &&
    !result.errors.length &&
    Object.values(result.groups).every((g) => g.passed)
  save('result', result)
  console.log(
    'RESULT',
    JSON.stringify({
      ok: result.ok,
      groups: Object.keys(result.groups).length,
      checked: result.checks.length,
      failed: Object.keys(result.groups).filter((k) => !result.groups[k].passed),
      errors: result.errors,
      warnings: result.warnings.length,
    }),
  )
  await browser.close().catch(() => {})
  process.exitCode = result.ok ? 0 : 1
}
