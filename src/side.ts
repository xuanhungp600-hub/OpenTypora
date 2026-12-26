import { $, $$, esc, icon, button, error } from './ui'
import { prefs, savePrefs, apply } from './config'
import { root, current, setRoot, load } from './documents'
import { listDir, listDocuments, findAll, filename } from './bridge'
import { headings } from './render'

const opened = new Set<string>()
let turn = 0,
  query = '',
  caseSensitive = false
const side = $('#sideBody')
let goto: (line: number) => void
export function initSide(jump: (line: number) => void) {
  goto = jump
  const splitter = $('#splitter')
  splitter.onpointerdown = (e) => {
    splitter.setPointerCapture(e.pointerId)
  }
  splitter.onpointermove = (e) => {
    if (splitter.hasPointerCapture(e.pointerId)) {
      prefs.width = Math.round(Math.max(184, Math.min(e.clientX, innerWidth * 0.45, 480)))
      document.documentElement.style.setProperty('--side', prefs.width + 'px')
    }
  }
  splitter.onlostpointercapture = savePrefs
}
export function choose(id: string) {
  prefs.panel = id
  prefs.side = true
  apply()
  refresh()
  if (id === 'search') $<HTMLInputElement>('#folderQuery')?.focus()
}
async function branch(parent: HTMLElement, path: string, id: number) {
  const items = await listDir(path)
  if (id !== turn) return
  if (!items.length) {
    parent.innerHTML = '<p class="empty">此处没有可打开的文件</p>'
    return
  }
  const fragment = document.createDocumentFragment()
  for (const item of items) {
    const node = document.createElement('div')
    const row = document.createElement('button')
    row.className = 'treeEntry'
    row.title = item.path
    const paint = () => {
      row.classList.toggle('active', current?.path === item.path)
      row.innerHTML =
        (item.dir
          ? icon(opened.has(item.path) ? 'down' : 'right', 13) +
            icon(opened.has(item.path) ? 'folder' : 'dir', 15)
          : '<i></i>' + icon('open', 15)) + `<span>${esc(item.name)}</span>`
    }
    paint()
    node.append(row)
    if (item.dir) {
      const sub = document.createElement('div')
      sub.className = 'branch'
      node.append(sub)
      const display = () => {
        sub.hidden = !opened.has(item.path)
        if (!sub.hidden) branch(sub, item.path, id).catch(error)
      }
      row.onclick = () => {
        if (opened.has(item.path)) opened.delete(item.path)
        else opened.add(item.path)
        paint()
        display()
      }
      display()
    } else {
      row.dataset.path = item.path
      row.onclick = () => {
        load(item.path).catch(error)
      }
    }
    fragment.append(node)
  }
  parent.replaceChildren(fragment)
}
const folderPrompt = () =>
  '<p class="empty">选择本地文件夹，浏览和搜索其中的 Markdown 文档。</p>' +
  button('folder', '打开文件夹', 'folder', '打开文件夹', 'outline')
