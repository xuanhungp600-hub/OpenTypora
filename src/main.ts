import './style.css'
import { enlarge } from './editor-widgets'
import { showVersions } from './versions'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import {
  desktop,
  invoke,
  saveAs,
  open,
  pick,
  filename,
  folder,
  extensions,
  listDocuments,
  readImage,
  to64,
  nativeOnly,
} from './bridge'
import {
  $,
  $$,
  esc,
  button,
  icon,
  error,
  toast,
  panel,
  promptText,
  dialog,
  popup,
  showPopup,
  hidePopup,
} from './ui'
import { menus, names, prefs, keys, caption, keyName, apply, savePrefs, settings, runPlugin } from './config'
import {
  current,
  tabs,
  root,
  create,
  events,
  select,
  load,
  reopen,
  jump,
  insert,
  saveDoc,
  saveAll,
  reload,
  closeTab,
  dirty,
  markDirty,
  restore,
  mayQuit,
  showGuide,
  setRoot,
  checkExternal,
  type Tab,
} from './documents'
import { refresh, outline, choose, mark, initSide } from './side'
import { render, enhance, headings } from './render'

import { completionStatus } from '@codemirror/autocomplete'
import { findNext, findPrevious } from '@codemirror/search'
import { centerCaret } from './assist'
import { linkEditor, tablePicker } from './insert'
import { copyMarkdown, onCopy, onPaste } from './clipboard'

const win = desktop ? getCurrentWindow() : null
let mode: 'source' | 'preview' | 'edit' = 'edit',
  busy = false,
  closing = false
let timer = 0,
  words = '',
  plainPasteUntil = 0
const bar = $('#tabs')
const go = (name: string) => void run(name).catch(error)
const formatCommands = [
  'undo',
  'redo',
  '-',
  'paragraph',
  '-',
  'bold',
  'italic',
  'underline',
  'strike',
  'highlight',
  'code',
  '-',
  'quote',
  'ul',
  'ol',
  'task',
  '-',
  'link',
  'image',
  'table',
  'fence',
  'math',
  'mermaid',
]
const tool = (id: string) =>
  id === '-'
    ? '<i class="separator"></i>'
    : id === 'paragraph'
      ? `<button id="para" data-menu="段落">段落 ${icon('down', 13)}</button>`
      : button(id, caption(id))
const page = $('#pages'),
  preview = $('#preview')
