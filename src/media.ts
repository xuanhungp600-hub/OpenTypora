import { ensureSyntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { filename, folder, invoke, readImage, saveAs } from './bridge'
import { prefs } from './config'
import { current, dirty, saveDoc, events, type Tab } from './documents'
import { ask, toast, panel, esc, $ } from './ui'

export const imageUrl = (src: string) =>
  (prefs.imageDot ? './' : '') +
  src
    .split('/')
    .map((v) => encodeURIComponent(v).replaceAll('(', '%28').replaceAll(')', '%29'))
    .join('/')
type MediaRef = { from: number; to: number; src: string }
const inlineData = /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp);base64,/i
export function imageReferences(state: EditorState, remote = false) {
  const tree = ensureSyntaxTree(state, state.doc.length, 500)
  if (!tree) throw Error('文档仍在解析，请稍后重试。')
  const result: MediaRef[] = [],
    ids = new Set<string>(),
    defs = new Map<string, MediaRef>()
  const key = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
  function ref(from: number, to: number) {
    let src = state.sliceDoc(from, to)
    if (src.startsWith('<') && src.endsWith('>')) {
      from++
      to--
      src = src.slice(1, -1)
    }
    return { from, to, src: src.replace(/\\([() ])/g, '$1').replace(/&amp;/g, '&') }
  }
  tree.iterate({
    enter(node) {
      if (/^(FencedCode|CodeBlock|InlineCode|InlineFormula|BlockMath|CommentBlock)$/.test(node.name))
        return false
      if (node.name === 'Image') {
        const url = node.node.getChild('URL')
        if (url) result.push(ref(url.from, url.to))
        else {
          const parts = /^!\[([^\]]*)\](?:\[([^\]]*)\])?/.exec(state.sliceDoc(node.from, node.to))
          if (parts) ids.add(key(parts[2] || parts[1]))
        }
        return false
      }
      if (node.name === 'LinkReference') {
        const url = node.node.getChild('URL')
        const label = /^\[([^\]]+)\]:/.exec(state.sliceDoc(node.from, node.to))
        if (url && label && !defs.has(key(label[1]))) defs.set(key(label[1]), ref(url.from, url.to))
        return false
      }
      if (node.name === 'HTMLTag' || node.name === 'HTMLBlock') {
        const html = state.sliceDoc(node.from, node.to)
        for (const match of html.matchAll(
          /<img\s+[^>\n]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^ \t>]+))/gi,
        )) {
          const src = match[1] || match[2] || match[3]
          const from = node.from + match.index! + match[0].lastIndexOf(src)
          result.push(ref(from, from + src.length))
        }
        return false
      }
    },
  })
  for (const id of ids) {
    const def = defs.get(id)
    if (def) result.push(def)
  }
  return result
    .sort((a, b) => a.from - b.from)
    .filter((r) =>
      remote
        ? /^https:\/\//i.test(r.src)
        : (r.src && !/^(?:[a-z][\w+.-]*:|[\\/]{2}|#)/i.test(r.src)) || inlineData.test(r.src),
    )
}

async function stageImages(t: Tab, target: string, refs: MediaRef[], mode: string) {
  const original = t.writer.view.state.doc
  const changes: { from: number; to: number; insert: string }[] = []
  const known = new Map<string, string>()
  let total = 0
  for (const { from, to, src } of refs) {
    const data = inlineData.test(src)
    const local = data ? src : src.split(/[?#]/, 1)[0]
    let next = known.get(local)
    if (!next) {
      if (!t.path && !data) throw Error('请先保存 Markdown 文档，再整理相对路径图片。')
      const value = data ? src : await readImage(local, t.path)
      total += value.length
      if (total > 256 * 1024 * 1024) throw Error('本次图片总量超过 192 MiB，请分批整理。')
      const name = data
        ? 'image'
        : decodeURIComponent(filename(local)).replace(/-[\da-f]{20}(?=\.[^./]+$)/i, '')
      next = imageUrl(
        await invoke<string>('import_image', {
          path: target,
          folder: mode,
          name,
          data: value.slice(value.indexOf(',') + 1),
        }),
      )
      known.set(local, next)
    }
    if (t.writer.view.state.doc !== original) throw Error('整理时正文已改变，已停止修改引用。')
    const insert = next + (data ? '' : src.slice(local.length))
    if (insert !== original.sliceString(from, to)) changes.push({ from, to, insert })
  }
  return changes
}
export async function organize(t: Tab) {
  if (t.locked || t.moving || !t.path) throw Error('请先保存文档并解除只读状态。')
  const path = t.path,
    doc = t.writer.view.state.doc
  const refs = imageReferences(t.writer.view.state)
  if (!refs.length) {
    toast('没有可整理的相对路径图片或内嵌图片')
    return
  }
  const mode = await ask(
    '整理文档图片',
    '检测到 ' + refs.length + ' 处图片引用。复制到所选子目录并更新链接。原图保留，代码示例不改动。',
    [
      ['named', '文档名.assets', 'primary'],
      ['assets', 'assets'],
      ['images', 'images'],
      ['', '取消'],
    ],
  )
  if (!mode) return
  toast('正在整理图片…')
  const edits = await stageImages(t, path, refs, mode)
  if (t.path !== path || t.locked || t.moving || doc !== t.writer.view.state.doc)
    throw Error('文档发生变化，已取消修改。')
  if (edits.length) t.writer.view.dispatch({ changes: edits, userEvent: 'input.organize' })
  toast('已更新 ' + edits.length + ' 处图片路径，原图保留。')
}
export async function relocateImages(t: Tab, to: string) {
  if (!t.path) return []
  const moving = folder(t.path).toLowerCase() !== folder(to).toLowerCase()
  const stem = filename(t.path).replace(/\.[^.]+$/, '') + '.assets/'
  const refs = imageReferences(t.writer.view.state).filter(
    (r) =>
      !inlineData.test(r.src) &&
      (moving || decodeURIComponent(r.src).replace(/^\.\//, '').toLowerCase().startsWith(stem.toLowerCase())),
  )
  if (!refs.length) return []
  const choice = await ask(
    '同时整理图片？',
    '文档包含 ' +
      refs.length +
      ' 处本地图片。可以复制到目标文档的同名 .assets 目录并更新引用。原图将保留，其他文档仍可使用。',
    [
      ['copy', '复制并更新', 'primary'],
      ['keep', '仅移动文档'],
      ['', '取消'],
    ],
  )
  if (!choice) return null
  return choice === 'copy' ? stageImages(t, to, refs, 'named') : []
}
export async function saveImageAs(img: HTMLImageElement, path: string | null) {
  const data = img.src
  const ext = /^data:image\/(png|jpe?g|gif|bmp|webp|avif);base64,/i.exec(data)?.[1]?.replace('jpeg', 'jpg')
  if (!ext) throw Error('请使用本地位图。')
  const original = img.dataset.image || ''
  const title =
    original.length < 256 && original
      ? decodeURIComponent(filename(original.split(/[?#]/)[0])).replace(/\.[^.]+$/, '')
      : '图片'
  const out = await saveAs(
    '图片另存为',
    (path ? folder(path) : '') + title + '.' + ext,
    ext === 'jpg' ? ['jpg', 'jpeg'] : [ext],
  )
  if (!out) return
  await invoke('save_resource', { path: out, data: data.slice(data.indexOf(',') + 1) })
  toast('已保存图片')
}

// A resource operation changes a real file. Require explicit confirmation,
// keep reference changes together, and never edit similarly named code samples.
export async function manageImage(img: HTMLImageElement, t: Tab, recycle: boolean) {
  const path = t.path
  const src = img.dataset.image || ''
  const data = img.src.split(',', 2)[1]
  const doc = t.writer.view.state.doc
  if (!path || !src || !data || t.locked || t.saving || t.moving || t.external)
    throw Error('请先保存文档，再管理本地图片。')
  const clean = (s: string) =>
    decodeURIComponent(s.split(/[?#]/)[0])
      .replaceAll('\\', '/')
      .replace(/^(?:\.\/)+/, '')
  const local = clean(src)
  if (!local || /^(?:[a-z]+:|\/)/i.test(local)) throw Error('请使用文档目录下的相对路径图片。')
  const refs = imageReferences(t.writer.view.state).filter((r) => {
    try {
      return clean(r.src).toLowerCase() === local.toLowerCase()
    } catch {
      return false
    }
  })
  if (!refs.length) throw Error('未找到可更新的原图引用。')
  let destination = '',
    action = ''
  if (recycle) {
    const ok = await ask(
      '将原图移入回收站？',
      local +
        '\n当前文档有 ' +
        refs.length +
        ' 处引用，移除后引用将显示为缺图，其他文档也可能受影响。可以在 Windows 回收站中恢复原图。',
      [
        ['', '取消', 'primary'],
        ['recycle', '移入回收站'],
      ],
    )
    if (ok !== 'recycle') return false
    action = ok
  } else {
    const answer = panel(
      '重命名、移动或复制图片',
      '<p class="ink-dir-path">原图　' +
        esc(local) +
        '</p><label>目标相对路径<input id="picturePath" required autofocus value="' +
        esc(local) +
        '"></label>' +
        '<p>可更改文件名或使用已存在的子目录。保存本文并更新 ' +
        refs.length +
        ' 处引用。移动会影响其他文档，复制保留原图。</p>',
      [
        ...(!img.src.startsWith('data:image/svg') ? [['copy', '复制并更新', 'primary']] : []),
        ['move', '移动并更新'],
        ['', '取消'],
      ],
    )
    const input = $<HTMLInputElement>('#picturePath')
    input.setSelectionRange(
      local.lastIndexOf('/') + 1,
      Math.max(local.lastIndexOf('.'), local.lastIndexOf('/') + 1),
    )
    action = await answer
    if (!['copy', 'move'].includes(action)) return false
    destination = input.value.trim().replaceAll('\\', '/')
    if (!destination || destination === local) return false
  }
  if (
    t !== current ||
    t.writer.view.state.doc !== doc ||
    t.path !== path ||
    t.locked ||
    t.moving ||
    t.saving ||
    t.external
  )
    throw Error('文档已改变，请重试。')
  if (!recycle && dirty(t) && !(await saveDoc(t))) return false
  if (
    t !== current ||
    t.writer.view.state.doc !== doc ||
    t.path !== path ||
    t.locked ||
    t.moving ||
    t.saving ||
    t.external
  )
    throw Error('操作已取消，请核对当前文档。')
  let relative = ''
  t.moving = true
  t.writer.setLocked(true)
  try {
    relative = await invoke<string>('manage_image', {
      path,
      src,
      data,
      action,
      destination: destination || null,
    })
  } finally {
    t.moving = false
    t.writer.setLocked(t.locked)
  }
  events.folder()
  if (!relative) {
    toast('原图已移入回收站，文档引用保留。')
    return true
  }
  const changes = refs.map(({ from, to, src }) => ({
    from,
    to,
    insert: imageUrl(relative) + src.slice(src.split(/[?#]/)[0].length),
  }))
  t.writer.view.dispatch({ changes, userEvent: 'input.relocate' })
  if (!(await saveDoc(t))) throw Error('图片已处理，引用修改尚未写入。请保留当前标签并另存。')
  toast('已更新 ' + changes.length + ' 处图片引用')
  return true
}
