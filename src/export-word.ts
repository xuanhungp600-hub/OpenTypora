import { codeStyle, noteId, quoteStyle, alertLabels } from './interchange'
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  CheckBox,
  Document,
  ExternalHyperlink,
  FootnoteReferenceRun,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type NumberingDefinition,
  type IParagraphOptions,
  type IRunPropertiesOptions,
  type ParagraphChild,
} from 'docx'

type Style = IRunPropertiesOptions
type Flow = Paragraph | Table
type Context = { indent?: number; quote?: string; list?: string }
const bodyFont = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei' }
const codeFont = { ascii: 'Consolas', hAnsi: 'Consolas', eastAsia: 'Microsoft YaHei' }
const levels = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]
const inlineStyles: Record<string, Style> = {
  STRONG: { bold: true },
  B: { bold: true },
  EM: { italics: true },
  I: { italics: true },
  DEL: { strike: true },
  S: { strike: true },
  U: { underline: {} },
  INS: { underline: {} },
  SUB: { subScript: true },
  SUP: { superScript: true },
  SMALL: { size: 18 },
  MARK: { shading: { fill: 'FFE8A4' } },
  CODE: { font: codeFont, size: 20, shading: { fill: 'F1F5F4' }, color: '126B5B' },
  KBD: { font: codeFont, size: 20, shading: { fill: 'F1F5F4' } },
  A: { color: '13685F', underline: {} },
}
const accent = '17665B'
const bodyColor = '222F30'
const rule = { style: BorderStyle.SINGLE, size: 5, color: 'D1DBD7' }
const pageWidth = 620

