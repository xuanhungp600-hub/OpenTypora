import { retain } from './versions'
import { Writer } from './editor'
import { $, ask, error, toast } from './ui'
import {
  desktop,
  extensions,
  filename,
  folder,
  invoke,
  readDoc,
  saveAs,
  nativeOnly,
  type Disk,
} from './bridge'
import { newExtension, prefs, savePrefs, watchSharedPrefs } from './config'
import guide from './welcome.md?raw'

type Meta = {
  name: string
  path: string | null
  stamp: string | null
  encoding: string
  bom: boolean
  eol: string
}
type Snapshot = Meta & { text?: string; pos: number; guide?: boolean }
export type Tab = Meta & {
  text: string
  base: string
  format: string
  writer: Writer
  host: HTMLElement
  timer?: number
  isGuide: boolean
  saving?: Promise<boolean>
  external: boolean
  locked: boolean
  moving?: boolean
}
export const tabs: Tab[] = []
export let current: Tab
let untitled = 0,
  snapshotTimer = 0,
  ready = false
let recentClosed: string[] = []
export function forgetClosed(path?: string) {
  recentClosed = path ? recentClosed.filter((p) => !same(p, path)) : []
}
// Another open window must not put back records that were just cleared.
watchSharedPrefs(() => {
  if (!prefs.recordRecent || !prefs.recent.length) forgetClosed()
  else recentClosed = recentClosed.filter((path) => prefs.recent.some((p) => same(p, path)))
  if (prefs.panel === 'files' || (!root && prefs.panel === 'articles')) events.folder()
  window.dispatchEvent(new Event('inkfold-recent-change'))
})
export let root = ''
export const events = {
  change: () => {},
  cursor: () => {},
  activate: () => {},
  dirty: () => {},
  folder: () => {},
}
const format = (t: Pick<Meta, 'encoding' | 'bom' | 'eol'>) => JSON.stringify([t.encoding, t.bom, t.eol])
export const dirty = (t: Tab) => t.text !== t.base || t.format !== format(t)
export function markDirty(t: Tab) {
  t.format = ''
  events.dirty()
  schedule()
}
const same = (a: string | null, b: string) =>
  a?.toLowerCase().replaceAll('/', '\\') === b.toLowerCase().replaceAll('/', '\\')
