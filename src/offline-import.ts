import { blockText, codeLabel, diagramText, mathText, inlineCode, asQuote } from './interchange'
import { unzipSync, strToU8 } from 'fflate'
import { invoke, to64 } from './bridge'
import { fromHtml } from './clipboard'
import { formatTable } from './editor-table'
import { records } from './tabular'

export const localReaders = ['docx', 'odt', 'epub', 'html', 'htm', 'opml', 'csv', 'tsv']
const limit = 32 * 1024 * 1024
function decode(content: Uint8Array) {
  return new TextDecoder('utf-8', { fatal: true }).decode(content)
}
function parse(xml: string) {
  if (/<!ENTITY/i.test(xml)) throw Error('无法读入带外部实体的 XML。')
  const dom = new DOMParser().parseFromString(xml, 'application/xml')
  if (dom.querySelector('parsererror')) throw Error('文档 XML 内容不完整。')
  return dom
}
const tag = (el: Element, name: string) => el.getElementsByTagNameNS('*', name)[0]
const all = (el: Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name))
const attr = (el: Element | undefined, name: string) =>
  el ? Array.from(el.attributes).find((a) => a.localName === name)?.value || '' : ''
function table(rows: string[][], align: string[] = []) {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 1)
  if (!rows.length) return ''
  if (width * rows.length > 150000) throw Error('表格过大，请分批导入。')
  const complete = rows.map((r) =>
    Array.from({ length: width }, (_, i) => (r[i] || '').replace(/\r?\n/g, '<br>')),
  )
  if (complete.length === 1) complete.push(Array(width).fill(''))
  return formatTable({ rows: complete, align: Array.from({ length: width }, (_, i) => align[i] || '---') })
}
function delimiter(text: string, sep: ',' | '\t') {
  return table(records(text, sep))
}
function unpack(bytes: Uint8Array) {
  let total = 0,
    count = 0
  return unzipSync(bytes, {
    filter: (f) => {
      if (++count > 4096 || f.name.includes('\\') || /(^|\/)\.\.(?:\/|$)/.test(f.name))
        throw Error('压缩文档中的条目无效或过多。')
      if (!/\.(?:xml|rels|opf|x?html?|png|jpe?g|gif|webp|avif|bmp)$/i.test(f.name)) return false
      total += f.originalSize
      if (total > 64 * 1024 * 1024 || f.originalSize > limit) throw Error('文档解压后过大。')
      return true
    },
  })
}
type Files = Record<string, Uint8Array>
const resolve = (base: string, ref: string) => {
  if (!ref || /^[a-z]+:|^\/\//i.test(ref)) return ''
  try {
    return decodeURIComponent(new URL(ref, 'https://book.local/' + base).pathname.slice(1))
  } catch {
    return ''
  }
}
function media(files: Files) {
  const known = new Map<string, string>()
  let size = 0
  return (path: string) => {
    const ext = path.toLowerCase().split('.').at(-1)?.replace(/^jpg$/, 'jpeg')
    if (!ext || !['png', 'jpeg', 'gif', 'webp', 'avif', 'bmp'].includes(ext) || !Object.hasOwn(files, path))
      return ''
    let link = known.get(path)
    if (!link) {
      link = 'data:image/' + ext + ';base64,' + to64(files[path])
      known.set(path, link)
    }
    size += link.length
    if (size > limit) throw Error('嵌入图片过大。请使用 Pandoc 导入文本。')
    return link
  }
}
function word(files: Files) {
  const file = files['word/document.xml']
  if (!file) throw Error('找不到 Word 正文。')
  const root = parse(decode(file)).documentElement,
    body = tag(root, 'body')
  const rels = files['word/_rels/document.xml.rels']
  const noteFile = files['word/footnotes.xml']
  const usedNotes = new Set<string>()
  const targets = new Map<string, string>()
  const photo = media(files)
  if (rels)
    for (const rel of all(parse(decode(rels)).documentElement, 'Relationship'))
      targets.set(attr(rel, 'Id'), attr(rel, 'Target'))
  function inlines(el: Element, level = 0): string {
    if (level > 48) return el.textContent || ''
    const name = el.localName
    if (['rPr', 'pPr', 'del', 'instrText', 'fldChar', 'bookmarkStart', 'bookmarkEnd'].includes(name))
      return ''
    if (name === 'sdt' && tag(el, 'checkbox'))
      return attr(tag(el, 'checked'), 'val') === '1' ? '- [x]' : '- [ ]'
    if (name === 'drawing') {
      const data = tag(el, 'docPr')
      const label = attr(data, 'name')
      const description = attr(data, 'descr')
      if (description && ['行内公式', '独立公式', '公式'].includes(label))
        return mathText(description, label === '独立公式')
      if (label.startsWith('InkFoldDiagram:')) {
        const diagram = diagramText(label.slice('InkFoldDiagram:'.length), description)
        if (diagram) return diagram
      }
    }
    if (name === 'footnoteReference') {
      const id = attr(el, 'id')
      if (/^\d+$/.test(id)) {
        usedNotes.add(id)
        return '[^' + id + ']'
      }
    }
    if (name === 't') return el.textContent || ''
    if (name === 'tab') return '\t'
    if (name === 'br') return attr(el, 'type') === 'page' ? '\n\n<!-- pagebreak -->\n\n' : '  \n'
    if (name === 'blip') {
      const ref = targets.get(attr(el, 'embed')) || ''
      const url = photo(resolve('word/document.xml', ref))
      return url ? '![图片](' + url + ')' : ''
    }
    const inner = Array.from(el.children, (n) => inlines(n, level + 1)).join('')
    if (name === 'hyperlink') {
      const url = targets.get(attr(el, 'id')) || '#' + attr(el, 'anchor')
      // Local bookmarks around formula references are generated by the
      // Word exporter. Preserve the original label instead of a stale secN.
      if (/^#sec\d+$/.test(url) && /^\$\\(?:eqref|ref)\s*\{[^{}]+\}\$$/.test(inner)) return inner
      return /^(?:https?:|mailto:|#)/i.test(url) ? '[' + inner + '](' + encodeURI(url) + ')' : inner
    }
    if (name !== 'r' || !inner.trim() || inner.startsWith('![') || inner.startsWith('[^')) return inner
    const style = tag(el, 'rPr')
    if (!style) return inner
    const has = (key: string) =>
      !!tag(style, key) && !['0', 'false', 'off', 'none'].includes(attr(tag(style, key), 'val'))
    let out = inner
    if (has('b')) out = '**' + out + '**'
    if (has('i')) out = '*' + out + '*'
    if (!has('noProof') && /^consolas$/i.test(attr(tag(style, 'rFonts'), 'ascii'))) return inlineCode(inner)
    if (has('strike')) out = '~~' + out + '~~'
    if (has('u')) out = '<u>' + out + '</u>'
    return out
  }
  const rows: string[] = []
  let toc = false
  for (const el of body.children) {
    if (el.localName === 'p') {
      const raw = inlines(el)
      const style = attr(tag(el, 'pStyle'), 'val')
      if (style === 'InkTOC') {
        if (!toc) rows.push('[TOC]')
        toc = true
        continue
      }
      if (style === 'InkQuote' || style.startsWith('InkAlert')) {
        rows.push(asQuote(style, raw))
        continue
      }
      const heading = /(?:heading|标题)\s*([1-6])/i.exec(style)
      if (heading) {
        rows.push('#'.repeat(Number(heading[1])) + ' ' + raw)
        continue
      }
      if (/^(?:code|sourcecode|preformatted|InkCode_|InkFrontMatter)/i.test(style)) {
        const code = raw.replace(/  \n/g, '\n').replace(/\n$/, '')
        rows.push(style === 'InkFrontMatter' ? '---\n' + code + '\n---' : blockText(code, codeLabel(style)))
        continue
      }
      if (tag(el, 'numPr'))
        rows.push('  '.repeat(Math.min(12, Number(attr(tag(el, 'ilvl'), 'val')) || 0)) + '- ' + raw)
      else if (raw.trim()) rows.push(raw)
    } else if (el.localName === 'tbl') {
      const first = tag(el, 'tr')
      const align = first
        ? all(first, 'tc').map((c) => {
            const a = attr(tag(c, 'jc'), 'val')
            return a === 'center'
              ? ':---:'
              : a === 'right' || a === 'end'
                ? '---:'
                : a === 'left' || a === 'start'
                  ? ':---'
                  : '---'
          })
        : []
      rows.push(
        table(
          Array.from(el.children)
            .filter((el) => el.localName === 'tr')
            .map((tr) =>
              Array.from(tr.children)
                .filter((td) => td.localName === 'tc')
                .map((td) =>
                  all(td, 'p')
                    .map((p) => inlines(p))
                    .join('<br>'),
                ),
            ),
          align,
        ),
      )
    }
  }
  if (noteFile && usedNotes.size) {
    for (const note of all(parse(decode(noteFile)).documentElement, 'footnote')) {
      const id = attr(note, 'id')
      if (!usedNotes.has(id)) continue
      const body = all(note, 'p')
        .map((p) => inlines(p).trim())
        .join('\n    ')
      rows.push('[^' + id + ']: ' + body)
    }
  }
  return rows.join('\n\n')
}
function odt(files: Files) {
  const root = parse(decode(files['content.xml'])).documentElement,
    body = tag(root, 'text'),
    photo = media(files)
  const notes: string[] = []
  let toc = false
  function text(el: Node, depth = 0): string {
    if (el.nodeType === Node.TEXT_NODE) return el.textContent || ''
    if (!(el instanceof Element) || depth > 42) return ''
    if (el.localName === 'note') {
      const label = tag(el, 'note-citation')?.textContent || ''
      const id = /^\d+$/.test(label) ? label : String(notes.length + 1)
      const body = tag(el, 'note-body')
      if (body)
        notes.push(
          '[^' +
            id +
            ']: ' +
            text(body, depth + 1)
              .trim()
              .replace(/\n/g, '\n    '),
        )
      return '[^' + id + ']'
    }
    if (el.localName === 'note-ref') return '[^' + (el.textContent || '') + ']'
    if (el.localName === 'frame') {
      const title = tag(el, 'title')?.textContent || ''
      const description = tag(el, 'desc')?.textContent || ''
      if (title.startsWith('InkFoldDiagram:')) {
        const diagram = diagramText(title.slice('InkFoldDiagram:'.length), description)
        if (diagram) return diagram
      }
    }
    if (el.localName === 'image') {
      const url = photo(resolve('content.xml', attr(el, 'href')))
      return url ? '![图片](' + url + ')' : ''
    }
    if (el.localName === 's') return ' '.repeat(Math.max(1, Math.min(1000, Number(attr(el, 'c')) || 1)))
    if (el.localName === 'tab') return '\t'
    if (el.localName === 'line-break') return '  \n'
    const inner = Array.from(el.childNodes, (n) => text(n, depth + 1)).join('')
    if (el.localName === 'a' && /^https?:/i.test(attr(el, 'href')))
      return '[' + inner + '](' + encodeURI(attr(el, 'href')) + ')'
    if (el.localName === 'span') {
      const name = attr(el, 'style-name')
      if (name === 'Bold') return '**' + inner + '**'
      if (name === 'Italic') return '*' + inner + '*'
      if (name === 'Underline') return '<u>' + inner + '</u>'
      if (name === 'Strike') return '~~' + inner + '~~'
      if (name === 'Mono') {
        let p = el.parentElement
        while (p && p.localName === 'span') p = p.parentElement
        if (!/^(?:InkCode_|InkFrontMatter|Code)/.test(attr(p || undefined, 'style-name')))
          return inlineCode(inner)
      }
    }
    if (el.localName === 'list-item') return '- ' + inner + '\n'
    return inner
  }
  const converted = Array.from(body.children, (el) => {
    if (el.localName === 'h')
      return '#'.repeat(Math.min(6, Math.max(1, Number(attr(el, 'outline-level')) || 1))) + ' ' + text(el)
    if (el.localName === 'table') {
      const rows = all(el, 'table-row')
      const align = rows.length
        ? all(rows[0], 'table-cell').map((c) => {
            const style = attr(tag(c, 'p'), 'style-name')
            return style === 'InkCell_center'
              ? ':---:'
              : style === 'InkCell_right'
                ? '---:'
                : style === 'InkCell_left'
                  ? ':---'
                  : '---'
          })
        : []
      return table(
        rows.map((row) => all(row, 'table-cell').map((c) => text(c))),
        align,
      )
    }
    const style = attr(el, 'style-name')
    if (style === 'InkTOC') {
      if (toc) return ''
      toc = true
      return '[TOC]'
    }
    if (style === 'InkQuote' || style.startsWith('InkAlert')) return asQuote(style, text(el))
    if (style === 'Break') return '<!-- pagebreak -->'
    if (el.localName === 'p' && /^(?:Code|InkCode_|InkFrontMatter)/.test(style)) {
      const code = text(el).replace(/  \n/g, '\n').replace(/\n$/, '')
      return style === 'InkFrontMatter' ? '---\n' + code + '\n---' : blockText(code, codeLabel(style))
    }
    return text(el)
      .trim()
      .replace(/^•\s+/, '- ')
      .replace(/^- ([☑☐])\s*/, (_, box) => (box === '☑' ? '- [x] ' : '- [ ] '))
  }).filter(Boolean)
  return [...converted, ...notes].join('\n\n')
}
function epub(files: Files) {
  const manifest = parse(decode(files['META-INF/container.xml'])).documentElement
  const file = attr(tag(manifest, 'rootfile'), 'full-path')
  if (!Object.hasOwn(files, file)) throw Error('EPUB 缺少内容清单。')
  const opf = parse(decode(files[file])).documentElement
  const targets = new Map(all(opf, 'item').map((n) => [attr(n, 'id'), resolve(file, attr(n, 'href'))]))
  const photo = media(files)
  let total = 0
  return all(opf, 'itemref')
    .map((n) => {
      const path = targets.get(attr(n, 'idref'))
      if (!path || !Object.hasOwn(files, path)) return ''
      total += files[path].length
      if (total > limit) throw Error('EPUB 正文过长。')
      const content = parse(decode(files[path])).documentElement
      for (const img of all(content, 'img')) {
        const data = photo(resolve(path, attr(img, 'src')))
        if (data) img.setAttribute('src', data)
      }
      return fromHtml(tag(content, 'body')?.innerHTML || '', true)
    })
    .filter(Boolean)
    .join('\n\n')
}
function outline(source: string) {
  const root = parse(source).documentElement
  function parseItems(el: Element, depth: number): string {
    if (depth > 80) throw Error('大纲层次过深。')
    return Array.from(el.children)
      .filter((child) => child.localName === 'outline')
      .map((child) => {
        const rawLevel = attr(child, '_inkfoldLevel')
        const level = /^[1-6]$/.test(rawLevel) ? Number(rawLevel) : depth
        const heading = level <= 6 ? '#'.repeat(level) + ' ' : '  '.repeat(level - 7) + '- '
        const title = attr(child, 'text') || attr(child, 'title')
        return [
          rawLevel === '0' && depth === 1 ? '' : heading + title,
          attr(child, '_note'),
          parseItems(child, depth + 1),
        ]
          .filter(Boolean)
          .join('\n\n')
      })
      .join('\n\n')
  }
  return parseItems(tag(root, 'body'), 1)
}
export async function importLocal(path: string, ext: string) {
  const value = await invoke<string>('read_import', { path })
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  const text =
    ext === 'docx'
      ? word(unpack(bytes))
      : ext === 'epub'
        ? epub(unpack(bytes))
        : ext === 'odt'
          ? odt(unpack(bytes))
          : ext === 'opml'
            ? outline(decode(bytes))
            : ext === 'csv' || ext === 'tsv'
              ? delimiter(decode(bytes), ext === 'csv' ? ',' : '\t')
              : fromHtml(decode(bytes), true)
  if (!text.trim()) throw Error('文档里没有可转换的正文。')
  if (text.includes('\0') || strToU8(text).length > limit) throw Error('导入正文过大或含二进制数据。')
  return text.replace(/\r\n?/g, '\n')
}