function chrome() {
  $('#menus').innerHTML = Object.keys(menus)
    .map((s) => `<button data-menu="${s}">${s}</button>`)
    .join('')
  $('#frame').innerHTML =
    button('min', '最小化') + button('max', '最大化或还原') + button('quit', '关闭', 'close')
  $('#sideToggle').innerHTML = button('sidebar', caption('sidebar'))
  $('#newTab').innerHTML = button('new', caption('new'), 'plus')
  $('#actions').innerHTML =
    button('save', caption('save')) +
    `<button title="导出" aria-label="导出" data-menu="导出">${icon('export')}</button>` +
    button('focus', caption('focus'))
  $('#tools').innerHTML = formatCommands.map(tool).join('')
  $('#modes').innerHTML = ['edit', 'source', 'preview']
    .map((id) =>
      button(
        id,
        caption(id),
        id,
        ({ edit: '写作', source: '源码', preview: '预览' } as Record<string, string>)[id],
        id === mode ? 'active' : '',
      ),
    )
    .join('')
  $('#tools').hidden = !prefs.toolbar || mode === 'preview'
  if (current) {
    if (mode === 'preview') reveal()
    else centerCaret(current.writer.view)
  }
  refresh()
}
function tabBar() {
  if (!current) return
  bar.innerHTML = tabs
    .map(
      (t, i) =>
        `<div class="tab ${current === t ? 'selected' : ''}" role="tab" aria-selected="${current === t}" tabindex="0" data-tab="${i}" title="${esc(t.path || t.name)}">${icon('open', 15)}<span>${esc(t.name)}</span><button class="tabClose ${dirty(t) ? 'unsaved' : ''}" aria-label="关闭 ${esc(t.name)}">${icon('close', 14)}</button></div>`,
    )
    .join('')
  for (const b of $$('.tab', bar)) {
    const t = tabs[Number(b.dataset.tab)]
    b.onclick = (e) => {
      if ((e.target as Element).closest('button')) closeTab(t).catch(error)
      else select(t)
    }
    b.onauxclick = (e) => {
      if (e.button === 1) closeTab(t).catch(error)
    }
    b.onkeydown = (e) => {
      if (e.key === 'Enter') select(t)
    }
  }
  $('.selected', bar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const title = (dirty(current) ? '● ' : '') + current.name
  $('#title').textContent = title
  document.title = title + ' — 墨栖 InkFold'
  win?.setTitle(document.title).catch(error)
  status()
}
bar.onwheel = (e) => {
  if (e.deltaY) {
    bar.scrollLeft += e.deltaY
    e.preventDefault()
  }
}
function status() {
  if (!current) return
  const t = current
  $('#leftStatus').innerHTML = t.external
    ? button('reload', '从磁盘重新读取', 'warn', '磁盘已变化', 'danger')
    : button(
        'save',
        t.path || '保存到本地',
        dirty(t) ? 'save' : 'check',
        dirty(t) ? '未保存' : t.path ? '已保存' : t.isGuide ? '使用指南' : '本地草稿',
      )
  $('#rightStatus').innerHTML =
    `<button data-cmd="goto" id="position"></button><button data-menu="编码">${esc(t.encoding) + (t.bom ? ' BOM' : '')}</button><button data-menu="换行">${esc(t.eol)}</button>${button('toolbar', '显示或隐藏格式栏', 'toolbar')}${button('settings', '偏好设置')}`
  $('#rightStatus').insertAdjacentHTML(
    'afterbegin',
    `<button data-cmd="typewriter" id="typeToggle" title="${esc(caption('typewriter'))}" aria-label="打字机模式">${icon('typewriter')}</button>`,
  )
  cursor()
}
function cursor() {
  if (!current) return
  const s = current.writer.view.state
  const selection = s.selection.main
  const line = s.doc.lineAt(selection.head)
  $('#position').textContent = `行 ${line.number}，列 ${selection.head - line.from + 1}`
  $('#count').textContent = (selection.empty ? '' : `已选 ${selection.to - selection.from} · `) + words
  mark()
}
function updateStats() {
  const text = current.text
  const count =
    text.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{Script=Latin}\p{Script=Cyrillic}\p{N}_]+|[\p{L}]/gu,
    )?.length ?? 0
  words = `${count.toLocaleString()} 字 · ${Math.max(1, Math.ceil(count / 400))} 分钟阅读`
  cursor()
  outline()
}
let previewTarget = 0
let entryScroll = 0
function previewAnchor(node: Element | null) {
  if (!node) return
  node.scrollIntoView({ block: 'start' })
  previewTarget = Number(node.closest<HTMLElement>('[data-line]')?.dataset.line) || 0
  entryScroll = preview.scrollTop
}
function readingLine() {
  if (Math.abs(preview.scrollTop - entryScroll) < 4) return previewTarget
  const y = preview.getBoundingClientRect().top + Math.min(110, preview.clientHeight * 0.2)
  let line = 0
  for (const item of preview.querySelectorAll<HTMLElement>('[data-line]')) {
    if (item.getBoundingClientRect().top > y) break
    line = Number(item.dataset.line) || line
  }
  return line
}
preview.addEventListener('dblclick', (e) => {
  const target = e.target as HTMLElement
  if (mode !== 'preview' || target.closest('a,button,input')) return
  if (target instanceof HTMLImageElement) {
    enlarge(target)
    return
  }
  const item = target.closest<HTMLElement>('[data-line]')
  if (!item) return
  previewTarget = Number(item.dataset.line)
  entryScroll = preview.scrollTop
  window.getSelection()?.removeAllRanges()
  changeMode('edit')
})
function reveal() {
  if (!current) return
  page.hidden = mode === 'preview'
  preview.hidden = !page.hidden
  $('#tools').hidden = !prefs.toolbar || mode === 'preview'
  for (const b of $$('#modes button')) b.classList.toggle('active', b.dataset.cmd === mode)
  if (mode === 'preview') {
    const node = document.createElement('article')
    node.className = 'prose'
    node.innerHTML = render(current.text)
    preview.replaceChildren(node)
    const state = current.writer.view.state
    const line = state.doc.lineAt(state.selection.main.head).number
    const anchor = Array.from(node.querySelectorAll<HTMLElement>('[data-line]')).findLast(
      (item) => Number(item.dataset.line) <= line,
    )
    const align = () => {
      if (anchor) anchor.scrollIntoView({ block: 'start' })
      else preview.scrollTop = 0
      entryScroll = preview.scrollTop
    }
    previewTarget = 0
    align()
    enhance(node, current.path)
      .then(() => {
        if (node.isConnected && !previewTarget && Math.abs(preview.scrollTop - entryScroll) < 4) align()
      })
      .catch(error)
  } else {
    preview.replaceChildren()
    current.writer.setSource(mode === 'source')
    current.writer.view.requestMeasure()
    current.writer.focus()
    centerCaret(current.writer.view)
  }
}
function goto(line: number) {
  if (mode === 'preview') {
    const h = headings(current.text).find((h) => h.line === line)
    if (h) {
      previewAnchor(preview.querySelector('#' + CSS.escape(h.id)))
      return
    }
    mode = 'edit'
    reveal()
  }
  jump(line)
}
function changeMode(m: typeof mode) {
  const target = mode === 'preview' && m !== 'preview' ? readingLine() : 0
  mode = m
  reveal()
  if (target) jump(target)
}
function menuList(ids: string[]) {
  const shortcuts = keys()
  return ids
    .map((id) => {
      if (id === '-') return '<hr>'
      const selected =
        mode === id ||
        (id === 'sidebar' && prefs.side) ||
        (id === 'toolbar' && prefs.toolbar) ||
        (id === 'typewriter' && prefs.typewriter)
      return `<button data-cmd="${esc(id)}"><i>${icon(selected ? 'check' : id, 15)}</i><span>${esc(names[id] || id)}</span><kbd>${esc(shortcuts[id] || '')}</kbd></button>`
    })
    .join('')
}
function openMenu(anchor: HTMLElement) {
  if (anchor.classList.contains('open')) {
    hidePopup()
    return
  }
  const menu = anchor.dataset.menu!
  if (menu === '编码' || menu === '换行') {
    const choices =
      menu === '编码' ? ['UTF-8', 'UTF-8 BOM', 'GBK', 'UTF-16LE', 'UTF-16BE'] : ['LF', 'CRLF', 'CR']
    showPopup(anchor, choices.map((k) => `<button data-cmd="${menu}.${k}">${k}</button>`).join(''))
  } else showPopup(anchor, menuList(menu === '导出' ? ['pdf', 'html', 'docx', 'print'] : menus[menu]))
}
async function chooser(recent = false, quick = false) {
  const done = panel(
    quick ? '快速打开' : recent ? '最近打开' : '命令面板',
    '<input id="query" type="search" placeholder="输入关键词…" autofocus><div id="commands"></div>',
  )
  const search = $<HTMLInputElement>('#query')
  const list = $('#commands')
  const paths = [...new Set([...tabs.flatMap((t) => (t.path ? [t.path] : [])), ...prefs.recent])]
  if (quick) {
    search.placeholder = '搜索文件名或路径…'
    list.classList.add('quick')
  }
  let index = 0
  const filter = () => {
    const query = search.value.trim().toLowerCase()
    const values = quick
      ? paths.map((v, i) => ['file.' + i, v])
      : recent
        ? prefs.recent.map((v, i) => ['recent.' + i, v])
        : Object.entries(names)
    list.innerHTML =
      values
        .filter(([k, v]) =>
          query.split(/\s+/).every((part) => (quick ? v : k + ' ' + v).toLowerCase().includes(part)),
        )
        .sort((a, b) =>
          quick && query
            ? Number(filename(b[1]).toLowerCase().startsWith(query)) -
              Number(filename(a[1]).toLowerCase().startsWith(query))
            : 0,
        )
        .slice(0, 150)
        .map(([k, v]) =>
          quick
            ? `<button value="${k}" title="${esc(v)}"><span>${esc(filename(v))}</span><small>${esc(folder(v))}</small></button>`
            : `<button value="${esc(k)}" title="${esc(v)}"><span>${esc(v)}</span><kbd>${esc(keys()[k] || '')}</kbd></button>`,
        )
        .join('') || '<p class="empty">没有匹配项</p>'
    index = 0
    list.firstElementChild?.classList.add('active')
  }
  filter()
  if (quick && root)
    listDocuments(root)
      .then((items) => {
        if (!search.isConnected || !dialog.open) return
        const existing = new Set(paths.map((p) => p.toLowerCase()))
        paths.push(...items.filter((p) => !existing.has(p.toLowerCase())))
        filter()
      })
      .catch(error)
  search.oninput = filter
  search.onkeydown = (e) => {
    if (e.isComposing) return
    const rows = $$('button', list)
    if (!rows.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      rows[index].click()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      rows[index].classList.remove('active')
      index = (index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      rows[index].classList.add('active')
      rows[index].scrollIntoView({ block: 'nearest' })
    }
  }
  const action = await done
  if (action.startsWith('file.')) await load(paths[Number(action.slice(5))])
  else if (action) go(action)
  else if (mode !== 'preview') current.writer.focus()
}
async function exportFile(kind: 'pdf' | 'docx' | 'html' | 'print') {
  if (busy) return
  busy = true
  const { text, path, name } = current
  try {
    const title = name.replace(/\.[^.]+$/, '')
    if (kind === 'print') {
      await (await import('./export')).printPdf(text, path, title)
      return
    }
    nativeOnly()
    const dest = await saveAs('导出 ' + kind.toUpperCase(), (path ? folder(path) : '') + title + '.' + kind, [
      kind,
    ])
    if (!dest) return
    toast('正在导出 ' + kind.toUpperCase() + '…')
    const engine = await import('./export')
    if (kind === 'pdf') {
      const release = await engine.preparePrint(text, path, title)
      try {
        await invoke('print_pdf', { path: dest })
      } finally {
        release()
      }
    } else {
      const output = await engine.makeExport(kind, text, path, title)
      await invoke('write_export', { path: dest, data: to64(output) })
    }
    toast('已导出到 ' + dest)
  } finally {
    busy = false
  }
}
async function addImage(name: string, data: string) {
  const t = current
  if (!t.path) {
    toast('请先选择 Markdown 保存位置，图片会复制到同目录的 assets 文件夹。')
    if (!(await saveDoc(t))) return
  }
  const src = await invoke<string>('import_image', { path: t.path, name, data })
  insert('![' + name.replace(/[\[\]\\]/g, '').replace(/\.[^.]+$/, '') + '](' + encodeURI(src) + ')', t)
}
async function addPath(path: string) {
  const url = await readImage(path, null)
  await addImage(filename(path), url.slice(url.indexOf(',') + 1))
}
async function paths(items: string[]) {
  for (const path of items) {
    try {
      const ext = filename(path).split('.').pop()?.toLowerCase() || ''
      if (extensions.includes(ext)) await load(path)
      else if (/^(png|jpe?g|webp|bmp|gif|avif)$/i.test(ext)) {
        if (!current) create()
        if (mode === 'preview') changeMode('edit')
        await addPath(path)
      } else {
        await invoke('list_dir', { path })
        setRoot(path)
        choose('files')
      }
    } catch (e) {
      error(e)
    }
  }
}
async function quit() {
  if (closing || !win || dialog.open) return
  if (busy) {
    toast('请等待导出完成')
    return
  }
  closing = true
  try {
    if (await mayQuit()) await win.destroy()
  } finally {
    closing = false
  }
}
async function run(id: string) {
  hidePopup()
  if (id === 'quit') return quit()
  if (id === 'min') return win?.minimize()
  if (id === 'max') return win?.toggleMaximize()
  if (!current) return
  const t = current
  if (id.startsWith('recent.')) return load(prefs.recent[Number(id.split('.')[1])])
  if (id.startsWith('编码.')) {
    t.encoding = id.split('.')[1].split(' ')[0]
    t.bom = id.endsWith('BOM') || t.encoding.startsWith('UTF-16')
    markDirty(t)
    return
  }
  if (id.startsWith('换行.')) {
    t.eol = id.split('.')[1]
    markDirty(t)
    return
  }
  switch (id) {
    case 'new':
      if (mode === 'preview') mode = 'edit'
      create()
      return
    case 'open': {
      nativeOnly()
      const files = await open({ multiple: true, filters: [{ name: 'Markdown 和文本', extensions }] })
      if (files) await paths(files)
      return
    }
    case 'folder': {
      nativeOnly()
      const path = await open({ directory: true })
      if (path) {
        setRoot(path)
        choose('files')
      }
      return
    }
    case 'detach':
      setRoot('')
      return
    case 'versions':
      if (mode === 'preview') changeMode('edit')
      return showVersions(t)
    case 'footnote': {
      if (mode === 'preview') changeMode('edit')
      const v = t.writer.view
      const pos = v.state.selection.main.to
      const end = v.state.doc.length
      const used = new Set(Array.from(t.text.matchAll(/\[\^(\d+)\]/g), (m) => m[1]))
      let id = 1
      while (used.has(String(id))) id++
      const ref = '[^' + id + ']'
      const suffix = '\n\n' + ref + ': '
      v.dispatch({
        changes: [
          { from: pos, insert: ref },
          { from: end, insert: suffix },
        ],
        selection: { anchor: end + ref.length + suffix.length },
        userEvent: 'input.footnote',
        scrollIntoView: true,
      })
      v.focus()
      return
    }
    case 'save':
      return saveDoc(t)
    case 'saveAs':
      return saveDoc(t, true)
    case 'quick':
      return chooser(false, true)
    case 'copyMarkdown':
      return copyMarkdown(t.writer.view)
    case 'nextMatch':
    case 'prevMatch':
      if (mode === 'preview') changeMode('edit')
      return (id === 'nextMatch' ? findNext : findPrevious)(t.writer.view)
    case 'saveAll':
      return saveAll()
    case 'reload':
      return reload()
    case 'refresh':
      refresh()
      return
    case 'closeTab':
      return closeTab()
    case 'reopen':
      return reopen()
    case 'nextTab':
    case 'prevTab':
      select(tabs[(tabs.indexOf(t) + (id === 'nextTab' ? 1 : -1) + tabs.length) % tabs.length])
      return
    case 'pdf':
    case 'html':
    case 'docx':
    case 'print':
      return exportFile(id)
    case 'recent':
    case 'command':
      return chooser(id === 'recent')
    case 'writing':
    case 'settings':
    case 'theme':
    case 'keys':
    case 'plugins':
      return settings(id, chrome)
    case 'sidebar':
    case 'toolbar': {
      const k = id === 'sidebar' ? 'side' : 'toolbar'
      prefs[k] = !prefs[k]
      apply()
      chrome()
      return
    }
    case 'night':
      prefs.theme = prefs.theme === 'night' ? 'light' : 'night'
      apply()
      chrome()
      return
    case 'articles':
    case 'files':
    case 'outline':
    case 'search':
    case 'workspace':
      choose(id === 'workspace' ? 'search' : id)
      return
    case 'zoomIn':
    case 'zoomOut':
    case 'reset':
      prefs.size = id === 'reset' ? 17 : Math.min(30, Math.max(12, prefs.size + (id === 'zoomIn' ? 1 : -1)))
      apply()
      return
    case 'focus':
      if (mode === 'preview') changeMode('edit')
      $('#leave').hidden = !document.body.classList.toggle('focus')
      t.writer.focus()
      centerCaret(t.writer.view)
      return
    case 'typewriter':
      if (mode === 'preview') changeMode('edit')
      prefs.typewriter = !prefs.typewriter
      apply()
      t.writer.focus()
      centerCaret(t.writer.view, true)
      toast(prefs.typewriter ? '打字机模式已开启' : '打字机模式已关闭')
      return
    case 'full':
      if (win) await win.setFullscreen(!(await win.isFullscreen()))
      return
    case 'help':
      showGuide()
      return
    case 'about':
      return panel(
        '关于墨栖',
        '<h2>InkFold 0.2.0</h2><p>一款本地优先的 Markdown 编辑器。</p><p>Rust · Tauri · CodeMirror · MIT 许可证</p><p>© 2026 InkFold contributors</p>',
        [['', '关闭']],
      )
    case 'edit':
      return changeMode('edit')
    case 'source':
    case 'preview':
      return changeMode(mode === id ? 'edit' : id)
    case 'goto': {
      const n = Number(await promptText('跳转到行', '', '输入行号'))
      if (Number.isSafeInteger(n) && n > 0) goto(n)
      return
    }
  }
  if (mode === 'preview') changeMode('edit')
  const view = t.writer.view
  const { from, to } = view.state.selection.main
  const selection = view.state.sliceDoc(from, to)
  if (id === 'table' && !/[\t\n]/.test(selection)) return tablePicker(view)
  if (id === 'link') return linkEditor(view)
  if (id === 'image') {
    nativeOnly()
    const file = await pick('插入图片', ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'avif'])
    if (file) await addPath(file)
  } else if (id === 'toc') insert('\n\n[TOC]\n\n')
  else if (id.startsWith('plugin.')) {
    const before = t.text
    const output = await runPlugin(Number(id.slice(7)), before, selection)
    if (t.text !== before || !tabs.includes(t)) throw Error('文档已有变更，已取消插件替换。')
    view.dispatch({
      changes: { from: selection ? from : 0, to: selection ? to : before.length, insert: output },
      userEvent: 'input',
    })
    t.writer.focus()
  } else t.writer.command(id)
}
document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  const menu = target.closest<HTMLElement>('[data-menu]')
  const cmd = target.closest<HTMLElement>('[data-cmd]')
  const link = target.closest('a')
  if (menu) openMenu(menu)
  else if (cmd) go(cmd.dataset.cmd!)
  else if (link) {
    e.preventDefault()
    if (mode !== 'preview' && !e.ctrlKey) return
    const url = link.getAttribute('href') || ''
    if (url.startsWith('#')) {
      const id = decodeURIComponent(url.slice(1))
      if (mode === 'preview') previewAnchor(preview.querySelector('#' + CSS.escape(id)))
      else {
        const h = headings(current.text).find((h) => h.id === id)
        if (h) jump(h.line)
      }
    } else if (/^https?:|^mailto:/i.test(url)) invoke('open_link', { url }).catch(error)
    else if (current.path && !/^[a-z]+:|^[\\/]/i.test(url)) {
      const [ref, anchor] = url.split('#')
      const path = folder(current.path) + decodeURIComponent(ref)
      if (extensions.includes(path.split('.').pop()?.toLowerCase() || ''))
        load(path)
          .then((t) => {
            const h = headings(t.text).find((h) => h.id === decodeURIComponent(anchor || ''))
            if (h) goto(h.line)
          })
          .catch(error)
    }
  }
})
document.addEventListener(
  'keydown',
  (e) => {
    if (e.isComposing || e.keyCode === 229 || dialog.open || e.metaKey || !current) return
    const target = e.target as Element
    const cell = target.matches('.if-cell')
    if (e.key === 'Escape') {
      if (cell || target.closest('.cm-search') || completionStatus(current.writer.view.state) === 'active')
        return
      if (!popup.hidden) hidePopup()
      else if (document.body.classList.contains('focus')) go('focus')
      else if (mode === 'preview') go('edit')
      else if (win)
        win.isFullscreen().then((full) => {
          if (full) go('full')
        })
      return
    }
    if (!e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key)) return
    const key = keyName(e)
    if (key === 'Ctrl+Shift+V') {
      plainPasteUntil = performance.now() + 600
      return
    }
    if (key === 'Ctrl+V') plainPasteUntil = 0
    if (!key) return
    let command = Object.entries(keys()).find(([_, binding]) => binding === key)?.[0]
    if (key === 'Ctrl+Shift+Z' && !command) command = 'redo'
    if (
      target.matches('input,textarea,select') &&
      (!command ||
        ![
          'save',
          'saveAs',
          'saveAll',
          'new',
          'open',
          'closeTab',
          'nextTab',
          'prevTab',
          'nextMatch',
          'prevMatch',
          'find',
          'replace',
          'quick',
          'command',
          'focus',
          'full',
          'typewriter',
          'preview',
          'source',
        ].includes(command))
    )
      return
    if (command) {
      e.preventDefault()
      e.stopPropagation()
      if ((e.target as Element).matches('.if-cell')) (e.target as HTMLElement).blur()
      go(command)
    } else if (['Ctrl+R', 'F5', 'Ctrl+Shift+R'].includes(key)) e.preventDefault()
  },
  true,
)
document.addEventListener(
  'copy',
  (e) => {
    if (current && mode === 'edit' && !dialog.open && (e.target as Element).closest('.cm-content'))
      onCopy(e, current.writer.view)
  },
  true,
)
document.addEventListener(
  'paste',
  (e) => {
    if (dialog.open || mode === 'preview' || !(e.target as Element).closest('.cm-content')) return
    const plain = performance.now() < plainPasteUntil
    plainPasteUntil = 0
    if (current && mode === 'edit' && onPaste(e, current.writer.view, plain)) return
    if (plain || mode === 'source') return
    const image = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'))
    if (image) {
      e.preventDefault()
      e.stopPropagation()
      image
        .arrayBuffer()
        .then((b) => addImage(image.name, to64(new Uint8Array(b))))
        .catch(error)
    }
  },
  true,
)
$('#leave').onclick = () => go('focus')
Object.assign(events, {
  change: () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(updateStats, 200)
  },
  cursor,
  dirty: tabBar,
  folder: () => {
    if (prefs.panel !== 'outline') refresh()
  },
  activate: () => {
    reveal()
    tabBar()
    updateStats()
    if (!$('#panels').childElementCount) refresh()
  },
})
async function start() {
  apply()
  initSide(goto)
  chrome()
  if (win) {
    await win.onCloseRequested((e) => {
      e.preventDefault()
      quit().catch(error)
    })
    await listen<string[]>('open-paths', (e) => void paths(e.payload))
    await getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === 'drop') void paths(e.payload.paths)
      document.body.classList.toggle('drop', e.payload.type === 'over' || e.payload.type === 'enter')
    })
  }
  await restore()
  if (desktop) await paths(await invoke<string[]>('startup_paths'))
  if (!tabs.length) create()
  refresh()
  window.addEventListener('focus', () => {
    if (!dialog.open) void checkExternal()
  })
}
start().catch((e) => {
  error(e)
  if (!current) create()
})
