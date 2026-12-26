import { $, $$, esc, icon, button, error, toast, showPopup, hidePopup, popup, panel, dialog } from './ui'
import { prefs, savePrefs, apply, newExtension } from './config'
import { root, current, setRoot, load } from './documents'
import {
  listDir,
  listDocuments,
  findAll,
  filename,
  folder,
  extensions,
  invoke,
  open,
  nativeOnly,
} from './bridge'
import { headings } from './render'

const opened = new Set<string>()
let turn = 0,
  query = '',
  caseSensitive = false,
  regexp = false,
  wholeWord = false,
  searchId = 0
let headingFilter = '',
  revealPath = ''
let focusLocated = true
const collapsed = new WeakMap<object, Set<string>>()
const pathKey = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
const supported = (path: string) => extensions.includes(path.toLowerCase().split('.').at(-1) || '')
export function showDocument(path: string) {
  if (supported(path)) return load(path)
  return invoke('reveal_file', { path })
}
export function locateFile(path: string, focus = true) {
  focusLocated = focus
  if (!root || !pathKey(path).startsWith(pathKey(root) + '/')) setRoot(folder(path))
  revealPath = path
  choose('files')
}
function excluded(name: string) {
  if (!prefs.fileFilter) return false
  return prefs.fileFilter
    .split(/[,，]/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean)
    .some((p) => {
      // Linear wildcard matching without compiling user-controlled regular expressions.
      const s = name.toLowerCase()
      let i = 0,
        j = 0,
        star = -1,
        last = 0
      while (i < s.length) {
        if (p[j] === '*') {
          star = j++
          last = i
        } else if (j < p.length && s[i] === p[j]) {
          i++
          j++
        } else if (star !== -1) {
          j = star + 1
          i = ++last
        } else return false
      }
      while (p[j] === '*') j++
      return j === p.length
    })
}
const side = $('#sideBody')
export async function createInTree(parent: string, directory = false) {
  nativeOnly()
  if (!parent) {
    const selected = await open({ directory: true, title: '选择新建位置' })
    if (!selected) return
    parent = selected
  }
  const answer = panel(
    '在文件夹中新建',
    '<p class="ink-dir-path">' +
      esc(parent) +
      '</p><div class="entry-kind"><label><input type="radio" name="kind" value="file" ' +
      (directory ? '' : 'checked') +
      '> Markdown 文档</label><label><input type="radio" name="kind" value="dir" ' +
      (directory ? 'checked' : '') +
      '> 文件夹</label></div><input id="response" required maxlength="245" autocomplete="off" placeholder="输入名称" autofocus>',
    [
      ['ok', '创建', 'primary'],
      ['', '取消'],
    ],
  )
  const input = $<HTMLInputElement>('#response', dialog)
  const dir = $<HTMLInputElement>('input[value=dir]', dialog)
  const hint = () => {
    input.placeholder = dir.checked ? '输入文件夹名称' : '输入文档名称，默认使用 .' + newExtension()
  }
  for (const radio of $$('input[name=kind]', dialog)) radio.onchange = hint
  hint()
  if ((await answer) !== 'ok') return
  const name = input.value.trim()
  if (!name) throw Error('请输入名称。')
  const fileName = dir.checked || supported(name) ? name : name + '.' + newExtension()
  const path = await invoke<string>('new_entry', { parent, name: fileName, directory: dir.checked })
  if (!root || !pathKey(path).startsWith(pathKey(root) + '/')) setRoot(parent)
  opened.add(parent)
  if (dir.checked) {
    opened.add(path)
    choose('files')
    toast('已新建 ' + fileName)
  } else {
    await load(path)
    locateFile(path, false)
    document.querySelector<HTMLButtonElement>('#modes [data-cmd=edit]')?.click()
    current.writer.focus()
  }
}
// Tauri owns shell drops. A pointer gesture inside the tree is always
// local, and the native move still requires explicit confirmation.
function dragFile(row: HTMLElement, path: string) {
  row.onpointerdown = (start) => {
    if (start.button !== 0 || start.pointerType === 'touch') return
    let target: HTMLElement | null = null,
      dragging = false
    const move = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return
      if (!dragging && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 6) return
      dragging = true
      row.classList.add('drag-file')
      target?.classList.remove('drop-here')
      target =
        document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('#sideBody [data-directory]') ||
        null
      if (target && pathKey(target.dataset.directory!) === pathKey(folder(path))) target = null
      target?.classList.add('drop-here')
    }
    const finish = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerId !== start.pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish, true)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      window.removeEventListener('keydown', cancel, true)
      row.classList.remove('drag-file')
      target?.classList.remove('drop-here')
      if (!dragging || e.type !== 'pointerup') return
      const prevent = (ev: MouseEvent) => {
        ev.preventDefault()
        ev.stopImmediatePropagation()
      }
      window.addEventListener('click', prevent, true)
      setTimeout(() => window.removeEventListener('click', prevent, true), 0)
      if (!target?.isConnected || !row.isConnected) return
      const dir = target.dataset.directory!
      void import('./file-actions').then((m) => m.moveInTree(path, dir)).catch(error)
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(e)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, true)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    window.addEventListener('keydown', cancel, true)
  }
}
function treeContext(event: MouseEvent, row: HTMLElement, path: string, directory = false) {
  event.preventDefault()
  event.stopPropagation()
  const related = directory ? path : folder(path)
  const items: Array<[string, string, () => unknown]> = [
    ['newHere', '新建文档…', () => createInTree(related)],
    ['dirHere', '新建文件夹…', () => createInTree(related, true)],
    [
      'copy',
      '复制完整路径',
      async () => {
        await navigator.clipboard.writeText(path)
        toast('已复制路径')
      },
    ],
    ['show', '在资源管理器中显示', () => invoke('reveal_file', { path })],
  ]
  if (directory) {
    items.unshift([
      'open',
      '在侧栏打开此文件夹',
      () => {
        setRoot(path)
        choose('files')
      },
    ])
  } else if (supported(path)) {
    items.unshift(['open', '打开文档', () => load(path)])
    for (const [id, name] of [
      ['renameFile', '重命名…'],
      ['moveFile', '移动到…'],
      ['undoMove', '撤销移动或重命名…'],
      ['properties', '属性…'],
      ['trashFile', '移入回收站…'],
    ]) {
      items.push([
        id,
        name,
        async () => {
          const t = await load(path)
          const { fileCommand } = await import('./file-actions')
          if (current === t) await fileCommand(id)
        },
      ])
    }
  }
  showPopup(row, items.map(([id, name]) => '<button data-tree="' + id + '">' + name + '</button>').join(''))
  row.classList.remove('open')
  popup.style.left = Math.max(4, Math.min(innerWidth - popup.offsetWidth - 6, event.clientX)) + 'px'
  popup.style.top = Math.max(4, Math.min(innerHeight - popup.offsetHeight - 6, event.clientY)) + 'px'
  items.forEach(([id, , action]) => {
    $('[data-tree="' + id + '"]', popup).onclick = () => {
      hidePopup()
      Promise.resolve().then(action).catch(error)
    }
  })
}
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
  side.onkeydown = (e) => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
    const el = e.target as HTMLElement
    if (!['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
    const rows = $$('.treeEntry,.articleEntry,[data-line],[data-hit]', side).filter((b) => !!b.offsetHeight)
    const idx = rows.indexOf(el)
    if (idx < 0 && !(e.key === 'ArrowDown' && el.matches('input'))) return
    e.preventDefault()
    const row = rows[idx]
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (!row) return
      const open = e.key === 'ArrowRight'
      if (row.matches('.treeEntry')) {
        if (row.getAttribute('aria-expanded') === String(!open)) row.click()
        else if (!open) (row.closest('.branch')?.previousElementSibling as HTMLElement)?.focus()
        else if (row.getAttribute('aria-expanded') === 'true') rows[idx + 1]?.focus()
      } else if (row.hasAttribute('data-line')) {
        const t = row.parentElement?.querySelector<HTMLElement>('[data-collapse]')
        if (t && t.getAttribute('aria-expanded') === String(!open)) {
          t.click()
          side.querySelector<HTMLElement>('[data-line="' + row.dataset.line + '"]')?.focus()
        }
      }
      return
    }
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? rows.length - 1
          : Math.min(rows.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))
    rows[next]?.focus()
  }
}
export function choose(id: string) {
  prefs.panel = id
  prefs.side = true
  apply()
  refresh()
  if (id === 'search') $<HTMLInputElement>('#folderQuery')?.focus()
}
async function branch(parent: HTMLElement, path: string, id: number) {
  const items = (await listDir(path, prefs.fileTypes === 'all', prefs.showHidden)).filter(
    (item) =>
      !excluded(item.name) &&
      (item.dir || prefs.fileTypes !== 'markdown' || !item.name.toLowerCase().endsWith('.txt')),
  )
  const by = prefs.treeOrder
  const collator = new Intl.Collator('zh-CN', { numeric: true })
  items.sort(
    (a, b) =>
      (prefs.foldersFirst ? Number(b.dir) - Number(a.dir) : 0) ||
      (by === 'changed' || by === 'created' || by === 'bytes' ? b[by] - a[by] : 0) ||
      (by === 'reverse' ? -1 : 1) * collator.compare(a.name, b.name),
  )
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
    if (item.dir) row.dataset.directory = item.path
    else if (supported(item.path)) dragFile(row, item.path)
    row.oncontextmenu = (event) => treeContext(event, row, item.path, item.dir)
    if (item.dir && revealPath && pathKey(revealPath).startsWith(pathKey(item.path) + '/'))
      opened.add(item.path)
    const paint = () => {
      if (item.dir) row.setAttribute('aria-expanded', String(opened.has(item.path)))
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
      if (!supported(item.path)) row.title += ' · 在资源管理器中定位'
      row.onclick = () => {
        void showDocument(item.path).catch(error)
      }
      if (revealPath && pathKey(revealPath) === pathKey(item.path)) {
        revealPath = ''
        requestAnimationFrame(() => {
          if (row.isConnected) {
            row.scrollIntoView({ block: 'center' })
            if (focusLocated) row.focus()
          }
        })
      }
    }
    fragment.append(node)
  }
  parent.replaceChildren(fragment)
  if (
    revealPath &&
    pathKey(revealPath).startsWith(pathKey(path) + '/') &&
    !items.some(
      (i) =>
        pathKey(i.path) === pathKey(revealPath) ||
        (i.dir && pathKey(revealPath).startsWith(pathKey(i.path) + '/')),
    )
  ) {
    revealPath = ''
    toast('当前筛选规则隐藏了目标，请在偏好设置中调整。')
  }
}
const folderPrompt = () =>
  '<p class="empty">选择本地文件夹，浏览和搜索其中的 Markdown 文档。</p>' +
  button('folder', '打开文件夹', 'folder', '打开文件夹', 'outline')
