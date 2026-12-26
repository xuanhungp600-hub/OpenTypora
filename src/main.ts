import './style.css'
import { rankedPaths, queryPosition } from './quick-open'
import { mediaMarkdown, mediaExtensions } from './local-embeds'
import { version } from '../package.json'
import { fenceAt } from './code-tools'
import { exportTab, exportBundle, importDocument, exportable, imports } from './exchange'
import { imageUrl, organize, saveImageAs, manageImage } from './media'
import { encodings, fileCommand } from './file-actions'
import { extraWriting, statistics, floatingTools, wordCount } from './extra-writing'
import { enlarge, visualRanges } from './editor-widgets'
import { showVersions } from './versions'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import {
  desktop,
  invoke,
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
  ask,
  dialog,
  popup,
  showPopup,
  hidePopup,
} from './ui'
import {
  menus,
  subMenus,
  exportItems,
  names,
  prefs,
  keys,
  caption,
  keyName,
  apply,
  effectiveTheme,
  toggleNight,
  savePrefs,
  settings,
  runPlugin,
} from './config'
import {
  current,
  tabs,
  root,
  create,
  events,
  select,
  load,
  reopen,
  forgetClosed,
  jump,
  insert,
  saveDoc,
  saveAll,
  reload,
  closeTab,
  dirty,
  markDirty,
  restore,
  schedule,
  mayQuit,
  showGuide,
  setRoot,
  checkExternal,
  type Tab,
} from './documents'
import { refresh, outline, choose, mark, initSide, createInTree } from './side'
import { render, enhance, headings, headingById, resetDiagrams } from './render'

import { completionStatus } from '@codemirror/autocomplete'
import { findNext, findPrevious } from '@codemirror/search'
import { centerCaret } from './assist'
import { linkEditor, tablePicker } from './insert'
import { tableMenu } from './table-gestures'
import { copyMarkdown, onCopy, onPaste } from './clipboard'

const win = desktop ? getCurrentWindow() : null
let mode: 'source' | 'preview' | 'edit' = 'edit',
  busy = false,
  closing = false,
  pinned = false
let timer = 0,
  words = '',
  plainPasteUntil = 0
