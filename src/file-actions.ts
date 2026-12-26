import { extensions, filename, folder, invoke, open, nativeOnly } from './bridge'
import { relocateImages } from './media'
import { prefs, savePrefs } from './config'
import {
  tabs,
  root,
  current,
  type Tab,
  dirty,
  events,
  select,
  saveDoc,
  closeTab,
  load,
  reload,
  remember,
  forgetClosed,
  schedule,
  setRoot,
} from './documents'
import { choose, locateFile } from './side'
import { ask, dialog, esc, panel, promptText, toast, $, $$ } from './ui'

const key = (s: string) => s.replaceAll('\\', '/').replace(/\/+$/, '').toLocaleLowerCase()
export const encodings = [
  'UTF-8',
  'GBK',
  'Big5',
  'Shift_JIS',
  'Windows-1252',
  'EUC-KR',
  'UTF-16LE',
  'UTF-16BE',
]
const same = (a: string, b: string) => key(a) === key(b)
const pinned = (p: string) => prefs.pinnedDirs.some((v) => same(p, v))
function togglePin(p: string) {
  if (!p) return
  prefs.pinnedDirs = pinned(p) ? prefs.pinnedDirs.filter((v) => !same(v, p)) : [p, ...prefs.pinnedDirs]
  savePrefs()
  events.folder()
}
export function folderPicker() {
  const result = panel('常用文件夹', '<div id="dirList"></div>', [
    ['browse', '打开其他文件夹…', 'primary'],
    ['', '关闭'],
  ])
  let folders: string[] = []
  const draw = () => {
    folders = []
    for (const p of [...prefs.pinnedDirs, root, ...prefs.recentDirs]) {
      if (p && !folders.some((item) => same(p, item))) folders.push(p)
    }
    $('#dirList').innerHTML =
      folders
        .map(
          (p, i) =>
            '<div class="dir-item"><button value="' +
            i +
            '" title="' +
            esc(p) +
            '"><b>' +
            esc(filename(p.replace(/[\\/]+$/, ''))) +
            '</b><small>' +
            esc(p) +
            '</small></button><button type="button" data-pin="' +
            i +
            '">' +
            (pinned(p) ? '取消固定' : '固定') +
            '</button>' +
            (prefs.recentDirs.some((v) => same(p, v))
              ? '<button type="button" data-forget-dir="' +
                i +
                '" title="只移除最近记录，保留文件夹和固定项">移出最近</button>'
              : '') +
            '</div>',
        )
        .join('') || '<p>尚未打开文件夹。</p>'
    for (const b of $$('[data-forget-dir]', dialog))
      b.onclick = () => {
        const p = folders[Number(b.dataset.forgetDir)]
        prefs.recentDirs = prefs.recentDirs.filter((v) => !same(v, p))
        savePrefs()
        draw()
      }
    for (const b of $$('[data-pin]', dialog))
      b.onclick = () => {
        togglePin(folders[Number(b.dataset.pin)])
        draw()
      }
  }
  draw()
  return result.then(async (value) => {
    if (!value) return
    nativeOnly()
    const path = value === 'browse' ? await open({ directory: true }) : folders[Number(value)]
    if (!path) return
    await invoke('list_dir', { path })
    setRoot(path)
    choose('files')
  })
}

async function properties(t: Tab) {
  const values = [
    ['文件名', t.name],
    ['位置', t.path || '尚未保存'],
    ['编码', t.encoding + (t.bom ? ' BOM' : '')],
    ['换行', t.eol],
    ['当前状态', dirty(t) ? '有未保存修改' : '无未保存修改'],
  ]
  if (t.path) {
    const data = await invoke<{ bytes: number; created?: number; modified?: number; readonly: boolean }>(
      'document_info',
      { path: t.path },
    )
    const time = (n?: number) => (n ? new Date(n).toLocaleString() : '—')
    values.push(
      ['磁盘大小', data.bytes.toLocaleString() + ' 字节'],
      ['创建时间', time(data.created)],
      ['修改时间', time(data.modified)],
      ['磁盘属性', data.readonly ? '只读' : '常规'],
    )
  }
  await panel(
    '文档属性',
    '<table class="ink-info">' +
      values.map(([k, v]) => '<tr><th>' + esc(k) + '</th><td>' + esc(v) + '</td></tr>').join('') +
      '</table>',
    [['', '关闭', 'primary']],
  )
}

