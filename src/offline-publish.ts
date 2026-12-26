// The self-contained exporters use the same local, sanitized article as HTML.
// ODF and EPUB store the uncompressed media type as their very first ZIP entry.
import { zipSync, strToU8, type Zippable } from 'fflate'
import { esc } from './ui'
import { codeStyle, noteId, quoteStyle, alertLabels } from './interchange'
import { fromHtml } from './clipboard'
import { prefs } from './config'

const xml = '<?xml version="1.0" encoding="UTF-8"?>'
const str = (node: Node) => node.textContent || ''
const safe = (s: string) => esc(s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''))
const heading = (el: Element) => (/^H[1-6]$/.test(el.tagName) ? Number(el.tagName.slice(1)) : 0)
const zip = (files: Zippable) => zipSync(files, { level: 5 })
const pkg = (type: string): Zippable => ({ mimetype: [strToU8(type), { level: 0 }] })
const selector = 'h1,h2,h3,h4,h5,h6'
const preText = (el: Element) => str(el).replace(/\n$/, '')
function plainArticle(root: HTMLElement) {
  const copy = root.cloneNode(true) as HTMLElement
  for (const box of copy.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
    box.replaceWith(box.checked ? '☑ ' : '☐ ')
  for (const formula of copy.querySelectorAll<HTMLElement>('.math')) {
    const block = formula.classList.contains('math-display')
    const tag = block ? '$$' : '$'
    formula.replaceChildren(tag + (formula.dataset.tex || '') + tag)
  }
  for (const br of copy.querySelectorAll('br')) {
    const next = br.nextSibling
    if (next?.nodeType === Node.TEXT_NODE) next.textContent = (next.textContent || '').replace(/^\n/, '')
    br.replaceWith('\n')
  }
  return copy
}
function imageData(uri: string) {
  const match = /^data:image\/(png|jpe?g|bmp|gif|webp|avif|svg\+xml)(;[^,]*)?,(.*)$/is.exec(uri)
  if (!match) return
  const [, type, encoding, raw] = match
  const data = encoding?.includes(';base64')
    ? Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
    : strToU8(decodeURIComponent(raw))
  return { data, ext: type === 'svg+xml' ? 'svg' : type === 'jpeg' ? 'jpg' : type, mime: 'image/' + type }
}

function dc(meta: import('./publication').Publication) {
  return Object.entries({
    creator: meta.author,
    subject: meta.subject || meta.keywords,
    description: meta.description,
  })
    .filter(([, v]) => v)
    .map(([k, v]) => '<dc:' + k + '>' + safe(v!) + '</dc:' + k + '>')
    .join('')
}
function epub(root: HTMLElement, title: string, meta: import('./publication').Publication) {
  const book = pkg('application/epub+zip')
  const id = crypto.randomUUID()
  const body = root.cloneNode(true) as HTMLElement
  const manifest: string[] = []
  let media = 0
  for (const img of body.querySelectorAll<HTMLImageElement>('img:not(.ink-math-image)')) {
    const image = imageData(img.getAttribute('src') || '')
    if (!image) {
      img.replaceWith(img.alt)
      continue
    }
    const name = 'images/image' + ++media + '.' + image.ext
    book['EPUB/' + name] = image.data
    manifest.push('<item id="img' + media + '" href="' + name + '" media-type="' + image.mime + '"/>')
    img.setAttribute('src', name)
  }
  for (const box of body.querySelectorAll<HTMLInputElement>('input'))
    box.replaceWith(box.checked ? '☑ ' : '☐ ')
  for (const formula of body.querySelectorAll<HTMLElement>('.math')) {
    const math = formula.querySelector('math')
    if (math) formula.replaceChildren(math)
    else formula.replaceChildren(formula.dataset.tex || '')
  }
  for (const cell of body.querySelectorAll<HTMLElement>('th,td'))
    if (cell.style.textAlign) cell.setAttribute('data-align', cell.style.textAlign)
  for (const code of body.querySelectorAll('pre code')) code.textContent = str(code)
  for (const el of [body, ...body.querySelectorAll('*')]) {
    for (const attr of Array.from(el.attributes))
      if (
        (attr.name.startsWith('data-') &&
          !['data-diagram', 'data-source', 'data-lang', 'data-tex', 'data-align'].includes(attr.name)) ||
        attr.name === 'style'
      )
        el.removeAttribute(attr.name)
  }
  const links = Array.from(body.querySelectorAll(selector))
    .filter((h) => heading(h) <= prefs.epubDepth)
    .map((h) => '<li><a href="content.xhtml#' + safe(h.id) + '">' + safe(str(h)) + '</a></li>')
    .join('')
  const head =
    xml +
    '<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN"><head><title>' +
    safe(title) +
    '</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>'
  book['META-INF/container.xml'] = strToU8(
    xml +
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  )
  book['EPUB/style.css'] = strToU8(
    'body{line-height:1.65;margin:4%}img,svg{max-width:100%;height:auto}pre,code{font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere}pre,blockquote{padding:.8em;background:#eff4f1;color:#253932}table{border-collapse:collapse}th,td{border:1px solid #888;padding:.3em}.page-break{break-after:page}.toc a{display:block}[data-align=right]{text-align:right}[data-align=left]{text-align:left}[data-align=center]{text-align:center}.math-display{text-align:center}h1,h2,h3{break-after:avoid}',
  )
  book['EPUB/content.xhtml'] = strToU8(head + new XMLSerializer().serializeToString(body) + '</body></html>')
  book['EPUB/nav.xhtml'] = strToU8(
    head +
      '<nav epub:type="toc"><h1>' +
      safe(title) +
      '</h1><ol>' +
      (links || '<li><a href="content.xhtml">' + safe(title) + '</a></li>') +
      '</ol></nav></body></html>',
  )
  book['EPUB/content.opf'] = strToU8(
    xml +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="zh-CN"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:' +
      id +
      '</dc:identifier><dc:title>' +
      safe(title) +
      '</dc:title>' +
      dc(meta) +
      '<dc:language>zh-CN</dc:language><meta property="dcterms:modified">' +
      new Date().toISOString().replace(/\.\d+Z$/, 'Z') +
      '</meta></metadata><manifest><item id="content" href="content.xhtml" media-type="application/xhtml+xml"' +
      (body.querySelector('math') ? ' properties="mathml"' : '') +
      '/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="style.css" media-type="text/css"/>' +
      manifest.join('') +
      '</manifest><spine><itemref idref="content"/></spine></package>',
  )
  return zip(book)
}

function odt(input: HTMLElement, title: string, meta: import('./publication').Publication) {
  const root = plainArticle(input),
    mime = 'application/vnd.oasis.opendocument.text'
  const files = pkg(mime)
  const ns =
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.3"'
  const listing = (path: string, mime: string) =>
    '<manifest:file-entry manifest:full-path="' + path + '" manifest:media-type="' + mime + '"/>'
  const manifest = [
    listing('/', mime),
    listing('content.xml', 'text/xml'),
    listing('styles.xml', 'text/xml'),
    listing('meta.xml', 'text/xml'),
  ]
  const includedNotes = new Set<string>()
  // Footnotes are serialized at their first reference, so image order may
  // differ from the article. Keep intrinsic sizes attached to each copy.
  const originals = input.querySelectorAll<HTMLImageElement>('img:not(.ink-math-image)')
  const imageSizes = new Map(Array.from(root.querySelectorAll('img'), (el, i) => [el, originals[i]] as const))
  let number = 0,
    tableNumber = 0
  function inline(n: Node): string {
    if (n.nodeType === Node.TEXT_NODE)
      return safe(str(n))
        .replace(/\n/g, '<text:line-break/>')
        .replace(/\t/g, '<text:tab/>')
        .replace(/ {2,}/g, (s) => '<text:s text:c="' + s.length + '"/>')
    if (!(n instanceof HTMLElement)) return ''
    if (n.matches('.footnote-backref')) return ''
    if (n.matches('.footnote-ref') && !n.closest('.footnotes')) {
      const id = noteId(n)
      const item = id && root.querySelector('#fn' + id + '.footnote-item')
      if (item) {
        if (includedNotes.has(id))
          return (
            '<text:note-ref text:ref-name="fn' +
            id +
            '" text:reference-format="text">' +
            id +
            '</text:note-ref>'
          )
        includedNotes.add(id)
        return (
          '<text:note text:id="fn' +
          id +
          '" text:note-class="footnote"><text:note-citation>' +
          id +
          '</text:note-citation><text:note-body><text:p>' +
          inline(item) +
          '</text:p></text:note-body></text:note>'
        )
      }
    }
    if (n instanceof HTMLImageElement) {
      const image = imageData(n.src)
      if (!image) return safe(n.alt)
      const name = 'Pictures/figure' + ++number + '.' + image.ext
      files[name] = image.data
      manifest.push(listing(name, image.mime))
      const actual = imageSizes.get(n)
      const figure = n.closest<HTMLElement>('figure.diagram')
      const description = figure?.dataset.source
        ? '<svg:title>InkFoldDiagram:' +
          safe(figure.dataset.diagram || '') +
          '</svg:title><svg:desc>' +
          safe(figure.dataset.source) +
          '</svg:desc>'
        : ''
      const ratio = (actual?.naturalHeight || 180) / (actual?.naturalWidth || 320)
      const w = Math.max(
        0.01,
        Math.min(15.5, 22 / ratio, ((actual?.width || actual?.naturalWidth || 320) * 2.54) / 96),
      )
      const h = Math.max(0.01, w * ratio)
      return (
        '<draw:frame draw:name="Picture' +
        number +
        '" text:anchor-type="as-char" svg:width="' +
        w.toFixed(2) +
        'cm" svg:height="' +
        h.toFixed(2) +
        'cm"><draw:image xlink:href="' +
        name +
        '" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>' +
        description +
        '</draw:frame>'
      )
    }
    const inner = Array.from(n.childNodes, inline).join('')
    if (n.tagName === 'A')
      return (
        '<text:a xlink:type="simple" xlink:href="' +
        safe(n.getAttribute('href') || '') +
        '">' +
        inner +
        '</text:a>'
      )
    const style: Record<string, string> = {
      STRONG: 'Bold',
      B: 'Bold',
      I: 'Italic',
      EM: 'Italic',
      U: 'Underline',
      CODE: 'Mono',
      S: 'Strike',
      DEL: 'Strike',
    }
    return style[n.tagName]
      ? '<text:span text:style-name="' + style[n.tagName] + '">' + inner + '</text:span>'
      : inner
  }
  function blocks(node: Element, items: ArrayLike<Element> = node.children): string {
    return Array.from(items, (n) => {
      const level = heading(n)
      if (level)
        return (
          '<text:h text:outline-level="' +
          level +
          '" text:style-name="H' +
          level +
          '">' +
          inline(n) +
          '</text:h>'
        )
      if (n instanceof HTMLTableElement) {
        return (
          '<table:table table:name="Table' +
          ++tableNumber +
          '"><table:table-column table:number-columns-repeated="' +
          (n.rows[0]?.cells.length || 1) +
          '"/>' +
          Array.from(
            n.rows,
            (row) =>
              '<table:table-row>' +
              Array.from(
                row.cells,
                (c) =>
                  '<table:table-cell office:value-type="string" table:style-name="Cell"><text:p' +
                  (['left', 'center', 'right'].includes(c.style.textAlign)
                    ? ' text:style-name="InkCell_' + c.style.textAlign + '"'
                    : '') +
                  '>' +
                  inline(c) +
                  '</text:p></table:table-cell>',
              ).join('') +
              '</table:table-row>',
          ).join('') +
          '</table:table>'
        )
      }
      if (n.matches('ul,ol'))
        return Array.from(
          n.children,
          (li, i) =>
            '<text:p>' +
            (n.tagName === 'OL' ? i + Number(n.getAttribute('start') || 1) + '. ' : '• ') +
            inline(li) +
            '</text:p>',
        ).join('')
      if (n.matches('section.footnotes,.footnotes-sep')) return ''
      if (n.matches('blockquote')) {
        return Array.from(n.children, (p, i) =>
          p.tagName === 'P'
            ? '<text:p text:style-name="' +
              (i === 0 ? quoteStyle(n) : 'InkQuote') +
              '">' +
              inline(p) +
              '</text:p>'
            : blocks(n, [p]),
        ).join('')
      }
      if (n.matches('nav'))
        return Array.from(
          n.children,
          (l) => '<text:p text:style-name="InkTOC">' + inline(l) + '</text:p>',
        ).join('')
      if (n.matches('section,dl')) return blocks(n)
      if (n.classList.contains('page-break')) return '<text:p text:style-name="Break"/>'
      if (n.tagName === 'PRE') {
        const label = n.classList.contains('frontmatter')
          ? 'InkFrontMatter'
          : codeStyle(n.getAttribute('data-lang') || '')
        return (
          '<text:p text:style-name="' + label + '">' + inline(document.createTextNode(str(n))) + '</text:p>'
        )
      }
      return '<text:p>' + inline(n) + '</text:p>'
    }).join('')
  }
  const styles = [
    ...['left', 'center', 'right'].map(
      (name) =>
        '<style:style style:name="InkCell_' +
        name +
        '" style:family="paragraph"><style:paragraph-properties fo:text-align="' +
        (name === 'left' ? 'start' : name === 'right' ? 'end' : 'center') +
        '"/></style:style>',
    ),
    '<style:style style:name="InkTOC" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.12cm"/></style:style>',
    ...['InkQuote', ...Object.keys(alertLabels).map((k) => 'InkAlert' + k)].map(
      (label) =>
        '<style:style style:name="' +
        label +
        '" style:family="paragraph"><style:paragraph-properties fo:margin-left="0.5cm" fo:padding-left="0.2cm" fo:border-left="2pt solid #427e70"/></style:style>',
    ),
    ...[1, 2, 3, 4, 5, 6].map(
      (i) =>
        '<style:style style:name="H' +
        i +
        '" style:family="paragraph"><style:paragraph-properties fo:margin-top="0.4cm" fo:margin-bottom="0.2cm"/><style:text-properties fo:font-weight="bold" style:font-weight-asian="bold" fo:font-size="' +
        (24 - i * 2) +
        'pt" style:font-size-asian="' +
        (24 - i * 2) +
        'pt"/></style:style>',
    ),
    ...Object.entries({
      Bold: 'fo:font-weight="bold" style:font-weight-asian="bold"',
      Italic: 'fo:font-style="italic"',
      Underline: 'style:text-underline-style="solid" style:text-underline-width="auto"',
      Strike: 'style:text-line-through-style="solid"',
      Mono: 'fo:font-family="Consolas"',
    }).map(
      ([name, props]) =>
        '<style:style style:name="' +
        name +
        '" style:family="text"><style:text-properties ' +
        props +
        '/></style:style>',
    ),
    '<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #a2b5ad" fo:padding="0.1cm"/></style:style>',
    '<style:style style:name="Break" style:family="paragraph"><style:paragraph-properties fo:break-before="page"/></style:style>',
    ...Array.from(
      new Set(
        Array.from(root.querySelectorAll('pre'), (pre) =>
          pre.classList.contains('frontmatter') ? 'InkFrontMatter' : codeStyle(pre.dataset.lang),
        ),
      ),
    ).map(
      (label) =>
        '<style:style style:name="' +
        label +
        '" style:family="paragraph"><style:paragraph-properties fo:background-color="#f1f5f4"/><style:text-properties fo:font-family="Consolas"/></style:style>',
    ),
  ].join('')
  files['content.xml'] = strToU8(
    xml +
      '<office:document-content ' +
      ns +
      '><office:automatic-styles>' +
      styles +
      '</office:automatic-styles><office:body><office:text>' +
      blocks(root) +
      '</office:text></office:body></office:document-content>',
  )
  files['styles.xml'] = strToU8(
    xml +
      '<office:document-styles ' +
      ns +
      '><office:styles><style:default-style style:family="paragraph"><style:paragraph-properties fo:line-height="145%" fo:margin-bottom="0.2cm"/></style:default-style></office:styles></office:document-styles>',
  )
  files['meta.xml'] = strToU8(
    xml +
      '<office:document-meta ' +
      ns +
      ' xmlns:dc="http://purl.org/dc/elements/1.1/"><office:meta><dc:title>' +
      safe(title) +
      '</dc:title>' +
      dc(meta) +
      '</office:meta></office:document-meta>',
  )
  files['META-INF/manifest.xml'] = strToU8(
    xml +
      '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">' +
      manifest.join('') +
      '</manifest:manifest>',
  )
  return zip(files)
}

function outlines(root: HTMLElement, title: string) {
  type Item = { level: number; text: string; notes: string[]; children: Item[] }
  const base: Item = { level: 0, text: title, notes: [], children: [] },
    stack = [base]
  for (const el of root.children) {
    const level = heading(el)
    if (level) {
      while (stack.length > 1 && stack.at(-1)!.level >= level) stack.pop()
      const row = { level, text: str(el), notes: [], children: [] }
      stack.at(-1)!.children.push(row)
      stack.push(row)
    } else if (!el.matches('.footnotes-sep')) {
      const copy = el.cloneNode(true) as Element
      for (const img of copy.querySelectorAll('img'))
        if (!img.closest('.math,figure.diagram')) img.replaceWith('〔图片 · ' + img.alt + '〕')
      const note = fromHtml(copy.outerHTML, true).trim()
      if (note) stack.at(-1)!.notes.push(note)
    }
  }
  function print(item: Item): string {
    return (
      '<outline text="' +
      safe(item.text) +
      '" _inkfoldLevel="' +
      item.level +
      '"' +
      (item.notes.length
        ? ' _note="' + safe(item.notes.join('\n\n')).replaceAll('\n', '&#10;').replaceAll('\t', '&#9;') + '"'
        : '') +
      '>' +
      item.children.map(print).join('') +
      '</outline>'
    )
  }
  const body = base.notes.length || !base.children.length ? print(base) : base.children.map(print).join('')
  return (
    xml +
    '<opml version="2.0"><head><title>' +
    safe(title) +
    '</title></head><body>' +
    body +
    '</body></opml>'
  )
}
function richText(root: HTMLElement) {
  const escapes = (s: string) =>
    s
      .replace(/[\\{}]/g, (c) => '\\' + c)
      .replace(/\t/g, '\\tab ')
      .replace(/\n/g, '\\line ')
      .replace(/[^\x20-\x7e]/g, (c) => {
        const unit = c.charCodeAt(0)
        return '\\u' + (unit > 32767 ? unit - 65536 : unit) + '?'
      })
  function node(n: Node): string {
    if (n.nodeType === Node.TEXT_NODE) return escapes(str(n))
    if (!(n instanceof HTMLElement)) return ''
    if (n instanceof HTMLImageElement) {
      const img = imageData(n.src)
      if (!img || !['png', 'jpg'].includes(img.ext)) return escapes('[' + n.alt + ']')
      let hex = ''
      for (const b of img.data) hex += b.toString(16).padStart(2, '0')
      return (
        '{\\pict\\' +
        (img.ext === 'png' ? 'pngblip' : 'jpegblip') +
        '\\picwgoal' +
        Math.min(8500, 15 * (n.width || 360)) +
        ' ' +
        hex +
        '}'
      )
    }
    if (n.classList.contains('page-break')) return '\\page\n'
    const body = Array.from(n.childNodes, node).join('')
    const h = heading(n)
    if (h) return '{\\pard\\sb240\\sa150\\b\\fs' + (42 - h * 3) + ' ' + body + '\\par}\n'
    const inline: Record<string, string> = {
      STRONG: 'b',
      B: 'b',
      I: 'i',
      EM: 'i',
      CODE: 'f1',
      S: 'strike',
      DEL: 'strike',
      U: 'ul',
      SUP: 'super',
      SUB: 'sub',
      MARK: 'highlight1',
    }
    if (inline[n.tagName]) return '{\\' + inline[n.tagName] + ' ' + body + '}'
    if (n.tagName === 'A') {
      const url = n.getAttribute('href') || ''
      return (
        '{\\ul ' + body + '}' + (/^https?:/i.test(url) && str(n) !== url ? ' (' + escapes(url) + ')' : '')
      )
    }
    if (n.tagName === 'LI')
      return (
        '{\\pard\\li360 ' +
        escapes(
          n.parentElement?.tagName === 'OL'
            ? Array.from(n.parentElement.children).indexOf(n) + 1 + '. '
            : '• ',
        ) +
        body +
        '\\par}\n'
      )
    if (n.matches('th,td')) return body + (n.nextElementSibling ? '\\tab ' : '')
    if (n.tagName === 'PRE') return '{\\pard\\f1\\fs20 ' + body + '\\par}\n'
    if (n.matches('tr,p,figure,dt,dd,.math-display')) return '{\\pard\\sa120 ' + body + '\\par}\n'
    if (n.tagName === 'BLOCKQUOTE') return '{\\li360\\i ' + body + '}\n'
    if (n.tagName === 'HR') return '\\par\\brdrb\\brdrs\\brdrw10\\par\n'
    return body
  }
  return (
    '{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0 Microsoft YaHei;}{\\f1 Consolas;}}{\\colortbl;\\red255\\green245\\blue178;}\\fs22 ' +
    Array.from(root.children, node).join('') +
    '}'
  )
}
function markup(root: HTMLElement, kind: string) {
  const tex = kind === 'tex',
    rst = kind === 'rst',
    wiki = kind === 'wiki'
  const texEsc = (s: string) =>
    s.replace(/[\\{}%$#&_~^]/g, (c) =>
      c === '\\'
        ? '\\textbackslash{}'
        : c === '~'
          ? '\\textasciitilde{}'
          : c === '^'
            ? '\\textasciicircum{}'
            : '\\' + c,
    )
  const text = (s: string) => (tex ? texEsc(s) : s)
  function inline(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return text(str(node))
    if (!(node instanceof HTMLElement)) return ''
    if (node instanceof HTMLImageElement) return text('[' + (node.alt || '图片') + ']')
    if (node.classList.contains('math')) {
      const src = node.dataset.tex || str(node)
      return wiki
        ? '<math>' + src + '</math>'
        : rst
          ? ':math:`' + src + '`'
          : tex
            ? node.classList.contains('math-display')
              ? '\\[' + src + '\\]'
              : '$' + src + '$'
            : str(node)
    }
    const body = Array.from(node.childNodes, inline).join('')
    if (node.matches('strong,b'))
      return tex
        ? '\\textbf{' + body + '}'
        : wiki
          ? "'''" + body + "'''"
          : rst
            ? '**' + body + '**'
            : '*' + body + '*'
    if (node.matches('em,i'))
      return tex
        ? '\\emph{' + body + '}'
        : wiki
          ? "''" + body + "''"
          : rst
            ? '*' + body + '*'
            : '_' + body + '_'
    if (node.matches('code'))
      return tex
        ? '\\texttt{' + body + '}'
        : wiki
          ? '<code>' + body + '</code>'
          : rst
            ? '``' + body + '``'
            : '@' + body + '@'
    if (node.matches('a')) {
      const url = node.getAttribute('href') || ''
      if (!/^(https?:|mailto:)/i.test(url)) return body
      return tex
        ? '\\href{' + texEsc(url) + '}{' + body + '}'
        : wiki
          ? '[' + url + ' ' + body + ']'
          : rst
            ? '`' + body + ' <' + url + '>`_'
            : '"' + body + '":' + url
    }
    return body
  }
  function block(el: Element): string {
    const level = heading(el),
      body = inline(el)
    if (level) {
      if (tex)
        return (
          '\\' +
          ['', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'subparagraph'][level] +
          '{' +
          body +
          '}'
        )
      if (wiki) {
        const prefix = '='.repeat(level)
        return prefix + ' ' + body + ' ' + prefix
      }
      if (rst)
        return (
          body +
          '\n' +
          '=-~^"+'[level - 1].repeat(
            Math.max(
              3,
              Array.from(body).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0),
            ),
          )
        )
      return 'h' + level + '. ' + body
    }
    if (el.matches('pre')) {
      const source = preText(el)
      const lang = (el.getAttribute('data-lang') || '').replace(/[^a-z\d.+#_-]/gi, '')
      if (tex)
        return (
          '\\begin{verbatim}\n' +
          source.replaceAll('\\end{verbatim}', '\\end {verbatim}') +
          '\n\\end{verbatim}'
        )
      if (rst) return (lang ? '.. code-block:: ' + lang : '::') + '\n\n' + source.replace(/^/gm, '    ')
      if (wiki)
        return (
          '<syntaxhighlight lang="' +
          (lang || 'text') +
          '">\n' +
          source.replace(/<\/syntaxhighlight>/gi, '&lt;/syntaxhighlight&gt;') +
          '\n</syntaxhighlight>'
        )
      return 'bc. ' + source
    }
    if (el.matches('blockquote')) {
      const inside = Array.from(el.children, block).join('\n\n')
      return tex
        ? '\\begin{quote}\n' + inside + '\n\\end{quote}'
        : wiki
          ? inside.replace(/^/gm, ': ')
          : rst
            ? inside.replace(/^/gm, '    ')
            : 'bq. ' + inside
    }
    if (el.matches('ul,ol')) {
      const ordered = el.tagName === 'OL',
        tag = ordered ? 'enumerate' : 'itemize'
      const content = Array.from(el.children, (li, i) => {
        const children = Array.from(li.childNodes, (n) =>
          n instanceof HTMLElement && n.matches('ul,ol') ? '\n' + block(n) : inline(n),
        ).join('')
        const mark = tex ? '\\item ' : ordered ? (rst ? i + 1 + '. ' : '# ') : '* '
        return mark + children.trim().replace(/\n/g, tex ? '\n' : rst ? '\n   ' : '\n' + mark.trim())
      }).join('\n')
      return tex ? '\\begin{' + tag + '}\n' + content + '\n\\end{' + tag + '}' : content
    }
    if (el instanceof HTMLTableElement) {
      const rows = Array.from(el.rows, (r) => Array.from(r.cells, inline))
      if (tex)
        return (
          '\\begin{tabular}{' +
          (Array.from(el.rows[0]?.cells || [], (c) =>
            c.style.textAlign === 'right' ? 'r' : c.style.textAlign === 'center' ? 'c' : 'l',
          ).join('') || 'l') +
          '}\n' +
          rows.map((r) => r.join(' & ') + ' \\\\').join('\n') +
          '\n\\end{tabular}'
        )
      if (wiki)
        return (
          '{| class="wikitable"\n' +
          rows.map((r, i) => (i ? '|-\n| ' + r.join(' || ') : '! ' + r.join(' !! '))).join('\n') +
          '\n|}'
        )
      if (rst)
        return (
          '.. list-table::\n   :header-rows: 1\n\n' +
          rows.map((r) => '   * - ' + r.join('\n     - ')).join('\n')
        )
      return rows.map((r, i) => '|' + r.map((c) => (i ? '' : '_. ') + c).join('|') + '|').join('\n')
    }
    if (el.matches('nav')) return tex ? '\\tableofcontents' : wiki ? '__TOC__' : rst ? '.. contents::' : ''
    if (el.matches('hr')) return tex ? '\\hrulefill' : '----'
    if (el.classList.contains('page-break')) return tex ? '\\newpage' : ''
    if (el.matches('section,dl')) return Array.from(el.children, block).join('\n\n')
    return body
  }
  const out = Array.from(root.children, block).filter(Boolean).join('\n\n')
  return tex
    ? '\\documentclass[UTF8]{ctexart}\n\\usepackage{amsmath,amssymb}\n' +
        (/\\(?:dv|pdv|dd|qty|abs|norm|bra|ket|braket|comm|eval|vb|grad|curl|divergence)\b/.test(out)
          ? '\\usepackage{physics}\n'
          : '') +
        (/\\(?:ce|pu)\b/.test(out) ? '\\usepackage[version=4]{mhchem}\n' : '') +
        '\\usepackage{hyperref}\n\\begin{document}\n' +
        out +
        '\n\\end{document}\n'
    : out + '\n'
}
export function offlinePublish(
  node: HTMLElement,
  title: string,
  kind: string,
  meta: import('./publication').Publication = {},
): Uint8Array {
  if (kind === 'epub') return epub(node, title, meta)
  if (kind === 'odt') return odt(node, title, meta)
  if (kind === 'opml') return strToU8(outlines(node, title))
  const root = plainArticle(node)
  if (kind === 'rtf') return strToU8(richText(root))
  if (['tex', 'rst', 'wiki', 'textile'].includes(kind)) return strToU8(markup(root, kind))
  throw Error('不支持该输出格式')
}