const bar = $('#tabs')
const floatRefresh = floatingTools(() =>
  mode === 'edit' && current && !current.locked ? current.writer.view : undefined,
)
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
  $('#tools').hidden = !prefs.toolbar || mode === 'preview' || !!current?.locked
  floatRefresh()
  if (current) {
    if (mode === 'preview') reveal()
    else centerCaret(current.writer.view)
  }
  refresh()
}
function reorderTab(tab: Tab, dest: number) {
  const at = tabs.indexOf(tab)
  if (at < 0 || dest < 0 || dest >= tabs.length || at === dest) return
  tabs.splice(at, 1)
  tabs.splice(dest, 0, tab)
  schedule()
  tabBar()
  $('.tab[data-tab="' + dest + '"]', bar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
async function closeGroup(group: Tab[], keep: Tab) {
  for (const item of group) {
    if (!tabs.includes(item)) continue
    await closeTab(item)
    if (tabs.includes(item)) return
  }
  if (tabs.includes(keep) && keep !== current) select(keep)
}
function tabMenu(e: MouseEvent, t: Tab) {
  const i = tabs.indexOf(t)
  if (i < 0 || dialog.open) return
  const options = [
    ['close', '关闭标签', true],
    ['others', '关闭其他标签', tabs.length > 1],
    ['right', '关闭右侧标签', i < tabs.length - 1],
    ['saved', '关闭已保存的其他标签', tabs.some((tab) => tab !== t && !dirty(tab) && tab.path)],
    ['leftOne', '向左移动', i > 0],
    ['rightOne', '向右移动', i < tabs.length - 1],
    ['path', '复制文件路径', !!t.path],
    ['show', '在资源管理器中显示', !!t.path],
  ] as const
  cursorPopup(
    e,
    options
      .map(
        ([key, title, on]) =>
          '<button type="button" data-tab-action="' +
          key +
          '"' +
          (on ? '' : ' disabled') +
          '>' +
          title +
          '</button>',
      )
      .join(''),
  )
  for (const button of $$('[data-tab-action]', popup)) {
    button.onclick = () => {
      hidePopup()
      if (!tabs.includes(t)) return
      const action = button.dataset.tabAction
      if (action === 'path' && t.path)
        navigator.clipboard
          .writeText(t.path)
          .then(() => toast('已复制文件路径'))
          .catch(error)
      if (action === 'show' && t.path) invoke('reveal_file', { path: t.path }).catch(error)
      if (action === 'close') closeTab(t).catch(error)
      if (action === 'others')
        closeGroup(
          tabs.filter((item) => item !== t),
          t,
        ).catch(error)
      if (action === 'right') closeGroup(tabs.slice(tabs.indexOf(t) + 1), t).catch(error)
      if (action === 'saved')
        closeGroup(
          tabs.filter((item) => item !== t && item.path && !dirty(item)),
          t,
        ).catch(error)
      if (action === 'leftOne' || action === 'rightOne')
        reorderTab(t, tabs.indexOf(t) + (action === 'leftOne' ? -1 : 1))
    }
  }
}
// Native file drops belong to Tauri. Pointer capture keeps tab reordering
// independent of the OS drag-and-drop handler.
function wireTabMove(b: HTMLElement, tab: Tab) {
  let at = 0,
    drag = false
  let over: HTMLElement | null = null
  const clear = () => {
    over?.classList.remove('drop-before', 'drop-after')
    over = null
    drag = false
    b.classList.remove('moving')
  }
  b.onpointerdown = (event) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return
    at = event.clientX
    b.setPointerCapture(event.pointerId)
  }
  b.onpointermove = (event) => {
    if (!b.hasPointerCapture(event.pointerId)) return
    if (!drag && Math.abs(event.clientX - at) < 6) return
    drag = true
    b.classList.add('moving')
    const { left, right } = bar.getBoundingClientRect()
    if (event.clientX > right - 15) bar.scrollLeft += 15
    if (event.clientX < left + 15) bar.scrollLeft -= 15
    const candidate =
      document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('#tabs .tab') || null
    if (candidate !== over) {
      over?.classList.remove('drop-before', 'drop-after')
      over = candidate
      if (over && over !== b)
        over.classList.add(Number(over.dataset.tab) > tabs.indexOf(tab) ? 'drop-after' : 'drop-before')
    }
  }
  b.onpointerup = () => {
    const dest = drag && over ? Number(over.dataset.tab) : -1
    clear()
    if (dest !== -1) reorderTab(tab, dest)
  }
  b.onlostpointercapture = clear
  b.onpointercancel = clear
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
    b.oncontextmenu = (e) => tabMenu(e, t)
    wireTabMove(b, t)
    b.onkeydown = (e) => {
      if (e.target !== b) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        select(t)
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const target = tabs.indexOf(t) + (e.key === 'ArrowLeft' ? -1 : 1)
        if (e.shiftKey) reorderTab(t, target)
        $('.tab[data-tab="' + target + '"]', bar)?.focus()
      }
      if (e.key === 'Delete') closeTab(t).catch(error)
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
  if (t.locked)
    $('#leftStatus').insertAdjacentHTML(
      'afterbegin',
      button('readOnly', '点击解除当前标签只读模式', '', '只读', 'lockedBadge'),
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
function countSummary(text: string) {
  const count = wordCount(text)
  return count.toLocaleString() + ' 字 · ' + Math.ceil(count / 400) + ' 分钟阅读'
}
function updateStats() {
  words = countSummary(current.text)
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
  if (mode !== 'preview' || target.closest('a,button,input,audio,video,summary')) return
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
  $('#tools').hidden = !prefs.toolbar || mode === 'preview' || current.locked
  floatRefresh()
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
  if (m === 'preview' && timer) {
    window.clearTimeout(timer)
    timer = 0
    updateStats()
  }
  mode = m
  reveal()
  if (target) jump(target)
}
function menuList(ids: string[]) {
  const shortcuts = keys()
  const flags: Record<string, boolean> = {
    sidebar: prefs.side,
    toolbar: prefs.toolbar,
    typewriter: prefs.typewriter,
    floatTools: prefs.floatTools,
    statusbar: prefs.statusbar,
    pinWindow: pinned,
    readOnly: !!current?.locked,
    smartPunctuation: prefs.smartPunctuation,
    spelling: prefs.spelling,
    focus: document.body.classList.contains('focus'),
    night: effectiveTheme() === 'night',
  }
  return ids
    .map((id) => {
      if (id === '-') return '<hr>'
      const selected = mode === id || flags[id]
      const child = Object.hasOwn(subMenus, id)
      const title = prefs.exportLabels[id] || names[id] || id
      return (
        '<button ' +
        (child ? 'data-sub' : 'data-cmd') +
        '="' +
        esc(id) +
        '"><i>' +
        icon(selected ? 'check' : id, 15) +
        '</i><span>' +
        esc(title) +
        '</span><kbd>' +
        (child ? icon('right', 14) : esc(shortcuts[id] || '')) +
        '</kbd></button>'
      )
    })
    .join('')
}
let menuAnchor: HTMLElement | null = null
function subMenu(id: string) {
  const items = id === 'moreExports' ? exportItems().slice(3) : subMenus[id]
  if (!items) return
  const anchor = menuAnchor?.isConnected && menuAnchor.classList.contains('open') ? menuAnchor : $('#menus')
  const goBack =
    anchor === menuAnchor
      ? '<button data-back="true">' + icon('right') + '返回 · ' + esc(names[id]) + '</button><hr>'
      : ''
  showPopup(
    anchor,
    goBack + menuList(items) + (items.length ? '' : '<p class="empty">请在导出设置中选择格式。</p>'),
  )
  if (anchor !== menuAnchor) anchor.classList.remove('open')
}
function openMenu(anchor: HTMLElement) {
  if (anchor.classList.contains('open')) {
    hidePopup()
    return
  }
  menuAnchor = anchor
  const menu = anchor.dataset.menu!
  if (menu === '编码' || menu === '换行') {
    const choices = menu === '编码' ? ['UTF-8', 'UTF-8 BOM', ...encodings.slice(1)] : ['LF', 'CRLF', 'CR']
    showPopup(
      anchor,
      choices.map((k) => '<button data-cmd="' + menu + '.' + k + '">' + k + '</button>').join('') +
        (menu === '编码' ? '<hr>' + menuList(['reopenEncoding']) : ''),
    )
    return
  }
  const items = exportItems()
  const entries =
    menu === '导出'
      ? [...items, '-', 'repeatExport', 'multiExport', 'exportOptions', 'print']
      : menu === '文件'
        ? menus[menu].flatMap((id) =>
            id === 'pdf'
              ? items.slice(0, 3)
              : id === 'docx' || id === 'html' || (id === 'moreExports' && items.length <= 3)
                ? []
                : [id],
          )
        : menus[menu]
  showPopup(anchor, menuList(entries))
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
    search.placeholder = '文件名、路径、#标题 或 文件名:行:列'
    list.classList.add('quick')
  }
  let index = 0
  const drafts = quick ? tabs.filter((tab) => !tab.path) : []
  const directoryItems = () =>
    [...prefs.pinnedDirs, ...prefs.recentDirs]
      .filter(
        (p, i, all) =>
          all.findIndex(
            (q) => q.toLowerCase().replace(/[\\/]+$/, '') === p.toLowerCase().replace(/[\\/]+$/, ''),
          ) === i,
      )
      .map((p, i) => ['dir.' + i, p])
  const removeRecent = (key: string) => {
    const i = Number(key.split('.')[1])
    if (key.startsWith('recent.')) {
      const path = prefs.recent.splice(i, 1)[0]
      if (path) forgetClosed(path)
    } else if (key.startsWith('dir.')) {
      const item = directoryItems()[i]?.[1]
      prefs.recentDirs = prefs.recentDirs.filter((v) => v !== item)
    }
    savePrefs()
    filter()
    search.focus()
  }
  if (recent) search.placeholder = '搜索最近的文件和文件夹 · Delete 移出最近记录'
  let titles: ReturnType<typeof headings> | undefined
  const filter = () => {
    const raw = search.value.trim().toLowerCase()
    const anchor = quick && raw.startsWith('#')
    const query = !quick ? raw : anchor ? raw.slice(1).trim() : queryPosition(raw).query
    if (anchor) titles ??= headings(current.text)
    const values = quick
      ? anchor
        ? titles!.map((h) => ['heading.' + h.line, '#'.repeat(h.level) + ' ' + h.text])
        : [
            ...drafts.map((v, i) => ['draft.' + i, v.name]),
            ...paths.map((v, i) => ['file.' + i, v]),
            ...directoryItems(),
          ]
      : recent
        ? [...prefs.recent.map((v, i) => ['recent.' + i, v]), ...directoryItems()]
        : Object.entries(names)
    const matches = quick
      ? rankedPaths(values, query)
      : values.filter(([k, v]) =>
          query.split(/\s+/).every((part) => (k + ' ' + v).toLowerCase().includes(part)),
        )
    list.innerHTML =
      matches
        .slice(0, 150)
        .map(([k, v]) =>
          k.startsWith('dir.')
            ? `<button value="${k}" title="${esc(v)}"><span>${prefs.pinnedDirs.includes(v) ? '已固定' : '文件夹'} · ${esc(filename(v.replace(/[\\/]+$/, '')))}</span><small>${esc(v)}</small></button>`
            : quick
              ? `<button value="${k}" title="${esc(v)}"><span>${esc(anchor ? v : filename(v))}</span><small>${esc(anchor ? '行 ' + k.slice(8) : k.startsWith('draft.') ? '当前窗口' : folder(v))}</small></button>`
              : `<button value="${esc(k)}" title="${esc(v)}"><span>${esc(v)}</span><kbd>${esc(keys()[k] || '')}</kbd></button>`,
        )
        .join('') || '<p class="empty">没有匹配项</p>'
    index = 0
    list.firstElementChild?.classList.add('active')
    if (recent) {
      for (const item of $$<HTMLButtonElement>('button', list)) {
        if (item.value.startsWith('dir.') && !prefs.recentDirs.includes(item.title)) continue
        const remove = document.createElement('i')
        remove.className = 'forget-recent'
        remove.title = '从最近记录移除，保留磁盘文件和固定项'
        remove.innerHTML = icon('close', 14)
        remove.onclick = (e) => {
          e.preventDefault()
          e.stopPropagation()
          removeRecent(item.value)
        }
        item.append(remove)
      }
    }
  }
  filter()
  if (quick && root)
    listDocuments(root, false, prefs.showHidden, prefs.fileFilter)
      .then((items) => {
        if (!search.isConnected || !dialog.open) return
        const existing = new Set(paths.map((p) => p.toLowerCase()))
        paths.push(
          ...items.filter(
            (p) =>
              !existing.has(p.toLowerCase()) &&
              (prefs.fileTypes !== 'markdown' || !p.toLowerCase().endsWith('.txt')),
          ),
        )
        filter()
      })
      .catch(error)
  search.oninput = filter
  search.onkeydown = (e) => {
    if (e.isComposing) return
    const rows = $$('button', list)
    if (!rows.length) return
    if (
      recent &&
      e.key === 'Delete' &&
      search.selectionStart === search.selectionEnd &&
      search.selectionEnd === search.value.length
    ) {
      e.preventDefault()
      removeRecent((rows[index] as HTMLButtonElement).value)
      return
    }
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
  if (recent) window.addEventListener('inkfold-recent-change', filter)
  const action = await done
  if (recent) window.removeEventListener('inkfold-recent-change', filter)
  if (action.startsWith('dir.')) {
    const path = directoryItems()[Number(action.slice(4))]?.[1]
    if (path) {
      await invoke('list_dir', { path })
      setRoot(path)
      choose('files')
    }
  } else if (action.startsWith('heading.')) goto(Number(action.slice(8)))
  else if (action.startsWith('file.') || action.startsWith('draft.')) {
    const tab = action.startsWith('file.')
      ? await load(paths[Number(action.slice(5))])
      : drafts[Number(action.slice(6))]
    if (tab && tabs.includes(tab)) {
      if (current !== tab) select(tab)
      const { line, column } = queryPosition(search.value.trim())
      if (line) {
        if (mode === 'preview') changeMode('edit')
        jump(line, column)
      }
    }
  } else if (action) go(action)
  else if (mode !== 'preview') current.writer.focus()
}
async function exportFile(id: string) {
  if (busy) {
    toast('请等待上次导出完成')
    return
  }
  busy = true
  try {
    if (id === 'multiExport') await exportBundle(current)
    else await exportTab(current, id)
  } finally {
    busy = false
  }
}
async function addImage(name: string, data: string) {
  const t = current
  if (t.locked || t.moving) throw Error('当前文档已锁定')
  if (!t.path) {
    toast('请先选择 Markdown 保存位置，图片将按偏好设置保存。')
    if (!(await saveDoc(t))) return
  }
  const path = t.path
  const src = await invoke<string>('import_image', { path, name, data, folder: prefs.imageFolder })
  const url = imageUrl(src)
  if (!tabs.includes(t) || t.path !== path || t.locked || t.moving)
    throw Error('已保存图片，但文档已变化，未自动插入。')
  insert('![' + name.replace(/[\[\]\\\r\n]/g, '').replace(/\.[^.]+$/, '') + '](' + url + ')', t)
}
async function addPath(path: string) {
  const url = await readImage(path, null)
  await addImage(filename(path), url.slice(url.indexOf(',') + 1))
}
async function insertLocalLinks(targets?: string[]) {
  const tab = current
  if (!tab || dialog.open || tab.locked || tab.moving) throw Error('请先回到可编辑的文档。')
  if (mode === 'preview') changeMode('edit')
  const view = tab.writer.view
  const { doc, selection } = view.state
  const unchanged = () =>
    current === tab &&
    tabs.includes(tab) &&
    !tab.locked &&
    !tab.moving &&
    !view.state.readOnly &&
    view.state.doc === doc &&
    view.state.selection.eq(selection) &&
    !dialog.open &&
    mode !== 'preview' &&
    !view.composing
  const changed = '文档或选区已变化，请重新插入链接。'
  if (!targets) {
    const picked = await open({ title: '选择要链接的文件', multiple: true })
    if (!picked) return
    targets = picked
  }
  if (!targets.length) return
  if (!unchanged()) throw Error(changed)
  const selected = view.state.sliceDoc(selection.main.from, selection.main.to)
  if (selection.ranges.length !== 1 || (selected && (selected.includes('\n') || targets.length > 1)))
    throw Error('请将光标放在插入位置，或只选中一行内的文字作为单个链接的标题。')
  if (!tab.path && !(await saveDoc(tab))) return
  if (!unchanged() || !tab.path) throw Error(changed)
  const path = tab.path
  const links = await invoke<[string, string][]>('relative_links', { path, targets })
  if (!unchanged() || tab.path !== path) throw Error(changed)
  const text = links.map(([name, destination]) => {
    const title = selected || name
    const href = destination.replace(/[%#?()\s<>\[\]&]/gu, (s) =>
      encodeURIComponent(s).replace('(', '%28').replace(')', '%29'),
    )
    return '[' + title.replace(/([\\[\]`*_~<>&$|])/g, '\\$1') + '](' + href + ')'
  })
  insert(text.join('  \n'), tab)
}
type OpenTarget = {
  path: string
  line?: number | null
  column?: number | null
  directory: boolean
  create?: boolean
}
async function paths(items: (string | OpenTarget)[]) {
  for (const item of items) {
    const path = typeof item === 'string' ? item : item.path
    try {
      if (typeof item !== 'string' && item.create && item.directory) {
        if (!current) create()
        if (dialog.open) throw Error('请先完成当前对话框，再新建文档。')
        await createInTree(path)
        continue
      }
      const ext =
        typeof item !== 'string' && item.directory ? '' : filename(path).split('.').pop()?.toLowerCase() || ''
      if (extensions.includes(ext)) {
        const t = await load(path)
        if (typeof item !== 'string' && item.line && current === t) {
          if (mode === 'preview') changeMode('edit')
          jump(item.line, item.column ?? 1)
        }
      } else if (imports.includes(ext)) {
        if (mode === 'preview') mode = 'edit'
        await importDocument(path)
      } else if (/^(png|jpe?g|jfif|jiff|webp|bmp|gif|avif|svg)$/i.test(ext)) {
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
  if (Object.hasOwn(subMenus, id)) return subMenu(id)
  hidePopup()
  if (id === 'quit') return quit()
  if (id === 'min') return win?.minimize()
  if (id === 'max') return win?.toggleMaximize()
  if (!current) return
  const t = current
  if (exportable(id) || id === 'repeatExport' || id === 'multiExport') return exportFile(id)
  if (
    ['newWindow', 'readOnly', 'folders', 'pinFolder', 'reopenEncoding', ...subMenus.fileActions].includes(id)
  )
    return fileCommand(id)
  if (id === 'pinWindow') {
    nativeOnly()
    await win!.setAlwaysOnTop(!pinned)
    pinned = !pinned
    return
  }
  if (id === 'importFile') {
    if (mode === 'preview') changeMode('edit')
    return importDocument()
  }
  if (id === 'statistics') {
    const state = t.writer.view.state,
      sel = state.selection.main
    return statistics(t.text, state.sliceDoc(sel.from, sel.to))
  }
  if (id === 'refreshImages') id = 'refreshMath'
  if (id === 'refreshMath' && mode === 'preview') {
    resetDiagrams()
    reveal()
    return
  }
  if (id === 'floatTools' || id === 'spelling' || id === 'statusbar' || id === 'smartPunctuation') {
    prefs[id] = !prefs[id]
    apply()
    for (const tab of tabs) tab.writer.refreshSettings()
    chrome()
    return
  }
  if (
    (t.locked || t.moving) &&
    (id.startsWith('编码.') || id.startsWith('换行.') || ['footnote', 'versions', 'save'].includes(id))
  )
    throw Error('请先解除当前标签的只读状态。')
  if (id.startsWith('recent.')) {
    const path = prefs.recent[Number(id.split('.')[1])]
    if (path) return load(path)
    return
  }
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
    case 'treeCreate':
      return createInTree(root || (t.path ? folder(t.path) : ''))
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
    case 'downloadImages':
    case 'uploadImages': {
      if (!prefs.allowTransfers) {
        const next = await ask(
          '当前为离线模式',
          '如需传输图片，请在常规设置中打开“允许手动下载图片和调用本机 PicGo”。',
          [
            ['options', '打开设置', 'primary'],
            ['', '取消'],
          ],
        )
        if (next === 'options') go('settings')
        return
      }
      if (mode === 'preview') changeMode('edit')
      return (await import('./image-transfer')).transferPictures(t, id === 'uploadImages')
    }
    case 'organizeImages':
      if (mode === 'preview') changeMode('edit')
      return organize(t)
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
    case 'recent':
    case 'command':
      return chooser(id === 'recent')
    case 'codeOptions':
    case 'exportOptions':
    case 'writing':
    case 'settings':
    case 'theme':
    case 'keys':
    case 'plugins':
      return settings(
        id,
        () => {
          for (const tab of tabs) tab.writer.refreshSettings()
          chrome()
        },
        forgetClosed,
      )
    case 'sidebar':
    case 'toolbar': {
      const k = id === 'sidebar' ? 'side' : 'toolbar'
      prefs[k] = !prefs[k]
      apply()
      chrome()
      return
    }
    case 'night':
      toggleNight()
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
        '<h2>InkFold ' +
          version +
          '</h2><p>一款本地优先的 Markdown 编辑器。</p><p>Rust · Tauri · CodeMirror · MIT 许可证</p><p>© 2026 InkFold contributors</p>',
        [['', '关闭']],
      )
    case 'edit':
      return changeMode('edit')
    case 'source':
    case 'preview':
      return changeMode(mode === id ? 'edit' : id)
    case 'goto': {
      const value = (await promptText('跳转到行', '', '行号 或 行号:列号'))?.trim()
      if (!value) return
      const position = /^([1-9]\d{0,8})(?:[:：,，]([1-9]\d{0,8}))?$/.exec(value)
      if (!position) throw Error('请输入有效的行号，或使用 行号:列号。')
      if (mode === 'preview') changeMode('edit')
      jump(Number(position[1]), Number(position[2] || 1))
      return
    }
  }
  if (
    (t.locked || t.moving) &&
    ![
      'copyPlain',
      'copyHTML',
      'copySimple',
      'copyCode',
      'copyFence',
      'selectAll',
      'selectLine',
      'selectWord',
      'selectScope',
      'selectSentence',
      'selectParagraph',
      'jumpSelection',
      'find',
      'refreshMath',
    ].includes(id)
  )
    throw Error('此标签为只读，请先解除锁定。')
  if (mode === 'preview') changeMode('edit')
  const view = t.writer.view
  if (extraWriting(view, id)) return
  const { from, to } = view.state.selection.main
  const selection = view.state.sliceDoc(from, to)
  if (id === 'table' && !/[\t\n]/.test(selection)) return tablePicker(view)
  if (id === 'link') return linkEditor(view)
  if (id === 'fileLink') {
    nativeOnly()
    return insertLocalLinks()
  }
  if (id === 'media') {
    nativeOnly()
    if (!t.path) throw Error('请先保存文档，再插入本地音视频。')
    const savedPath = t.path
    const file = await pick('插入文档目录内的音视频', mediaExtensions)
    if (file && current === t && savedPath === t.path && !t.locked)
      insert('\n\n' + mediaMarkdown(savedPath, file) + '\n\n', t)
    return
  }
  if (id === 'image') {
    nativeOnly()
    const file = await pick('插入图片', [
      'png',
      'jpg',
      'jpeg',
      'jfif',
      'jiff',
      'gif',
      'bmp',
      'webp',
      'avif',
      'svg',
    ])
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
function cursorPopup(e: MouseEvent, html: string) {
  e.preventDefault()
  const anchor = current.writer.view.dom
  showPopup(anchor, html)
  anchor.classList.remove('open')
  popup.style.left = Math.max(5, Math.min(e.clientX, innerWidth - popup.offsetWidth - 6)) + 'px'
  popup.style.top = Math.max(5, Math.min(e.clientY, innerHeight - popup.offsetHeight - 6)) + 'px'
}
document.addEventListener('contextmenu', (e) => {
  const target = e.target as Element
  if (current && !dialog.open && mode === 'edit' && tableMenu(current.writer.view, e)) return
  if (
    !current ||
    dialog.open ||
    !target.closest('#pages,#preview') ||
    target.closest('input,textarea,.if-cell')
  )
    return
  const picture = target.closest<HTMLImageElement>('img[data-image]')
  if (picture && /^https:\/\//i.test(picture.dataset.image || '')) {
    cursorPopup(e, menuList(['downloadImages']))
    return
  }
  if (picture?.src) {
    cursorPopup(
      e,
      '<button id="inspectPhoto">查看原图</button><button id="copyPhoto">复制图片</button><button id="copyPhotoPath">复制图片引用</button>' +
        (picture.src.startsWith('data:image/svg') ? '' : '<button id="savePhoto">图片另存为…</button>') +
        (desktop &&
        current.path &&
        !current.locked &&
        picture.dataset.image &&
        !/^(?:data:|[a-z]+:|[\\/])/i.test(picture.dataset.image)
          ? '<button id="movePhoto">重命名、移动或复制图片…</button><button id="trashPhoto">将原图移入回收站…</button>'
          : '') +
        menuList(['refreshImages', 'organizeImages', 'uploadImages']),
    )
    for (const button of $$('#movePhoto,#trashPhoto', popup)) {
      button.onclick = () => {
        hidePopup()
        const tab = current
        void manageImage(picture, tab, button.id === 'trashPhoto')
          .then((changed) => {
            if (changed && current === tab) reveal()
          })
          .catch(error)
      }
    }
    $('#inspectPhoto').onclick = () => {
      hidePopup()
      enlarge(picture)
    }
    $('#copyPhoto').onclick = () => {
      hidePopup()
      import('./export').then((exp) => exp.copyVisual(picture, false)).catch(error)
    }
    $('#copyPhotoPath').onclick = () => {
      hidePopup()
      navigator.clipboard
        .writeText(picture.dataset.image || '')
        .then(() => toast('已复制图片引用'))
        .catch(error)
    }
    const save = $('#savePhoto')
    if (save)
      save.onclick = () => {
        hidePopup()
        saveImageAs(picture, current.path).catch(error)
      }
    return
  }
  const element = target.closest<HTMLElement>('.math, figure.diagram')
  if (element) {
    const locate =
      mode === 'edit' && !current.locked && !current.moving ? visualRanges.get(element) : undefined
    const tab = current
    const formula = element.matches('.math')
    const source = formula ? element.dataset.tex : element.dataset.source
    const ok = !!element.querySelector('math,img')
    cursorPopup(
      e,
      (locate ? '<button data-visual="edit">编辑' + (formula ? '公式' : '图表') + '源码</button>' : '') +
        (source ? '<button data-visual="raw">复制' + (formula ? '公式' : '图表') + '源码</button>' : '') +
        (ok && !formula ? '<button data-visual="html">复制图表为 HTML</button>' : '') +
        (ok && formula ? '<button data-visual="mathml">复制 MathML</button>' : '') +
        (ok ? '<button data-visual="png">复制为图片</button>' : '') +
        (ok && desktop
          ? '<button data-visual="savePNG">另存为 PNG…</button><button data-visual="saveJPEG">另存为 JPEG…</button><button data-visual="saveSVG">另存为 SVG…</button>'
          : '') +
        menuList(['refreshMath']) +
        (locate ? '<button data-visual="remove">删除' + (formula ? '公式' : '图表') + '</button>' : ''),
    )
    for (const b of $$('[data-visual]', popup))
      b.onclick = async () => {
        const kind = b.dataset.visual
        hidePopup()
        try {
          if (kind === 'edit' || kind === 'remove') {
            const view = tab.writer.view
            const range = current === tab && mode === 'edit' && !tab.locked && !tab.moving && locate?.()
            if (!range || view.state.readOnly) throw Error('文档状态已改变，请重新选择')
            const { from, to, anchor } = range
            view.dispatch(
              kind === 'edit'
                ? { selection: { anchor }, userEvent: 'select.pointer', scrollIntoView: true }
                : {
                    changes: { from, to, insert: '' },
                    selection: { anchor: from },
                    scrollIntoView: true,
                    userEvent: 'delete.visual',
                  },
            )
            view.focus()
          } else if (kind === 'html') {
            const img = element.querySelector('img')
            if (!img?.src.startsWith('data:image/')) throw Error('请等图表渲染完成')
            await navigator.clipboard.writeText(img.outerHTML)
            toast('已复制图表 HTML')
          } else if (kind === 'raw' && source !== undefined) {
            await navigator.clipboard.writeText(source)
            toast('已复制源码')
          } else if (kind === 'savePNG' || kind === 'saveJPEG' || kind === 'saveSVG') {
            const format = kind === 'saveJPEG' ? 'jpg' : kind === 'saveSVG' ? 'svg' : 'png'
            await (await import('./export')).saveVisual(element, format, tab.path)
          } else await (await import('./export')).copyVisual(element, kind === 'mathml')
        } catch (err) {
          error(err)
        }
      }
    return
  }
  if (mode === 'preview') {
    const code = target.closest('pre.code-block')?.querySelector('code')
    if (code) {
      cursorPopup(e, '<button id="copyRendered">复制代码块内容</button>')
      $('#copyRendered').onclick = () => {
        hidePopup()
        navigator.clipboard
          .writeText((code.textContent || '').replace(/\n$/, ''))
          .then(() => toast('已复制代码内容'))
          .catch(error)
      }
    }
    return
  }
  const view = current.writer.view
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
  if (pos === null) return
  const range = view.state.selection.main
  const block = fenceAt(view.state, pos)
  if (!block) {
    if (!range.empty && range.from <= pos && pos <= range.to && !prefs.spelling)
      cursorPopup(
        e,
        menuList([
          'copyMarkdown',
          'copyPlain',
          'copyHTML',
          'copySimple',
          '-',
          'bold',
          'italic',
          'code',
          'link',
          'clearFormat',
        ]),
      )
    return
  }
  if (pos < range.from || pos > range.to || fenceAt(view.state)?.open.from !== block.open.from)
    view.dispatch({ selection: { anchor: Math.max(block.from, Math.min(pos, block.to)) } })
  view.focus()
  cursorPopup(
    e,
    menuList(
      current.locked
        ? ['copyCode', 'copyFence']
        : [
            'copyCode',
            'copyFence',
            'codeLanguage',
            'indentCode',
            'indentBlock',
            'toggleCodeComment',
            '-',
            'beforeCode',
            'exitCode',
            'unwrapCode',
            'removeCode',
            '-',
            'codeOptions',
          ],
    ),
  )
})
async function openDocumentLink(source: string, relative: string, anchor: string) {
  const [kind, target] = await invoke<[string, string]>('document_link', { path: source, relative })
  let path = target
  if (kind.startsWith('new-')) {
    const directory = kind === 'new-dir'
    const answer = await ask(
      '链接目标尚不存在',
      '是否新建' + (directory ? '文件夹' : '文件') + ' “' + target + '”？',
      [
        ['create', '新建', 'primary'],
        ['', '取消'],
      ],
    )
    if (answer !== 'create') return
    path = await invoke<string>('new_entry', { parent: folder(target), name: filename(target), directory })
    refresh()
  }
  if (kind.endsWith('dir')) {
    setRoot(path)
    choose('files')
    return
  }
  if (kind === 'attachment') return invoke('reveal_file', { path })
  const t = await load(path)
  if (anchor && current === t) {
    const h = headingById(t.text, anchor)
    if (h) goto(h.line)
    else toast('没有找到标题 #' + anchor)
  }
}
document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  const menu = target.closest<HTMLElement>('[data-menu]')
  const cmd = target.closest<HTMLElement>('[data-cmd]')
  const link = target.closest('a')
  const sub = target.closest<HTMLElement>('[data-sub]')
  if (sub) subMenu(sub.dataset.sub!)
  else if (target.closest('[data-back]') && menuAnchor) {
    hidePopup()
    openMenu(menuAnchor)
  } else if (menu) openMenu(menu)
  else if (cmd) go(cmd.dataset.cmd!)
  else if (link) {
    e.preventDefault()
    if (mode !== 'preview' && !e.ctrlKey) return
    const url = link.getAttribute('href') || ''
    const decode = (s: string) => {
      try {
        return decodeURIComponent(s)
      } catch {
        return s
      }
    }
    if (url.startsWith('#')) {
      const id = decode(url.slice(1))
      if (!id) {
        goto(1)
        return
      }
      if (mode === 'preview') {
        const node = preview.querySelector('#' + CSS.escape(id.normalize('NFC')))
        if (node) previewAnchor(node.closest('h1,h2,h3,h4,h5,h6') ?? node)
        else {
          const h = headingById(current.text, id)
          if (h) previewAnchor(preview.querySelector('[data-line="' + h.line + '"]'))
          else toast('没有找到目标 #' + id)
        }
      } else if (link.dataset.equationLink && /^\d+$/.test(link.dataset.equationLink))
        jump(Number(link.dataset.equationLink))
      else {
        const h = headingById(current.text, id)
        if (h) jump(h.line)
        else toast('没有找到目标 #' + id)
      }
    } else if (/^https?:|^mailto:/i.test(url)) invoke('open_link', { url }).catch(error)
    else if (current.path && !/^[a-z]+:|^[\\/]/i.test(url)) {
      const [ref, anchor] = url.split('#')
      const targetPath = decode(ref)
      if (/^[\\/]|[\x00-\x1f:]/.test(targetPath)) {
        toast('请使用本地相对文档路径')
        return
      }
      void openDocumentLink(current.path, targetPath, decode(anchor || '')).catch(error)
    }
  }
})
document.addEventListener(
  'keydown',
  (e) => {
    if ((e.target as Element)?.closest?.('.ink-picker')) return
    if (!popup.hidden && ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Enter'].includes(e.key)) {
      const choices = $$('button:not(:disabled)', popup)
      const active = choices.findIndex((b) => b === document.activeElement)
      if (!choices.length) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'ArrowLeft') {
        $('[data-back]', popup)?.click()
        return
      }
      if (e.key === 'Enter' || e.key === 'ArrowRight') {
        if (active >= 0 && (e.key === 'Enter' || choices[active].dataset.sub)) choices[active].click()
        return
      }
      choices[
        active < 0
          ? e.key === 'ArrowDown'
            ? 0
            : choices.length - 1
          : (active + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length
      ].focus()
      return
    }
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
    if (busy && e.ctrlKey && e.key.toLowerCase() === 'p' && e.altKey) {
      e.preventDefault()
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
    // Prevent a no-selection copy from replacing the system clipboard.
    // Let explicit bindings, multi-selections and ordinary inputs keep their own behaviour.
    if (
      !command &&
      (key === 'Ctrl+C' || key === 'Ctrl+X') &&
      target.closest('.cm-content') &&
      suppressLineClipboard(key === 'Ctrl+X')
    ) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (key === 'Ctrl+Alt+K' && !command && !Object.hasOwn(prefs.keys, 'fence')) command = 'fence'
    if (key === 'Ctrl+Shift+9' && !command) command = 'reset'
    if (key === 'Alt+Shift+P' && !command) command = 'print'
    if (key === 'Ctrl+Shift+Z' && !command) command = 'redo'
    if (
      target.matches('input,textarea,select') &&
      !(cell && (command === 'undo' || command === 'redo')) &&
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
function suppressLineClipboard(cut: boolean) {
  if (!current || mode === 'preview' || dialog.open) return false
  if (cut && (current.locked || current.moving)) return true
  const view = current.writer.view
  return (
    !(cut ? prefs.cutEmptyLine : prefs.copyEmptyLine) &&
    view.state.selection.ranges.every((range) => range.empty) &&
    !window.getSelection()?.toString()
  )
}
for (const type of ['copy', 'cut'] as const) {
  document.addEventListener(
    type,
    (e) => {
      if (!current || mode === 'preview' || dialog.open || !(e.target as Element).closest('.cm-content'))
        return
      if (suppressLineClipboard(type === 'cut')) {
        e.preventDefault()
        e.stopPropagation()
      } else if (mode === 'edit' && type === 'copy') onCopy(e, current.writer.view)
    },
    true,
  )
}
document.addEventListener(
  'paste',
  (e) => {
    if (dialog.open || mode === 'preview' || !(e.target as Element).closest('.cm-content')) return
    if (current?.locked || current?.moving) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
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
$('#count').title = '点击查看字数统计'
document.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey || dialog.open || !current) return
    e.preventDefault()
    if (prefs.zoomWheel && e.deltaY) go(e.deltaY < 0 ? 'zoomIn' : 'zoomOut')
  },
  { passive: false },
)
$('#leave').onclick = () => go('focus')
Object.assign(events, {
  change: () => {
    window.clearTimeout(timer)
    const short = current.text.length <= 12000
    if (short) {
      // CodeMirror calls cursor() just after this listener. Do not wait for a
      // pause in typing before showing the first words in a new document.
      words = countSummary(current.text)
    }
    timer = window.setTimeout(() => {
      timer = 0
      if (short) outline()
      else updateStats()
    }, 200)
  },
  cursor,
  dirty: tabBar,
  folder: () => {
    if (prefs.panel !== 'outline') refresh()
  },
  activate: () => {
    window.clearTimeout(timer)
    timer = 0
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
    await win.listen<OpenTarget[]>('open-paths', (e) => void paths(e.payload))
    await getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === 'drop') {
        if (prefs.dropAction === 'link') void insertLocalLinks(e.payload.paths).catch(error)
        else void paths(e.payload.paths)
      }
      document.body.classList.toggle('drop', e.payload.type === 'over' || e.payload.type === 'enter')
    })
  }
  const primary = !win || win.label === 'main'
  const startup = win && primary ? await invoke<OpenTarget[]>('startup_paths') : []
  await restore(
    primary,
    startup.map((t) => t.path),
  )
  if (startup.length) await paths(startup)
  else if (win && primary && prefs.startFolder) {
    try {
      await invoke('list_dir', { path: prefs.startFolder })
      setRoot(prefs.startFolder)
    } catch {
      toast('启动文件夹不可用，已保留原工作位置。')
    }
  }
  if (!tabs.length) create()
  if (win && primary) void invoke('restore_windows').catch(error)
  refresh()
  window.addEventListener('focus', () => {
    if (!dialog.open) void checkExternal()
  })
}
start().catch((e) => {
  error(e)
  if (!current) create()
})