export function outline() {
  if (prefs.panel !== 'outline' || !current || !prefs.side) return
  const data = headings(current.text)
  side.innerHTML =
    `<div class="sideHeader">文档大纲 <span>${data.length}</span></div><div class="outlineList">` +
    (data.length
      ? data
          .map(
            (h) =>
              `<button style="padding-left:${10 + (h.level - 1) * 13}px" class="level${h.level}" data-line="${h.line}" title="${esc(h.text)}"><span>${esc(h.text || '无标题')}</span></button>`,
          )
          .join('')
      : '<p class="empty">输入 # 和空格创建标题，大纲会随文档更新。</p>') +
    '</div>'
  for (const b of $$('[data-line]', side)) b.onclick = () => goto(Number(b.dataset.line))
  mark()
}
export function mark() {
  if (!current || !prefs.side) return
  if (prefs.panel === 'files' || prefs.panel === 'articles') {
    for (const el of $$('[data-path]', side)) el.classList.toggle('active', el.dataset.path === current.path)
  }
  if (prefs.panel !== 'outline') return
  const state = current.writer.view.state
  const line = state.doc.lineAt(state.selection.main.head).number
  const rows = $$('[data-line]', side)
  const here = rows.findLast((b) => Number(b.dataset.line) <= line) ?? rows[0]
  for (const b of rows) b.classList.toggle('active', b === here)
}
async function search() {
  const box = $('#hits')
  const key = query.trim()
  if (!key) {
    box.replaceChildren()
    return
  }
  box.textContent = '查找中…'
  const hits = await findAll(root, key, caseSensitive)
  if (key !== query.trim() || !box.isConnected) return
  box.innerHTML =
    `<p>${hits.length} 处匹配${hits.length === 500 ? '（只显示前 500 处）' : ''}</p>` +
    hits
      .map(
        (h, i) =>
          `<button data-hit="${i}" title="${esc(h.path)}"><b>${esc(filename(h.path))} · ${h.line}</b><span>${esc(h.excerpt)}</span></button>`,
      )
      .join('')
  $$('[data-hit]', box).forEach(
    (b) =>
      (b.onclick = () => {
        const h = hits[Number(b.dataset.hit)]
        load(h.path)
          .then(() => goto(h.line))
          .catch(error)
      }),
  )
}
export function refresh() {
  const id = ++turn
  if (!prefs.side || !current) return
  const active = prefs.panel
  $('#panels').innerHTML = Object.entries({
    [active === 'articles' ? 'articles' : 'files']: active === 'articles' ? '列表' : '文件',
    outline: '大纲',
    search: '搜索',
  })
    .map(([k, v]) => button(k, v, k, v, k === active ? 'active' : ''))
    .join('')
  $('#sideFoot').innerHTML =
    button('folder', '打开文件夹', 'folder') +
    button('command', '命令面板', 'command') +
    '<div></div>' +
    button('night', '切换深浅色', prefs.theme === 'night' ? 'light' : 'night') +
    button('settings', '偏好设置')
  if (active === 'outline') {
    outline()
    return
  }
  if (active === 'articles' && root) {
    side.innerHTML =
      '<div class="sideHeader"><span>文档列表</span>' +
      button('files', '切换到文件树') +
      '</div><input id="articleFilter" placeholder="按文件名筛选"><div id="articles"></div>'
    const filter = $<HTMLInputElement>('#articleFilter')
    listDocuments(root)
      .then((paths) => {
        if (turn !== id) return
        paths.sort((a, b) => filename(a).localeCompare(filename(b), 'zh-CN', { numeric: true }))
        const paint = () => {
          const needle = filter.value.trim().toLowerCase()
          const values = paths.filter((p) => filename(p).toLowerCase().includes(needle))
          $('#articles').innerHTML =
            values
              .slice(0, 500)
              .map(
                (p) =>
                  `<button data-path="${esc(p)}" class="articleEntry" title="${esc(p)}"><strong>${esc(filename(p))}</strong><small>${esc(p.slice(root.length).replace(/^[\\/]/, '') || p)}</small></button>`,
              )
              .join('') +
            (values.length > 500
              ? '<p class="empty">显示前 500 项，请筛选</p>'
              : values.length
                ? ''
                : '<p class="empty">没有匹配的文档</p>')
          for (const b of $$('[data-path]', side)) b.onclick = () => void load(b.dataset.path!).catch(error)
          mark()
        }
        filter.oninput = paint
        filter.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.isComposing) $('#articles button')?.click()
        }
        paint()
      })
      .catch(error)
    return
  }
  if (active === 'search') {
    side.innerHTML = root
      ? `<div class="sideHeader" title="${esc(root)}">文件夹搜索</div><div id="filter"><input id="folderQuery" placeholder="输入内容并按回车" value="${esc(query)}"><button id="runSearch" title="查找">${icon('search')}</button></div><label class="sensitive"><input type="checkbox" id="sensitive" ${caseSensitive ? 'checked' : ''}>区分大小写</label><div id="hits"></div>`
      : folderPrompt()
    if (!root) return
    const input = $<HTMLInputElement>('#folderQuery')
    input.oninput = () => (query = input.value)
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) search().catch(error)
    }
    $('#runSearch').onclick = () => search().catch(error)
    $('#sensitive').onchange = (e) => {
      caseSensitive = (e.target as HTMLInputElement).checked
      search().catch(error)
    }
    if (query) search().catch(error)
    return
  }
  if (!root) {
    side.innerHTML =
      folderPrompt() +
      '<div class="sideHeader">最近打开</div>' +
      prefs.recent
        .map(
          (p, i) =>
            `<button class="treeEntry" data-cmd="recent.${i}" title="${esc(p)}">${icon('open')}<span>${esc(filename(p))}</span></button>`,
        )
        .join('')
  } else {
    side.innerHTML = `<div class="sideHeader"><span title="${esc(root)}">${esc(filename(root.replace(/[\\/]+$/, '')))}</span>${button('new', '新建文档') + button('refresh', '刷新文件树') + button('detach', '关闭文件夹', 'close')}</div><div id="tree"></div>`
    branch($('#tree'), root, id).catch((e) => {
      if (id === turn) $('#tree').textContent = String(e)
    })
  }
}
