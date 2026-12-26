import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'

export function prepareDelta(file) {
  fs.writeFileSync(file('跳转 - jump-notes.md'), '# 第一节\n\n墨🍃栖试写\n\n## 最后一节\n\n复查 复查 🖊复查\n')
  fs.writeFileSync(
    file('links.md'),
    [
      '# 链接与插图',
      '',
      '阅读[本地笔记][ref]，或[新建文章](%E6%96%B0%E9%A1%B5.md)。',
      '',
      '![纸张][photo]',
      '',
      '[ref]: jump-anchor.md#final',
      '[photo]: picture.png',
      '',
      '<details><summary>随笔</summary>',
      '',
      '这里有 **加粗** 与 [引用][ref]。',
      '',
      '</details>',
      '',
      '<table><tr><th colspan="2" onclick="void 0">字段</th></tr><tr><td>甲</td><td>乙</td></tr></table>',
      '',
      '<div onmouseenter="window.unsafe=true"><script>window.unsafe=true</script><b>保留正文</b></div>',
      '',
      '<iframe src="https://video.example.test/embed/1"></iframe>',
      '',
      '收尾。',
      '',
    ].join('\n'),
  )
  fs.writeFileSync(file('jump-anchor.md'), '# First\n\n## Final\n\n目标。\n')
  fs.writeFileSync(
    file('pictures.md'),
    '# 资源\n\n![本地](picture.png)\n\n![远端](https://img.example.test/b.png)\n\n```text\n![示意](https://img.example.test/in-code.png)\n```\n',
  )
  fs.writeFileSync(
    file('发行样稿.md'),
    [
      '---',
      'title: "离线出版"',
      'author: 小墨',
      'tags:',
      '  - 本地',
      '  - 纸张',
      'description: 样稿 <script>',
      'header: "InkFold \${author}"',
      'footer: "page \${pageNo} / \${pageCount}"',
      '---',
      '',
      '# 春日录音',
      '',
      '<audio controls src="room.wav"></audio>',
      '',
      '结尾。',
      '',
    ]
      .join('\n')
      .replaceAll('\\$', '$'),
  )
  // 0.25 s of local PCM silence. Do not touch the microphone or system volume.
  const wav = Buffer.alloc(44 + 4000)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(4000, 40)
  fs.writeFileSync(file('room.wav'), wav)
  const ff = spawnSync(
    'ffmpeg.exe',
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x246a62:s=80x48:r=5:d=0.4',
      '-an',
      '-c:v',
      'libvpx',
      '-pix_fmt',
      'yuv420p',
      file('ink.webm'),
    ],
    { windowsHide: true, timeout: 8000 },
  )
  if (!ff.status && !ff.error && fs.existsSync(file('ink.webm')))
    fs.appendFileSync(file('发行样稿.md'), '\n<video controls width="200"><source src="ink.webm"></video>\n')
}
export async function delta({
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
}) {
  const selected = (name) => el('#tabs .selected[title$="' + name + '"]')
  const isAt = async (line, column) =>
    (await el('#position').textContent()) === '行 ' + line + '，列 ' + column
  const external = (...args) => {
    const r = spawnSync(exe, args, { cwd: base, windowsHide: true, timeout: 9000 })
    assert.equal(r.status, 0, String(r.error || 'forwarded open failed'))
  }
  const quick = async (q) => {
    await key('Control+p')
    await el('#query').fill(q)
    await el('#commands button.active').waitFor()
    await key('Enter')
    await el('#modal[open]').waitFor({ state: 'hidden' })
  }
  await group('navigation', async () => {
    await enterMode('edit')
    await gotoTab('study.md')
    const name = '跳转 - jump-notes.md'
    await key('Control+p')
    await el('#query').fill('jmpnts:3:4')
    await el('#commands button.active[title$="' + name + '"]').waitFor()
    await key('Enter')
    await selected(name).waitFor()
    await waitUntil(() => isAt(3, 4))
    check('fuzzy file and one-based UTF-16 column', true)
    await quick('#最后')
    await waitUntil(() => isAt(5, 1))
    check('quick heading jump', true)
    await key('Control+g')
    await el('#response').fill('3：3')
    await key('Enter')
    await waitUntil(() => isAt(3, 2))
    check('position avoids splitting surrogate', true)
    await enterMode('preview')
    external('--goto', file(name) + ':7:4')
    await active.locator('.cm-content').waitFor()
    await waitUntil(() => isAt(7, 4))
    check('existing desktop instance accepts --goto from preview', (await selected(name).count()) === 1)
    await key('Control+f')
    const find = active.locator('input[name=search]')
    await find.fill('复查')
    await waitUntil(async () => (await active.locator('.ink-results').textContent()) === '3 处')
    await find.press('Enter')
    await waitUntil(async () => /^\d \/ 3 处$/.test(await active.locator('.ink-results').textContent()))
    await shot('search-count')
    check('in-document match index and total', true)
    await key('Control+f')
    await find.waitFor({ state: 'hidden' })
    await key('Control+h')
    await active.locator('.cm-search input[name=replace]').fill('核对')
    await active.locator('.cm-search button[name=replaceAll]').click()
    await waitUntil(async () => (await content.innerText()).includes('核对 核对 🖊核对'))
    await key('Escape')
    await content.focus()
    await key('Control+z')
    await waitUntil(async () => (await content.innerText()).includes('复查 复查 🖊复查'))
    check('replace from input events and undo all matches', true)
    await key('Control+Shift+f')
    await el('#regexp').uncheck()
    await el('#wholeWord').uncheck()
    await el('#folderQuery').fill('复查')
    await key('Enter')
    const hits = el('#hits button[data-hit]').filter({ hasText: name })
    await waitUntil(async () => (await hits.count()) === 3)
    await hits.last().click()
    await waitUntil(async () => (await el('#count').textContent()).includes('已选 2'))
    check(
      'folder search returns all three matches on one line',
      await isAt(7, 11),
      await el('#position').textContent(),
    )
    await newDoc()
    const draft = await el('#tabs .selected').getAttribute('title')
    await type('草稿定位')
    await gotoTab(name)
    await quick(draft + ':1:3')
    await waitUntil(() => isAt(1, 3))
    check('open unsaved tab by name and column', (await selected(draft).count()) === 1)
    await cmd('文件', 'recent')
    await el('#query').fill('jump-notes')
    await el('#commands .forget-recent').first().click()
    check(
      'forget recent entry without removing file',
      (await el('#commands button').count()) === 0 && fs.existsSync(file(name)),
    )
    await done()
  })
  await group('tabs', async () => {
    await enterMode('edit')
    await openFile('jump-anchor.md')
    await openFile('links.md')
    const activeBefore = await el('#tabs .selected').getAttribute('title')
    const index = async () => await el('#tabs .selected').evaluate((n) => Number(n.dataset.tab))
    const start = await index()
    await el('#tabs .selected').click({ button: 'right' })
    await el('#popup [data-tab-action=leftOne]').click()
    check(
      'move current tab without changing document',
      (await index()) === start - 1 && (await el('#tabs .selected').getAttribute('title')) === activeBefore,
    )
    await el('#tabs .selected').dragTo(el('#tabs .tab[data-tab="' + start + '"]'))
    check('drag reorder tabs', (await index()) === start)
    await newDoc()
    await type('不要丢失的草稿')
    const dirty = await el('#tabs .selected').getAttribute('title')
    await el('#tabs .tab[title$="links.md"]').click({ button: 'right' })
    await el('#popup [data-tab-action=right]').click()
    await el('#modal[open] [value="discard"]').waitFor()
    await done()
    check(
      'cancel group close preserves draft',
      (await selected(dirty).count()) === 1 && (await source()).includes('不要丢失的草稿'),
    )
    await enterMode('edit')
  })
  await group('links', async () => {
    await enterMode('edit')
    await openFile('links.md')
    await key('Control+Home')
    await active.locator('a[href="jump-anchor.md#final"]').first().waitFor()
    await active.locator('img[data-image="picture.png"][src]').waitFor()
    check(
      'live reference links and pictures',
      await active
        .locator('img[data-image]')
        .first()
        .evaluate((n) => n.naturalWidth === 1),
    )
    const details = active.locator('details')
    await details.locator('summary').click()
    await details.locator('strong').waitFor()
    check(
      'collapsible block with blank lines, Markdown and references',
      (await details.locator('a[href]').count()) === 1,
    )
    await shot('links')
    await enterMode('preview')
    const preview = el('#preview')
    check(
      'structural HTML without executable attributes',
      (await preview.locator('th[colspan="2"]').count()) === 1 &&
        (await preview.locator('script,iframe,[onclick],[onmouseenter]').count()) === 0 &&
        !(await page.evaluate(() => window.unsafe)) &&
        (await preview.locator('.external-media a').count()) === 1,
    )
    check(
      'reference inside details in preview',
      (await preview.locator('details a[href="jump-anchor.md#final"]').count()) === 1,
    )
    await preview.locator('a[href="jump-anchor.md#final"]').first().click()
    await selected('jump-anchor.md').waitFor()
    await gotoTab('links.md')
    await preview.locator('a').filter({ hasText: '新建文章' }).first().click()
    await el('#modal[open] [value=create]').waitFor()
    check('link requires confirmation before creation', !fs.existsSync(file('新页.md')))
    await el('#modal .primary').click()
    await selected('新页.md').waitFor()
    check('confirmed local link creates only intended file', fs.statSync(file('新页.md')).size === 0)
    await enterMode('edit')
    external('--new-in', path.join(base, 'article'))
    await el('#response').fill('右键新建')
    await el('#modal .primary').click()
    await selected('右键新建.md').waitFor()
    check('Explorer command opens naming dialog and creates document', fs.existsSync(file('右键新建.md')))
  })
  await group('codeDelta', async () => {
    await newDoc()
    await type('```py')
    await key('Enter')
    await type('if ready:')
    await key('Enter')
    const body = async () => (await active.locator('.if-code-body').allTextContents()).join('\n')
    check('python alias indentation', (await body()) === 'if ready:\n    ', await body())
    await key('Backspace')
    check('Backspace removes one indentation level', (await body()) === 'if ready:\n', await body())
    await key('Tab')
    await type('print("🖊")')
    const before = await body()
    await key('Control+a')
    await key('Control+Alt+/')
    check(
      'toggle comments with indentation',
      (await body()) === '# if ready:\n    # print("🖊")',
      await body(),
    )
    await cmd('段落', 'toggleCodeComment', 'codeActions')
    check('toggle back and preserve selection', (await body()) === before, await body())
    const copied = await content.evaluate((n) => {
      const data = new DataTransfer()
      n.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
      return data.getData('text/plain')
    })
    check('code Ctrl+A and copy as plain source', copied === before, copied)
    await key('ArrowRight')
    await key('Control+Enter')
    await type('接着写。')
    await key('Enter')
    await type('```javascript')
    await key('Enter')
    await type('function sum(items) {\nreturn items.length\n}')
    await settings('codeOptions')
    await toggle('codeShiftAuto')
    await done()
    await content.focus()
    await key('Control+a')
    await key('Shift+Tab')
    await waitUntil(async () => (await body()).includes('\n    return items.length'))
    check('Shift+Tab autoindent selected code', true)
    await key('Control+Alt+/')
    check(
      'JavaScript uses //',
      (await body()).startsWith('// function sum') && (await body()).includes('    // return'),
    )
    await key('Control+z')
    await shot('code-delta')
    const text = await source()
    check(
      'comment undo and integrity of both fences',
      text.includes('```py\n' + before + '\n```') &&
        text.includes('接着写。') &&
        text.includes('\n    return items.length\n}\n```'),
      text,
    )
    await settings('codeOptions')
    await toggle('codeShiftAuto', false)
    await done()
    await enterMode('edit')
  })
  await group('themes', async () => {
    await settings('theme')
    await el('#cssFile').setInputFiles(path.resolve('examples/靛青.css'))
    await el('[data-skin=css-0].chosen').waitFor()
    await el('#cssFile').setInputFiles({
      name: '暖棕.css',
      mimeType: 'text/css',
      buffer: Buffer.from(':root[data-theme=custom]{--accent:#752617}'),
    })
    await el('[data-skin=css-1].chosen').waitFor()
    const color = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
    check('second user theme applied', (await color()) === '#752617', await color())
    await el('[data-skin=css-0]').click()
    check('saved CSS switches back to first theme', (await color()) === '#4658a5', await color())
    await el('#removeCSS').click()
    check('remove one CSS entry only', (await el('[data-skin^=css-]').count()) === 1)
    await el('[data-skin=system]').click()
    check(
      'Windows color preference',
      await page.evaluate(
        () =>
          document.documentElement.dataset.theme ===
          (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'light'),
      ),
    )
    await el('[data-skin=light]').click()
    await done()
  })
  await group('transferGuard', async () => {
    await enterMode('edit')
    await openFile('pictures.md')
    const requests = []
    const record = (r) => {
      if (r.url().startsWith('https://img.example.test/')) requests.push(r.url())
    }
    page.on('request', record)
    await cmd('格式', 'downloadImages')
    await el('#modal [value=options]').waitFor()
    check('no transfer until enabled', (await el('#transfers').count()) === 0)
    await done()
    await settings('settings')
    await toggle('allowTransfers')
    await done()
    for (const [id, part] of [
      ['downloadImages', 'b.png'],
      ['uploadImages', 'picture.png'],
    ]) {
      await cmd('格式', id)
      await el('#transfers').waitFor()
      check(
        id + ' lists one resource, no code example, none selected',
        (await el('#transfers input').count()) === 1 &&
          (await el('#transfers').textContent()).includes(part) &&
          (await el('#modal button[value=send]').isDisabled()),
      )
      await el('#allPictures').check()
      check(
        id + ' confirmation enabled only after selection',
        await el('#modal button[value=send]').isEnabled(),
      )
      // Never send anything in this test.
      await done()
    }
    await settings('settings')
    await toggle('allowTransfers', false)
    await done()
    page.off('request', record)
    check(
      'cancel preserves source, no remote WebView requests',
      !requests.length && !(await el('#tabs .selected .unsaved').count()),
    )
  })
  await group('publication', async () => {
    await enterMode('edit')
    await openFile('发行样稿.md')
    await enterMode('preview')
    const root = el('#preview')
    const video = fs.existsSync(file('ink.webm'))
    check(
      'local players need explicit action',
      (await root.locator('figure.ink-media button').count()) === (video ? 2 : 1) &&
        !(await root.locator('audio,video').count()),
      { video },
    )
    await root.getByRole('button', { name: '载入音频' }).click()
    await waitUntil(async () => await root.locator('audio').evaluate((n) => n.readyState >= 1))
    check(
      'WAV decoded, no autoplay',
      await root.locator('audio').evaluate((n) => n.paused && n.duration === 0.25),
    )
    if (video) {
      await root.getByRole('button', { name: '载入视频' }).click()
      await waitUntil(async () => await root.locator('video').evaluate((n) => n.readyState >= 1))
      check(
        'WebM video dimensions, no autoplay',
        await root.locator('video').evaluate((n) => n.paused && n.videoWidth === 80 && n.videoHeight === 48),
      )
    }
    await shot('media')
    await enterMode('edit')
    await settings('exportOptions')
    await toggle('readPublishing')
    await toggle('exportMedia')
    await toggle('exportFront', false)
    await option('printPaper', 'Letter')
    await el('[data-option=htmlEpilog]').fill('© {author} · {title}')
    await el('#profileLabel').fill('随笔')
    await el('#captureProfile').click()
    await option('printPaper', 'A4')
    await el('[data-profile="0"]').click()
    check(
      'restore saved layout without losing file settings',
      (await el('[data-option=printPaper]').inputValue()) === 'Letter' &&
        (await el('[data-toggle=readPublishing]').isChecked()),
    )
    await done()
    const dir = await bundle(['html', 'pdf', 'docx'], '发行样稿.md', 'publication')
    const html = fs.readFileSync(path.join(dir, '发行样稿.html'), 'utf8')
    check(
      'metadata and offline audio/video in exported HTML',
      html.includes('<title>离线出版</title>') &&
        html.includes('content="本地, 纸张"') &&
        html.includes('data:audio/wav;base64,') &&
        (!video || html.includes('data:video/webm;base64,')) &&
        html.includes('© 小墨 · 离线出版') &&
        !html.includes('<script>') &&
        !html.includes('class="frontmatter"'),
    )
    const zip = unzipSync(fs.readFileSync(path.join(dir, '发行样稿.docx')))
    const info = strFromU8(zip['docProps/core.xml'])
    check('Word metadata', info.includes('小墨') && info.includes('离线出版') && info.includes('本地, 纸张'))
    await settings('exportOptions')
    await toggle('readPublishing', false)
    await toggle('exportMedia', false)
    await toggle('exportFront')
    await option('printPaper', 'A4')
    await el('[data-option=htmlEpilog]').fill('')
    await el('[data-option=htmlEpilog]').blur()
    await done()
    await gotoTab('study.md')
  })
}
