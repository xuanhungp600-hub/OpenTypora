import { desktop, filename, folder, invoke, nativeOnly, pick, saveAs, to64 } from './bridge'
import { newExtension, prefs, names, savePrefs } from './config'
import { create, markDirty, type Tab } from './documents'
import { error, toast, ask, panel, esc, $$, $ } from './ui'

const extensions: Record<string, string> = {
  html: 'html',
  docx: 'docx',
  pdf: 'pdf',
  htmlPlain: 'html',
  imageExport: 'png',
  rtf: 'rtf',
  odt: 'odt',
  epub: 'epub',
  tex: 'tex',
  rst: 'rst',
  wiki: 'wiki',
  textile: 'textile',
  opml: 'opml',
}
export const exportable = (id: string) => Object.hasOwn(extensions, id) || id === 'print'
export const imports = [
  'docx',
  'odt',
  'epub',
  'html',
  'htm',
  'rtf',
  'tex',
  'latex',
  'wiki',
  'mediawiki',
  'rst',
  'textile',
  'opml',
  'org',
  'csv',
  'tsv',
  'ipynb',
  'pptx',
  'xlsx',
  'adoc',
  'asciidoc',
  'typ',
]
export async function importDocument(file?: string) {
  nativeOnly()
  const path = file || (await pick('导入文档为 Markdown', imports))
  if (!path) return
  toast('正在本地转换 ' + filename(path))
  const ext = path.split('.').at(-1)?.toLowerCase() || ''
  const { localReaders, importLocal } = await import('./offline-import')
  const local = localReaders.includes(ext)
  let text: string
  let engine = '内置'
  if (local && !prefs.usePandoc) {
    try {
      text = await importLocal(path, ext)
    } catch (err) {
      if (!(await invoke<boolean>('has_pandoc'))) throw err
      engine = 'Pandoc'
      text = await invoke<string>('import_document', { path })
    }
  } else if (local && !(await invoke<boolean>('has_pandoc'))) text = await importLocal(path, ext)
  else {
    engine = 'Pandoc'
    text = await invoke<string>('import_document', { path })
  }
  const title = filename(path).replace(/\.[^.]+$/, '')
  const tab = create({ text }, false, true, title + '.' + newExtension())
  markDirty(tab)
  toast('已导入未保存的 Markdown 副本（' + engine + '）。保存前请核对媒体和复杂排版。')
}
type Article = Pick<Tab, 'text' | 'path' | 'name'>
export async function exportBundle(t: Tab) {
  nativeOnly()
  if (!t.path) throw Error('多格式导出前请先保存文档。')
  const ids = Object.keys(extensions)
  const dest = prefs.exportFolder || folder(t.path)
  const article: Article = { text: t.text, path: t.path, name: t.name }
  const done = panel(
    '同时导出多种格式',
    '<p>在 ' +
      esc(dest) +
      ' 下新建独立的导出目录，保留之前的文件。</p><div id="manyFormats">' +
      ids
        .map(
          (id) =>
            '<label><input type="checkbox" data-format="' +
            id +
            '" ' +
            (['pdf', 'html', 'docx'].includes(id) ? 'checked' : '') +
            '>' +
            esc((prefs.exportLabels[id] || names[id]).replace(/…$/, '').replace('导出 ', '')) +
            '</label>',
        )
        .join('') +
      '</div><label class="allFormats"><input type="checkbox" id="allFormats"> 全选</label>',
    [
      ['ok', '开始导出', 'primary'],
      ['', '取消'],
    ],
  )
  const checks = $$('[data-format]') as HTMLInputElement[]
  $<HTMLInputElement>('#allFormats').onchange = (e) =>
    checks.forEach((v) => (v.checked = (e.target as HTMLInputElement).checked))
  if ((await done) !== 'ok') return
  const selected = checks.filter((v) => v.checked).map((v) => v.dataset.format!)
  if (!selected.length) {
    toast('未选择导出格式。')
    return
  }
  const directory = await invoke<string>('create_export_folder', { path: dest })
  const failed: string[] = []
  for (const id of selected) {
    try {
      await exportTab(article, id, directory)
    } catch (e) {
      failed.push(names[id] + ' ' + String(e))
    }
  }
  const result = await panel(
    '已完成 ' + (selected.length - failed.length) + ' / ' + selected.length + ' 项导出',
    '<p id="exportLocation">' +
      esc(directory) +
      '</p>' +
      failed.map((v) => '<p class="danger">' + esc(v) + '</p>').join(''),
    [
      ['show', '在资源管理器中显示'],
      ['', '完成', 'primary'],
    ],
  )
  if (result === 'show') await invoke('reveal_file', { path: directory })
}
const previous = new WeakMap<Article, { path: string | null; kind: string; dest: string; name: string }>()
export async function exportTab(t: Article, requested: string, directory = '') {
  const record = previous.get(t)
  const last =
    requested === 'repeatExport' && record?.path === t.path && record?.name === t.name ? record : undefined
  const kind = requested === 'repeatExport' ? last?.kind || prefs.lastExport : requested
  if (!exportable(kind)) throw Error('未选择有效的导出格式')
  const { text, path, name } = t
  const title = name.replace(/\.[^.]+$/, '')
  const engine = await import('./export')
  if (kind === 'print') return engine.printPdf(text, path, title)
  nativeOnly()
  const ext = kind === 'imageExport' ? prefs.imageType : extensions[kind]
  const base = prefs.exportFolder
    ? prefs.exportFolder.replace(/[\\/]+$/, '') + '\\'
    : path
      ? folder(path)
      : ''
  const label = (prefs.exportLabels[kind] || names[kind] || ext).replace(/…$/, '')
  const leaf = title + (kind === 'htmlPlain' ? '.plain' : '') + '.' + ext
  let dest = directory ? directory + '\\' + leaf : ''
  if (!directory && last && last.dest.toLowerCase().endsWith('.' + ext)) {
    const choice = await ask('再次导出', '将用当前正文和排版替换上次导出的文件 “' + last.dest + '”。', [
      ['overwrite', '替换上次导出', 'primary'],
      ['save', '另存到…'],
      ['', '取消'],
    ])
    if (!choice) return
    if (choice === 'overwrite') dest = last.dest
  }
  if (!dest) dest = (await saveAs(label, base + leaf, ext === 'jpg' ? ['jpg', 'jpeg'] : [ext])) || ''
  if (!dest) return
  const actual = dest.toLowerCase().split('.').at(-1)
  if (actual !== ext && !(ext === 'jpg' && actual === 'jpeg')) throw Error('请使用 .' + ext + ' 扩展名')
  toast('正在导出 ' + ext.toUpperCase() + '…')
  if (kind === 'pdf') {
    const release = await engine.preparePrint(text, path, title)
    try {
      await invoke('print_pdf', {
        path: dest,
        paper: prefs.printPaper,
        landscape: prefs.printLandscape,
        margins: prefs.printMargins,
      })
    } finally {
      release()
    }
  } else if (kind === 'html' || kind === 'htmlPlain' || kind === 'docx' || kind === 'imageExport') {
    const output = await engine.makeExport(
      kind === 'imageExport' ? (ext === 'jpg' ? 'jpg' : 'png') : kind,
      text,
      path,
      title,
    )
    await invoke('write_export', { path: dest, data: to64(output) })
  } else {
    const markdown = prefs.exportFront
      ? text
      : text.replace(/^---[ \t]*\n(?=[^\n]+:)[\s\S]*?\n(?:---|\.\.\.)[ \t]*\n/, '')
    if (prefs.usePandoc && (await invoke<boolean>('has_pandoc')))
      await invoke('convert_document', { path: dest, kind: ext, markdown, title })
    else {
      const output = await engine.extendedExport(ext, markdown, path, title)
      await invoke('write_converted_file', { path: dest, kind: ext, data: to64(output) })
    }
  }
  if (directory) return
  previous.set(t, { path, name, kind, dest })
  prefs.lastExport = kind
  savePrefs()
  toast('已导出到 ' + dest)
  if (prefs.afterExport) await invoke('reveal_file', { path: dest }).catch(error)
}