export function outline() {
  if (prefs.panel !== 'outline' || !current || !prefs.side) return
  if (!$('#outlineFilter', side)) {
    side.innerHTML =
      '<div class="sideHeader"><span>文档大纲</span><button id="outlineNumbers" title="显示或隐藏章节编号">1.</button><button id="outlineFollow" title="跟随当前章节">' +
      icon('jumpSelection') +
      '</button><button id="outlineFold" title="全部折叠或展开">' +
      icon('down') +
      '</button></div><input id="outlineFilter" type="search" placeholder="筛选标题" value="' +
      esc(headingFilter) +
      '"><div class="outlineList"></div>'
    const input = $<HTMLInputElement>('#outlineFilter')
    input.oninput = () => {
      headingFilter = input.value
      outline()
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) side.querySelector<HTMLElement>('[data-line]')?.click()
    }
    $('#outlineNumbers').onclick = () => {
      prefs.outlineNumbers = !prefs.outlineNumbers
      savePrefs()
      outline()
    }
    $('#outlineFollow').onclick = () => {
      prefs.outlineFollow = !prefs.outlineFollow
      savePrefs()
      outline()
    }
  }
  const data = headings(current.text)
  const folds = collapsed.get(current) ?? new Set<string>()
  collapsed.set(current, folds)
  const parents = data.filter((h, i) => data[i + 1]?.level > h.level)
  $('#outlineNumbers').classList.toggle('active', prefs.outlineNumbers)
  $('#outlineFollow').classList.toggle('active', prefs.outlineFollow)
  $('#outlineFold').onclick = () => {
    if (folds.size) folds.clear()
    else parents.forEach((h) => folds.add(h.id))
    headingFilter = ''
    $<HTMLInputElement>('#outlineFilter').value = ''
    outline()
  }
  $('#outlineFold').innerHTML = icon(folds.size ? 'right' : 'down')
  const query = headingFilter.trim().toLowerCase()
  const levels: { level: number; n: number }[] = []
  let hidden = 7
  const body = data
    .map((h, i) => {
      while (levels.length && levels.at(-1)!.level > h.level) levels.pop()
      if (levels.at(-1)?.level === h.level) levels.at(-1)!.n++
      else levels.push({ level: h.level, n: 1 })
      if (!query && hidden < h.level) return ''
      if (h.level <= hidden) hidden = 7
      if (query && !h.text.toLowerCase().includes(query)) return ''
      const hasChildren = !query && data[i + 1]?.level > h.level
      if (hasChildren && folds.has(h.id)) hidden = h.level
      const number = prefs.outlineNumbers ? levels.map((k) => k.n).join('.') + ' ' : ''
      return (
        '<div class="heading-row" style="padding-left:' +
        Math.min(5, levels.length - 1) * 12 +
        'px">' +
        (hasChildren
          ? '<button class="outlineArrow" data-collapse="' +
            i +
            '" aria-expanded="' +
            !folds.has(h.id) +
            '" title="展开或折叠">' +
            icon(folds.has(h.id) ? 'right' : 'down', 12) +
            '</button>'
          : '<i></i>') +
        '<button class="level' +
        h.level +
        '" data-line="' +
        h.line +
        '" title="' +
        esc(h.text) +
        '"><span>' +
        esc(number + (h.text || '无标题')) +
        '</span></button></div>'
      )
    })
    .join('')
  $('.outlineList', side).innerHTML =
    body ||
    '<p class="empty">' +
      (data.length ? '没有匹配的标题' : '输入 # 和空格创建标题，大纲会随文档更新。') +
      '</p>'
  for (const b of $$('[data-collapse]', side))
    b.onclick = () => {
      const id = data[Number(b.dataset.collapse)].id
      if (folds.has(id)) folds.delete(id)
      else folds.add(id)
      outline()
    }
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
  const changed = here && !here.classList.contains('active')
  for (const b of rows) b.classList.toggle('active', b === here)
  if (changed && prefs.outlineFollow && !side.contains(document.activeElement) && !side.matches(':hover'))
    here.scrollIntoView({ block: 'nearest' })
}
async function search() {
  const box = $('#hits')
  const ticket = ++searchId
  const key = query.trim()
  if (!key) {
    box.replaceChildren()
    return
  }
  box.textContent = '查找中…'
  const hits = await findAll(
    root,
    key,
    caseSensitive,
    regexp,
    wholeWord,
    prefs.showHidden,
    prefs.fileFilter,
    prefs.fileTypes === 'markdown',
  ).catch((e) => {
    if (ticket === searchId && box.isConnected) box.textContent = String(e)
    return null
  })
  if (!hits || ticket !== searchId || key !== query.trim() || !box.isConnected) return
  box.innerHTML =
    `<p>${hits.length} 处匹配${hits.length === 500 ? '（只显示前 500 处）' : ''}</p>` +
    hits
      .map(
        (h, i) =>
          `<button data-hit="${i}" title="${esc(h.path)}"><b>${esc(filename(h.path))} · ${h.line}:${h.start + 1}</b><span>${esc(h.excerpt)}</span></button>`,
      )
      .join('')
  $$('[data-hit]', box).forEach(
    (b) =>
      (b.onclick = () => {
        const h = hits[Number(b.dataset.hit)]
        load(h.path)
          .then((t) => {
            goto(h.line)
            if (t !== current) return
            const view = t.writer.view
            const line = view.state.doc.line(Math.min(h.line, view.state.doc.lines))
            if (h.end <= line.length) {
              view.dispatch({
                selection: { anchor: line.from + h.start, head: line.from + h.end },
                scrollIntoView: true,
              })
              view.focus()
            }
          })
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
    button('folders', '常用文件夹', 'dir') +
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
    listDocuments(root, prefs.fileTypes === 'all', prefs.showHidden, prefs.fileFilter, prefs.listOrder)
      .then((paths) => {
        if (turn !== id) return
        if (prefs.fileTypes === 'markdown') paths = paths.filter((p) => !p.toLowerCase().endsWith('.txt'))
        if (['name', 'reverse'].includes(prefs.listOrder)) {
          const collator = new Intl.Collator('zh-CN', { numeric: true })
          paths.sort(
            (a, b) => (prefs.listOrder === 'reverse' ? -1 : 1) * collator.compare(filename(a), filename(b)),
          )
        }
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
          for (const b of $$('[data-path]', side)) {
            b.onclick = () => void showDocument(b.dataset.path!).catch(error)
            b.oncontextmenu = (event) => treeContext(event, b, b.dataset.path!)
          }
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
      ? `<div class="sideHeader" title="${esc(root)}">文件夹搜索</div><div id="filter"><input id="folderQuery" placeholder="输入内容并按回车" value="${esc(query)}"><button id="runSearch" title="查找">${icon('search')}</button></div><label class="sensitive"><input type="checkbox" id="sensitive" ${caseSensitive ? 'checked' : ''}>区分大小写</label><label class="sensitive"><input type="checkbox" id="wholeWord" ${wholeWord ? 'checked' : ''}>全词</label><label class="sensitive"><input type="checkbox" id="regexp" ${regexp ? 'checked' : ''}>正则表达式</label><div id="hits"></div>`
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
    $('#wholeWord').onchange = (e) => {
      wholeWord = (e.target as HTMLInputElement).checked
      search().catch(error)
    }
    $('#regexp').onchange = (e) => {
      regexp = (e.target as HTMLInputElement).checked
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
    side.innerHTML = `<div class="sideHeader"><span title="${esc(root)}">${esc(filename(root.replace(/[\\/]+$/, '')))}</span>${button('pinFolder', prefs.pinnedDirs.some((p) => pathKey(p) === pathKey(root)) ? '取消固定' : '固定当前文件夹', prefs.pinnedDirs.some((p) => pathKey(p) === pathKey(root)) ? 'check' : 'pinFolder') + button('treeCreate', '新建文档或文件夹', 'new') + button('refresh', '刷新文件树') + button('detach', '关闭文件夹', 'close')}</div><div id="tree"></div>`
    $('.sideHeader', side).dataset.directory = root
    $('.sideHeader', side).oncontextmenu = (event) => treeContext(event, $('.sideHeader', side), root, true)
    branch($('#tree'), root, id).catch((e) => {
      if (id === turn) $('#tree').textContent = String(e)
    })
  }
}