// DOCX consumers expect native image bytes, not an HTML fragment. Retain the
// original raster when Word supports it; rasterize SVG/WebP at print density.
function bytes(data: string) {
  return Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
}
function raster(image: HTMLImageElement, width: number, height: number, density: number) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(density, 4096 / Math.max(width, height))
  canvas.width = Math.max(1, Math.ceil(width * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建打印画布')
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return bytes(canvas.toDataURL('image/png'))
}
function imageRun(img: HTMLImageElement, maxWidth: number) {
  const src = img.src
  const native = /^data:image\/(png|jpe?g|gif|bmp);base64,/i.exec(src)
  const format = native?.[1].toLowerCase()
  const type = format === 'png' || format === 'gif' || format === 'bmp' ? format : native ? 'jpg' : 'png'
  const width = Math.max(1, img.width || img.naturalWidth)
  const height = Math.max(1, img.height || img.naturalHeight)
  const ratio = Math.min(1, maxWidth / width, 818 / height)
  const diagram = img.closest<HTMLElement>('figure.diagram')
  return new ImageRun({
    type,
    data: native ? bytes(src) : raster(img, width, height, 3),
    transformation: { width: Math.round(width * ratio), height: Math.round(height * ratio) },
    altText: diagram?.dataset.source
      ? { name: 'InkFoldDiagram:' + diagram.dataset.diagram, description: plain(diagram.dataset.source) }
      : { name: img.alt || '图片', description: img.alt },
  })
}

// Chromium can rasterize a data URI SVG containing a self-contained XHTML
// fragment. Embed all KaTeX fonts, and keep TeX in the image description.
async function formulaRun(node: HTMLElement, maxWidth: number) {
  const tex = node.dataset.tex || ''
  const math = node.querySelector<HTMLElement>('.katex')
  const svg = node.querySelector<HTMLImageElement>('img.ink-math-image')
  if (svg) {
    const width = svg.naturalWidth || svg.width,
      height = svg.naturalHeight || svg.height
    const scale = Math.min(1, maxWidth / width, 818 / height)
    return new ImageRun({
      type: 'png',
      data: raster(svg, width, height, 3),
      transformation: { width: Math.ceil(width * scale), height: Math.ceil(height * scale) },
      altText: {
        name: node.classList.contains('math-display') ? '独立公式' : '行内公式',
        description: plain(tex),
      },
    })
  }
  if (!math) return new TextRun(tex)
  try {
    const { embeddedMath } = await import('./export-fonts')
    const host = document.createElement('div')
    host.style.cssText =
      'display:inline-block;background:white;color:#202729;font:16px/1.2 serif;padding:4px;white-space:nowrap'
    const clone = math.cloneNode(true) as HTMLElement
    clone.querySelector('.katex-mathml')?.remove()
    // A detached KaTeX tag otherwise remains absolutely positioned and is
    // clipped when the Word bitmap is measured at its intrinsic width.
    for (const tag of clone.querySelectorAll<HTMLElement>(':scope > .katex-html > :is(.katex-tag,.tag)')) {
      tag.style.position = 'static'
      tag.style.marginLeft = '1.5em'
    }
    host.append(clone)
    node.append(host)
    const rect = host.getBoundingClientRect()
    host.remove()
    const width = Math.max(4, Math.ceil(rect.width))
    const height = Math.max(4, Math.ceil(rect.height))
    const style = document.createElement('style')
    style.textContent = embeddedMath
    host.prepend(style)
    const fragment = new XMLSerializer().serializeToString(host)
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '"><foreignObject width="100%" height="100%">' +
      fragment +
      '</foreignObject></svg>'
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    const scale = Math.min(0.94, maxWidth / width, 818 / height)
    return new ImageRun({
      type: 'png',
      data: raster(img, width, height, 3),
      transformation: { width: Math.ceil(width * scale), height: Math.ceil(height * scale) },
      altText: {
        name: node.classList.contains('math-display') ? '独立公式' : '行内公式',
        description: plain(tex),
      },
    })
  } catch {
    // Some WebViews disallow foreignObject rasterization. Preserve the
    // expression as readable TeX rather than dropping part of the document.
    return new TextRun({ text: tex, font: 'Cambria Math', italics: true })
  }
}

function headingStyle(size: number) {
  return {
    run: { font: bodyFont, size, bold: true, color: bodyColor },
    paragraph: { keepNext: true, spacing: { before: 300, after: 150 } },
  }
}
function plain(text: string) {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
}

export async function wordOutput(
  root: HTMLElement,
  title: string,
  meta: import('./publication').Publication = {},
): Promise<Uint8Array> {
  const codeStyles = new Map<string, string>()
  const numbering: NumberingDefinition[] = []
  const footnotes: Record<string, { children: Flow[] }> = {}
  const bodyStyles: Record<string, string> = { InkTOC: '目录条目', InkQuote: '引用' }
  for (const [type, label] of Object.entries(alertLabels)) bodyStyles['InkAlert' + type] = '提示框 · ' + label
  const bookmarks = new Map<string, string>()
  for (const element of root.querySelectorAll('[id]')) {
    if (!bookmarks.has(element.id)) bookmarks.set(element.id, 'sec' + bookmarks.size)
  }
  function anchor(element: Element, children: ParagraphChild[]): ParagraphChild[] {
    const id = bookmarks.get(element.id)
    return id ? [new Bookmark({ id, children })] : children
  }
  async function inline(nodes: Iterable<Node>, style: Style = {}, width = pageWidth, pre = false) {
    const result: ParagraphChild[] = []
    for (const n of nodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        const content = plain(n.textContent || '')
        const rows = (
          !pre && n.previousSibling?.nodeName === 'BR' ? content.replace(/^\n/, '') : content
        ).split('\n')
        rows.forEach((text, i) => {
          if (i) result.push(new TextRun(pre ? { break: 1 } : ' '))
          if (text) result.push(new TextRun({ ...style, text }))
        })
        continue
      }
      if (!(n instanceof HTMLElement)) continue
      if (n.matches('.footnote-backref')) continue
      if (n.matches('.footnote-ref')) {
        const id = noteId(n)
        if (id && root.querySelector('#fn' + id + '.footnote-item')) {
          result.push(new FootnoteReferenceRun(Number(id)))
          continue
        }
      }
      if (n.tagName === 'BR') {
        result.push(new TextRun({ break: 1 }))
        continue
      }
      if (n instanceof HTMLImageElement) {
        try {
          result.push(imageRun(n, width))
        } catch {
          result.push(new TextRun('〔图片 · ' + n.alt + '〕'))
        }
        continue
      }
      if (n instanceof HTMLInputElement) {
        result.push(new CheckBox({ checked: n.checked }))
        continue
      }
      if (n.classList.contains('math')) {
        const link = n.dataset.equationLink && bookmarks.get('ink-eq-' + n.dataset.equationLink)
        const body = [await formulaRun(n, width)]
        if (link) result.push(new InternalHyperlink({ anchor: link, children: body }))
        else result.push(...anchor(n, body))
        continue
      }
      const format: Style = pre ? style : { ...style, ...inlineStyles[n.tagName] }
      const colored =
        pre && n.className.startsWith('hljs-') ? { ...format, color: codeColor(n.className) } : format
      let runs = await inline(n.childNodes, colored, width, pre)
      if (n instanceof HTMLAnchorElement) {
        const href = n.getAttribute('href') || ''
        let target = href.slice(1)
        try {
          target = decodeURIComponent(target)
        } catch {
          /* leave literal anchor */
        }
        const local = href.startsWith('#') && bookmarks.get(target)
        if (local) runs = [new InternalHyperlink({ anchor: local, children: runs })]
        else if (/^(https?:\/\/|mailto:)/i.test(href))
          runs = [new ExternalHyperlink({ link: href, children: runs })]
      }
      result.push(...anchor(n, runs))
      if (n.matches('.alert-title')) result.push(new TextRun('  '))
    }
    return result
  }

  async function table(node: HTMLTableElement) {
    const rows: TableRow[] = []
    for (const row of node.rows) {
      const cells: TableCell[] = []
      for (const cell of row.cells) {
        const header = cell.tagName === 'TH'
        const align = cell.style.textAlign
        const children = await inline(
          cell.childNodes,
          { bold: header, size: 20 },
          Math.max(40, pageWidth / row.cells.length - 16),
        )
        cells.push(
          new TableCell({
            shading: { fill: header ? 'E9F1ED' : row.rowIndex % 2 ? 'FFFFFF' : 'F7F9F8' },
            children: [
              new Paragraph({
                children,
                spacing: { before: 40, after: 40 },
                alignment:
                  align === 'right'
                    ? AlignmentType.RIGHT
                    : align === 'center'
                      ? AlignmentType.CENTER
                      : AlignmentType.LEFT,
              }),
            ],
          }),
        )
      }
      rows.push(new TableRow({ children: cells, tableHeader: row.parentElement?.tagName === 'THEAD' }))
    }
    return new Table({
      rows,
      width: { size: 100, type: WidthType.PERCENTAGE },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      borders: {
        top: rule,
        bottom: rule,
        left: rule,
        right: rule,
        insideHorizontal: rule,
        insideVertical: rule,
      },
    })
  }

  async function blocks(parent: HTMLElement, ctx: Context = {}): Promise<Flow[]> {
    const content: Flow[] = []
    let buffer: Node[] = []
    const indent = ctx.indent || 0
    const width = Math.max(64, pageWidth - indent / 15)
    const add = (children: ParagraphChild[], style: IParagraphOptions = {}) => {
      const first = !content.length
      content.push(
        new Paragraph({
          ...(ctx.quote
            ? { border: { left: { style: BorderStyle.SINGLE, size: 18, color: accent, space: 8 } } }
            : {}),
          ...(ctx.quote ? { style: first ? ctx.quote : 'InkQuote' } : {}),
          ...(first && ctx.list
            ? { numbering: { reference: ctx.list, level: 0 } }
            : { indent: { left: indent } }),
          ...style,
          children: first && parent.tagName === 'LI' ? anchor(parent, children) : children,
        }),
      )
    }
    const flush = async () => {
      while (buffer.length && buffer[0].nodeType === 3 && !buffer[0].textContent?.trim()) buffer.shift()
      while (buffer.length && buffer.at(-1)!.nodeType === 3 && !buffer.at(-1)!.textContent?.trim())
        buffer.pop()
      if (buffer.length) add(await inline(buffer, {}, width))
      buffer = []
    }
    for (const node of parent.childNodes) {
      if (
        !(node instanceof HTMLElement) ||
        !/^(?:H[1-6]|P|NAV|UL|OL|BLOCKQUOTE|TABLE|FIGURE|PRE|SECTION|DL|DT|DD|HR|DIV)$/.test(node.tagName)
      ) {
        buffer.push(node)
        continue
      }
      await flush()
      if (node.matches('section.footnotes,.footnotes-sep')) continue
      const tag = node.tagName
      if (/^H[1-6]$/.test(tag)) {
        add(anchor(node, await inline(node.childNodes, {}, width)), {
          heading: levels[Number(tag[1]) - 1],
          keepNext: true,
        })
      } else if (tag === 'P' || tag === 'DT' || tag === 'DD') {
        add(
          await inline(node.childNodes, tag === 'DT' ? { bold: true } : {}, width),
          tag === 'DD' ? { indent: { left: indent + 380 } } : {},
        )
      } else if (tag === 'HR') {
        add([], { thematicBreak: true, keepNext: true })
      } else if (node.classList.contains('page-break')) {
        add([new PageBreak()])
      } else if (node instanceof HTMLTableElement) {
        content.push(await table(node))
      } else if (tag === 'UL' || tag === 'OL') {
        const reference = 'list' + numbering.length
        const ordered = node instanceof HTMLOListElement
        numbering.push({
          reference,
          levels: [
            {
              level: 0,
              start: ordered ? node.start : 1,
              text: ordered ? '%1.' : '•',
              format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
              style: { paragraph: { indent: { left: indent + 420, hanging: 340 } } },
            },
          ],
        })
        for (const li of node.children) {
          if (li instanceof HTMLLIElement)
            content.push(
              ...(await blocks(li, {
                ...ctx,
                indent: indent + 420,
                list: li.classList.contains('task-list-item') ? undefined : reference,
              })),
            )
        }
      } else if (tag === 'PRE') {
        const runs = await inline(node.childNodes, { font: codeFont, size: 19, noProof: true }, width, true)
        const language = node.dataset.lang || ''
        const style = node.classList.contains('frontmatter') ? 'InkFrontMatter' : codeStyle(language)
        codeStyles.set(
          style,
          style === 'InkFrontMatter' ? 'YAML 文档信息' : '代码块' + (language ? ' · ' + language : ''),
        )
        add(runs, { style, shading: { fill: 'F2F5F4' }, spacing: { line: 270, before: 120, after: 160 } })
      } else if (tag === 'BLOCKQUOTE') {
        content.push(...(await blocks(node, { quote: quoteStyle(node), indent: indent + 340 })))
      } else if (tag === 'NAV') {
        for (const link of node.querySelectorAll('a')) {
          add(await inline([link]), {
            style: 'InkTOC',
            indent: { left: Math.round(parseFloat(link.style.paddingLeft) * 230) || 0 },
            spacing: { after: 65 },
          })
        }
      } else if (node.classList.contains('math-display') || node.querySelector(':scope > img')) {
        add(await inline([node], {}, width), { alignment: AlignmentType.CENTER })
      } else {
        content.push(...(await blocks(node, { indent, quote: ctx.quote })))
      }
    }
    await flush()
    return content
  }

  for (const entry of root.querySelectorAll<HTMLElement>('li.footnote-item')) {
    const id = entry.id.match(/^fn(\d+)$/)?.[1]
    if (id) footnotes[id] = { children: await blocks(entry) }
  }
  const children = await blocks(root)
  const file = new Document({
    creator: plain(meta.author || 'InkFold'),
    description: plain(meta.description || meta.subject || ''),
    keywords: plain(meta.keywords || ''),
    title: plain(title),
    numbering: { config: numbering },
    footnotes,
    styles: {
      paragraphStyles: [
        ...Object.entries(bodyStyles).map(([id, name]) => ({ id, name, basedOn: 'Normal', next: 'Normal' })),
        ...Array.from(codeStyles, ([id, name]) => ({
          id,
          name,
          basedOn: 'Normal',
          next: 'Normal',
          run: { font: codeFont, size: 19 },
        })),
      ],
      default: {
        document: {
          run: { font: bodyFont, size: 22, color: bodyColor },
          paragraph: { spacing: { line: 350, after: 155 }, widowControl: true },
        },
        heading1: headingStyle(40),
        heading2: headingStyle(32),
        heading3: headingStyle(28),
        heading4: headingStyle(25),
        heading5: headingStyle(23),
        heading6: headingStyle(22),
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1200, bottom: 1200, left: 1200, right: 1200 },
          },
        },
        children: children.length ? children : [new Paragraph('')],
      },
    ],
  })
  return new Uint8Array(await Packer.toArrayBuffer(file))
}

function codeColor(className: string) {
  if (/comment|quote/.test(className)) return '63716B'
  if (/keyword|literal|built_in|tag/.test(className)) return '913463'
  if (/title|type|name/.test(className)) return '235E9E'
  if (/number|variable|symbol|attr/.test(className)) return '984B15'
  return accent
}