export function remember(path: string) {
  if (!prefs.recordRecent) return
  prefs.recent = [path, ...prefs.recent.filter((p) => !same(p, path))].slice(0, 16)
  savePrefs()
}
export function setRoot(path: string) {
  root = path
  if (path && prefs.recordRecent) {
    prefs.recentDirs = [
      path,
      ...prefs.recentDirs.filter((p) => !same(p.replace(/[\\/]+$/, ''), path.replace(/[\\/]+$/, ''))),
    ].slice(0, 16)
    savePrefs()
  }
  events.folder()
  schedule()
}
export function create(doc?: Partial<Disk>, isGuide = false, activate = true, name?: string) {
  const host = document.createElement('section')
  host.hidden = true
  $('#pages').append(host)
  const t: Tab = {
    name:
      name ||
      (doc?.path
        ? filename(doc.path)
        : isGuide
          ? '使用指南.md'
          : '未命名 ' + ++untitled + '.' + newExtension()),
    text: doc?.text ?? (isGuide ? guide.replace(/\r\n?/g, '\n') : ''),
    base: '',
    path: doc?.path || null,
    encoding: doc?.encoding || 'UTF-8',
    bom: doc?.bom ?? false,
    eol: doc?.eol || prefs.defaultEol,
    host,
    stamp: doc?.stamp || null,
    format: '',
    writer: null!,
    isGuide,
    external: false,
    locked: false,
  }
  t.base = t.text
  t.format = format(t)
  t.writer = new Writer(
    host,
    t.text,
    t.path,
    (text) => {
      const changed = dirty(t)
      t.text = text
      schedule()
      if (changed !== dirty(t)) events.dirty()
      if (current === t) events.change()
      clearTimeout(t.timer)
      if (t.path && prefs.autosave)
        t.timer = window.setTimeout(() => {
          if (tabs.includes(t) && dirty(t) && !t.external && prefs.autosave) void saveDoc(t, false, true)
        }, 2000)
    },
    () => {
      if (current === t) events.cursor()
    },
  )
  tabs.push(t)
  if (activate) select(t)
  return t
}
export function select(t: Tab) {
  if (!tabs.includes(t)) return
  if (current && current !== t) current.host.hidden = true
  current = t
  t.host.hidden = false
  events.activate()
  schedule()
}
export function showGuide() {
  const existing = tabs.find((t) => t.isGuide)
  if (existing) select(existing)
  else create(undefined, true)
}
export async function load(path: string, activate = true) {
  let t = tabs.find((t) => same(t.path, path))
  if (!t) {
    const doc = await readDoc(path)
    t = tabs.find((t) => same(t.path, doc.path)) ?? create(doc, false, false)
  }
  if (!root && t.path) setRoot(folder(t.path))
  if (activate) {
    select(t)
    remember(t.path!)
  }
  return t
}
export function reopen() {
  const p = recentClosed.pop() || prefs.recent.find((p) => !tabs.some((t) => same(t.path, p)))
  if (p) return load(p)
  toast('没有可重新打开的文档')
}
export async function saveDoc(t = current, as = false, auto = false): Promise<boolean> {
  if (t.saving) return t.saving
  if (t.moving || (t.locked && !as)) {
    if (!auto) toast('当前文档已锁定，解除只读或使用另存为。')
    return false
  }
  const work = async (): Promise<boolean> => {
    nativeOnly()
    let path = t.path
    let stamp = t.stamp
    if (!path || as) {
      const initial = path || (root ? root.replace(/[\\/]+$/, '') + '\\' : '') + t.name
      const preferred = t.name.split('.').at(-1)?.toLowerCase() || ''
      const first = extensions.includes(preferred) ? preferred : newExtension()
      path = await saveAs('保存 Markdown 文档', initial, [
        first,
        ...extensions.filter((ext) => ext !== first),
      ])
      if (!path) return false
      if (tabs.some((other) => other !== t && same(other.path, path!)))
        throw Error('该文件已在其他标签页打开，请更换文件名。')
      stamp = null
    }
    const { text, bom, eol, encoding } = t
    let doc: Disk
    try {
      doc = await invoke<Disk>('save_doc', { path, text, stamp, eol, bom, encoding })
    } catch (e) {
      if (!String(e).includes('CONFLICT:')) throw e
      t.external = true
      events.dirty()
      if (auto) {
        error('磁盘文件已变化，已暂停自动保存。请手动保存以选择处理方式。')
        return false
      }
      const option = await ask(
        '文件已经变化',
        t.name + ' 在磁盘上的内容已更改或已移走。另存副本可以保留两份内容。',
        [
          ['copy', '另存副本', 'primary'],
          ['overwrite', '覆盖磁盘版本'],
          ['', '取消'],
        ],
      )
      if (!option) return false
      if (option === 'copy') {
        t.saving = undefined
        return saveDoc(t, true)
      }
      doc = await invoke<Disk>('save_doc', { path, text, stamp: null, eol, bom, encoding })
    }
    if (t.path && same(t.path, doc.path) && t.base !== text) void retain(doc.path, t.base)
    t.stamp = doc.stamp
    t.path = doc.path
    t.name = filename(doc.path)
    t.isGuide = false
    t.external = false
    t.base = text
    t.format = format(doc)
    t.writer.setPath(t.path)
    if (!auto) remember(doc.path)
    if (!root) setRoot(folder(doc.path))
    events.dirty()
    events.folder()
    schedule()
    if (!auto) toast('已保存 ' + t.name)
    return true
  }
  t.saving = work()
    .catch((e) => {
      error(e)
      return false
    })
    .finally(() => {
      t.saving = undefined
    })
  return t.saving
}
export async function saveAll() {
  for (const t of tabs) if (dirty(t) && !(await saveDoc(t))) return false
  return !tabs.some(dirty)
}
export async function closeTab(t = current) {
  if (!tabs.includes(t)) return
  if (t.moving) {
    toast('文件操作进行中，请稍候。')
    return
  }
  if (t.saving) await t.saving
  if (dirty(t)) {
    select(t)
    const answer = await ask('保存更改？', `“${t.name}” 有尚未保存的修改。`, [
      ['save', '保存', 'primary'],
      ['discard', '不保存'],
      ['', '取消'],
    ])
    if (!answer || (answer === 'save' && (!(await saveDoc(t)) || dirty(t)))) return
  }
  const idx = tabs.indexOf(t)
  if (idx < 0) return
  if (t.path && prefs.recordRecent) recentClosed = [...recentClosed.slice(-11), t.path]
  clearTimeout(t.timer)
  tabs.splice(idx, 1)
  t.writer.destroy()
  t.host.remove()
  if (!tabs.length) create()
  else if (current === t) select(tabs[Math.min(idx, tabs.length - 1)])
  else events.dirty()
  schedule()
}
export function jump(n: number, column = 1) {
  const v = current.writer.view
  const line = v.state.doc.line(Math.max(1, Math.min(Math.trunc(n), v.state.doc.lines)))
  let offset = Math.min(line.length, Math.max(0, column - 1))
  // Editor integrations pass one-based UTF-16 columns. Do not split a surrogate pair.
  if (offset && /[\uDC00-\uDFFF]/.test(line.text[offset] || '')) offset--
  v.dispatch({ selection: { anchor: line.from + offset }, scrollIntoView: true })
  v.focus()
}
export function insert(text: string, tab = current) {
  if (!tabs.includes(tab)) return
  const v = tab.writer.view
  v.dispatch({ ...v.state.replaceSelection(text), scrollIntoView: true, userEvent: 'input' })
  v.focus()
}
export async function checkExternal() {
  const t = current
  if (!ready || !t?.path || t.saving || t.external) return
  try {
    const stamp = await invoke<string>('doc_stamp', { path: t.path })
    if (t.stamp === stamp || t.saving || !tabs.includes(t) || current !== t) return
  } catch {
    if (t.saving || current !== t) return
  }
  t.external = true
  events.dirty()
  toast('磁盘文件有变化，点击底栏「磁盘已变化」查看。')
}
export async function reload(encoding?: string) {
  const t = current
  if (!t.path) throw Error('当前文档尚未保存到磁盘')
  if (t.saving) await t.saving
  if (t.moving || !tabs.includes(t)) return
  const previous = t.text,
    path = t.path
  if (
    dirty(t) &&
    !(await ask('重新读取文件？', '将放弃当前编辑，读取磁盘上的版本。', [
      ['reload', '重新读取', 'primary'],
      ['', '取消'],
    ]))
  )
    return
  const doc = encoding ? await invoke<Disk>('reopen_encoded', { path, encoding }) : await readDoc(path)
  if (t.path !== path || t.text !== previous || !tabs.includes(t) || t.moving || t.saving)
    throw Error('正文已变化，已取消重新读取。')
  const v = t.writer.view
  v.dispatch({
    changes: { from: 0, to: v.state.doc.length, insert: doc.text },
    selection: { anchor: Math.min(v.state.selection.main.head, doc.text.length) },
    userEvent: 'input.reload',
  })
  clearTimeout(t.timer)
  Object.assign(t, doc, { external: false, base: doc.text, format: format(doc) })
  if (t === current) events.activate()
  events.dirty()
  schedule()
}
export function schedule() {
  if (!ready) return
  window.clearTimeout(snapshotTimer)
  snapshotTimer = window.setTimeout(() => void snapshot().catch((e) => error('草稿暂存失败 ' + e)), 900)
}
export async function snapshot(clean = false) {
  window.clearTimeout(snapshotTimer)
  if (!desktop || !ready) return
  const items: Snapshot[] = tabs.map((t) => ({
    path: t.path,
    name: t.name,
    stamp: t.stamp,
    encoding: t.encoding,
    eol: t.eol,
    bom: t.bom,
    guide: t.isGuide,
    pos: t.writer.view.state.selection.main.head,
    ...(!clean && dirty(t) ? { text: t.text } : {}),
  }))
  await invoke('write_session', {
    data: JSON.stringify(
      clean && !prefs.restore
        ? { v: 1, root: '', items: [], active: 0, clean }
        : { v: 1, root, items, active: tabs.indexOf(current), clean },
    ),
  })
}
export async function restore(primary = true, startup: string[] = []) {
  let recovered = 0,
    missing = 0
  try {
    const raw = desktop ? await invoke<string | null>('read_session') : null
    if (raw) {
      const data = JSON.parse(raw) as {
        v: number
        root: string
        items: Snapshot[]
        active: number
        clean: boolean
      }
      if (data.v === 1 && (prefs.restore || !data.clean)) {
        root = data.root
        for (const item of data.items) {
          let t: Tab
          if (item.text !== undefined) {
            const { name, path, text, encoding, bom, eol, stamp } = item
            t = create(
              { path: path ?? undefined, text, stamp: stamp ?? undefined, encoding, bom, eol },
              item.guide,
              false,
              name,
            )
            t.format = ''
            recovered++
          } else if (item.path) {
            try {
              t = await load(item.path, false)
            } catch {
              missing++
              continue
            }
          } else t = create(undefined, item.guide, false)
          t.writer.view.dispatch({ selection: { anchor: Math.min(item.pos, t.text.length) } })
        }
        if (tabs.length) select(tabs[data.active] ?? tabs[0])
      }
    } else if (primary && (!desktop || !startup.length)) showGuide()
  } catch (e) {
    error('读取上次会话失败 ' + e)
  }
  if (recovered || missing)
    toast(`恢复 ${recovered} 份草稿${missing ? '，' + missing + ' 个文件未能打开' : ''}`)
  ready = true
}
export async function mayQuit() {
  if (tabs.some((t) => t.moving)) {
    toast('请先等待文件操作完成')
    return false
  }
  await Promise.all(tabs.map((t) => t.saving))
  const changed = tabs.filter(dirty)
  if (changed.length) {
    const answer = await ask('退出前保存更改？', changed.map((t) => t.name).join('、'), [
      ['save', '全部保存', 'primary'],
      ['keep', '保留草稿'],
      ['discard', '放弃更改'],
      ['', '取消'],
    ])
    if (!answer || (answer === 'save' && !(await saveAll()))) return false
    await snapshot(answer !== 'keep')
  } else await snapshot(true)
  return true
}