// Keep one reversible, guarded move per open tab. The old content is only
// needed when image paths were changed by that operation.
type LastMove = { from: string; to: string; stamp: string; before?: string }
const lastMove = new WeakMap<Tab, LastMove>()
export async function moveInTree(source: string, dir: string) {
  const t = await load(source)
  if (t !== current || !t.path || !same(source, t.path)) return
  await manage(t, 'moveFile', dir)
  if (t.path && same(folder(t.path), dir)) locateFile(t.path)
}
async function manage(t: Tab, action: string, dropDir?: string) {
  nativeOnly()
  if (!t.path || !t.stamp) throw Error('请先保存文档。')
  if (t.moving || t.locked) throw Error('请先解除只读状态。')
  if (t.saving) await t.saving
  if (t.external) throw Error('磁盘文档已变化，请先重新读取或另存副本。')
  const undo = action === 'undoMove' ? lastMove.get(t) : undefined
  if (action === 'undoMove' && (!undo || !same(undo.to, t.path) || undo.stamp !== t.stamp || dirty(t)))
    throw Error('本标签没有可撤销的移动，或文档在移动后已更改。')
  if (dirty(t)) {
    const answer = await ask('保存当前修改？', '执行文件操作前，需要将当前修改写入原文件。', [
      ['save', '保存并继续', 'primary'],
      ['', '取消'],
    ])
    if (!answer || !(await saveDoc(t)) || dirty(t)) return
  }
  const { path, stamp } = t
  let destination = ''
  if (undo) {
    destination = undo.from
    if (
      !(await ask('恢复原文件位置？', destination + '\n如目标已存在会停止。此前复制的图片将保留。', [
        ['undo', '恢复原位置', 'primary'],
        ['', '取消'],
      ]))
    )
      return
  } else if (action === 'renameFile') {
    const result = await promptText('重命名文档', t.name, '请输入新文件名')
    if (!result || result === t.name) return
    if (
      /[\\/:*?"<>|\x00-\x1f]/.test(result) ||
      /[. ]$/.test(result) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(result)
    )
      throw Error('文件名包含 Windows 不支持的字符或名称。')
    const name = result.includes('.') ? result : result + t.name.slice(t.name.lastIndexOf('.'))
    if (!extensions.includes(name.split('.').at(-1)!.toLowerCase()))
      throw Error('请保留 Markdown 或文本文件扩展名。')
    destination = folder(path) + name
  } else if (action === 'moveFile') {
    const dir = dropDir || (await open({ directory: true, title: '移动文档到文件夹' }))
    if (!dir || same(dir, folder(path))) return
    destination = dir.replace(/[\\/]+$/, '') + '\\' + t.name
    if (
      !(await ask(
        '移动文档？',
        destination + '\n如果检测到本地图片，下一步可以同时复制。其他附件请检查相对路径。',
        [
          ['move', '移动文档', 'primary'],
          ['', '取消'],
        ],
      ))
    )
      return
  } else {
    if (
      !(await ask(
        '移入回收站？',
        path + '\n此操作将关闭文档，并将它移入 Windows 回收站。不会移除图片目录。',
        [
          ['', '取消', 'primary'],
          ['trash', '移入回收站'],
        ],
      ))
    )
      return
  }
  if (
    !tabs.includes(t) ||
    dirty(t) ||
    t.path !== path ||
    t.stamp !== stamp ||
    t.saving ||
    t.moving ||
    t.locked
  )
    throw Error('当前文档已变化，请重试。')
  if (destination && tabs.some((other) => other !== t && other.path && same(destination, other.path)))
    throw Error('目标文件已在其他标签中打开。')
  const previousText = t.text
  const edits = undo
    ? undo.before === undefined
      ? []
      : [{ from: 0, to: t.writer.view.state.doc.length, insert: undo.before }]
    : destination
      ? await relocateImages(t, destination)
      : []
  if (!edits) return
  if (
    !tabs.includes(t) ||
    dirty(t) ||
    t.path !== path ||
    t.stamp !== stamp ||
    t.saving ||
    t.moving ||
    t.locked
  )
    throw Error('当前文档已变化，请重试。')
  t.moving = true
  t.writer.setLocked(true)
  clearTimeout(t.timer)
  try {
    if (destination) {
      const target = await invoke<string>('move_document', { path, destination, stamp })
      t.path = target
      t.name = filename(target)
      t.writer.setPath(target)
      prefs.recent = prefs.recent.filter((p) => !same(p, path))
      forgetClosed(path)
      if (prefs.recordRecent) remember(target)
      else savePrefs()
      if (!root || !key(target).startsWith(key(root) + '/')) setRoot(folder(target))
      if (t === current) select(t)
      toast('文件已更新 · ' + t.name)
    } else {
      await invoke('recycle_doc', { path, stamp })
      t.path = null
      t.stamp = null
      prefs.recent = prefs.recent.filter((p) => !same(p, path))
      forgetClosed(path)
      savePrefs()
    }
  } finally {
    t.moving = false
    t.writer.setLocked(t.locked)
    events.dirty()
    events.folder()
    schedule()
  }
  if (edits.length) {
    t.writer.view.dispatch({ changes: edits, userEvent: 'input.relocate' })
    if (!(await saveDoc(t))) throw Error('文件已经移动，更新后的图片路径尚未保存，请保留此标签。')
  }
  if (undo) lastMove.delete(t)
  else if (destination && t.stamp && t.path && !dirty(t))
    lastMove.set(t, {
      from: path,
      to: t.path,
      stamp: t.stamp,
      before: edits.length ? previousText : undefined,
    })
  if (!destination) {
    await closeTab(t)
    toast('文档已移入回收站')
  }
}
export async function fileCommand(id: string) {
  const t = current
  switch (id) {
    case 'folders':
      return folderPicker()
    case 'pinFolder':
      togglePin(root)
      return
    case 'properties':
      return properties(t)
    case 'newWindow':
      nativeOnly()
      return invoke('new_window')
    case 'readOnly':
      if (t.moving || t.saving) return
      t.writer.setLocked(!t.locked)
      t.locked = !t.locked
      t.host.classList.toggle('locked', t.locked)
      if (t.locked) clearTimeout(t.timer)
      events.activate()
      toast(t.locked ? '已锁定当前标签，点击底栏「只读」可继续编辑。' : '已解除只读')
      return
  }
  if (!t.path) throw Error('当前文档尚未保存。')
  if (id === 'copyPath') {
    await navigator.clipboard.writeText(t.path)
    toast('已复制文件路径')
    return
  }
  if (id === 'revealPath') return invoke('reveal_file', { path: t.path })
  if (id === 'showInTree') return locateFile(t.path)
  if (id === 'reopenEncoding') {
    const encoding = await panel(
      '指定编码重新打开',
      '<p>重新解释磁盘中的字节。转换并保存为其他编码请使用状态栏。</p><div id="commands">' +
        encodings
          .map((v) => '<button value="' + v + '">' + v + (v === t.encoding ? ' · 当前' : '') + '</button>')
          .join('') +
        '</div>',
    )
    if (encoding && encodings.includes(encoding) && current === t) return reload(encoding)
    return
  }
  if (['moveFile', 'renameFile', 'undoMove', 'trashFile'].includes(id)) return manage(t, id)
  throw Error('不支持的文档操作')
}
