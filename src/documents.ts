import { retain } from './versions'
import { Writer } from './editor'
import { $, ask, error, toast } from './ui'
import { desktop, filename, folder, invoke, readDoc, saveAs, nativeOnly, type Disk } from './bridge'
import { prefs, savePrefs } from './config'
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
}
export const tabs: Tab[] = []
export let current: Tab
let untitled = 0,
  snapshotTimer = 0,
  ready = false
let recentClosed: string[] = []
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
  prefs.recent = [path, ...prefs.recent.filter((p) => !same(p, path))].slice(0, 16)
  savePrefs()
}
export function setRoot(path: string) {
  root = path
  events.folder()
  schedule()
}
export function create(doc?: Partial<Disk>, isGuide = false, activate = true, name?: string) {
  const host = document.createElement('section')
  host.hidden = true
  $('#pages').append(host)
  const t: Tab = {
    name: name || (doc?.path ? filename(doc.path) : isGuide ? '使用指南.md' : `未命名 ${++untitled}.md`),
    text: doc?.text ?? (isGuide ? guide.replace(/\r\n?/g, '\n') : ''),
    base: '',
    path: doc?.path || null,
    encoding: doc?.encoding || 'UTF-8',
    bom: doc?.bom ?? false,
    eol: doc?.eol || 'CRLF',
    host,
    stamp: doc?.stamp || null,
    format: '',
    writer: null!,
    isGuide,
    external: false,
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
  const work = async (): Promise<boolean> => {
    nativeOnly()
    let path = t.path
    let stamp = t.stamp
    if (!path || as) {
      const initial = path || (root ? root.replace(/[\\/]+$/, '') + '\\' : '') + t.name
      path = await saveAs('保存 Markdown 文档', initial, [
        'md',
        'markdown',
        'txt',
        'mdown',
        'mkd',
        'qmd',
        'mdx',
        'rmd',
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
  if (t.path) recentClosed = [...recentClosed.slice(-11), t.path]
  clearTimeout(t.timer)
  tabs.splice(idx, 1)
  t.writer.destroy()
  t.host.remove()
  if (!tabs.length) create()
  else if (current === t) select(tabs[Math.min(idx, tabs.length - 1)])
  else events.dirty()
  schedule()
}
export function jump(n: number) {
  const v = current.writer.view
  const line = v.state.doc.line(Math.max(1, Math.min(n, v.state.doc.lines)))
  v.dispatch({ selection: { anchor: line.from }, scrollIntoView: true })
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
export async function reload() {
  const t = current
  if (!t.path) return
  if (
    dirty(t) &&
    !(await ask('重新读取文件？', '将放弃当前编辑，读取磁盘上的版本。', [
      ['reload', '重新读取', 'primary'],
      ['', '取消'],
    ]))
  )
    return
  const doc = await readDoc(t.path)
  const v = t.writer.view
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: doc.text } })
  Object.assign(t, doc, { external: false, base: doc.text, format: format(doc) })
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
    data: JSON.stringify({ v: 1, root, items, active: tabs.indexOf(current), clean }),
  })
}
export async function restore() {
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
    } else if (!desktop || !(await invoke<string[]>('startup_paths')).length) showGuide()
  } catch (e) {
    error('读取上次会话失败 ' + e)
  }
  if (recovered || missing)
    toast(`恢复 ${recovered} 份草稿${missing ? '，' + missing + ' 个文件未能打开' : ''}`)
  ready = true
}
export async function mayQuit() {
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
