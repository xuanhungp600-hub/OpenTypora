import { prefs, effectiveTheme } from './config'
import { render, enhance } from './render'
import stylesheet from './render.css?raw'
import { publication, variables, type Publication } from './publication'

async function article(markdown: string, path: string | null, media = false) {
  const node = document.createElement('article')
  node.className = 'prose ink-output ink-exporting'
  node.innerHTML = render(markdown)
  if (!prefs.exportFront) node.querySelector('.frontmatter')?.remove()
  await enhance(node, path, media ? 'embed' : 'label')
  for (const img of node.querySelectorAll('img')) {
    img.removeAttribute('data-image')
    if (!img.hasAttribute('src')) {
      const note = document.createElement('span')
      note.className = 'image-error'
      note.textContent = '〔图片未加载 · ' + (img.alt || '无标题') + '〕'
      img.replaceWith(note)
    }
  }
  return node
}

async function mount(node: HTMLElement) {
  document.body.append(node)
  try {
    // Force layout before waiting for the fonts used by the new article.
    node.getBoundingClientRect()
    await document.fonts.ready
  } catch (error) {
    node.remove()
    throw error
  }
}

export async function extendedExport(kind: string, markdown: string, path: string | null, title: string) {
  const node = await article(markdown, path)
  // Word processors and ebook readers have varying support for SVG,
  // especially SVG with CSS variables. Use an offline high-density bitmap.
  if (['odt', 'epub', 'rtf'].includes(kind)) {
    for (const img of node.querySelectorAll<HTMLImageElement>('img[src]:not(.ink-math-image)')) {
      if (/^data:image\/(?:png|jpeg);/i.test(img.src)) continue
      await img.decode()
      const w = Math.max(1, img.width || img.naturalWidth)
      // Detached SVGs with percentage dimensions get a default 300x150
      // viewport. Scale both axes from the decoded intrinsic aspect ratio.
      const bounds =
        img.closest('figure.diagram') && /^data:image\/svg\+xml;charset=utf-8,/i.test(img.src)
          ? decodeURIComponent(img.src.slice(img.src.indexOf(',') + 1, img.src.length))
              .match(/<svg\b[^>]*?\bviewBox=["']([^"']+)["']/i)?.[1]
              .trim()
              .split(/[\s,]+/)
              .map(Number)
          : null
      const ratio =
        bounds && bounds[2] > 0 && bounds[3] > 0
          ? bounds[3] / bounds[2]
          : img.naturalWidth
            ? img.naturalHeight / img.naturalWidth
            : img.height / w
      const h = Math.max(1, Math.round(w * ratio))
      const scale = Math.min(3, 4096 / Math.max(w, h), Math.sqrt(8_000_000 / (w * h)))
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(w * scale)
      canvas.height = Math.ceil(h * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('无法转换文档图片')
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      img.src = canvas.toDataURL('image/png')
      img.width = w
      img.height = h
      await img.decode()
    }
  }
  const { offlinePublish } = await import('./offline-publish')
  const meta = publication(markdown, prefs.readPublishing)
  return offlinePublish(node, meta.title || title, kind, meta)
}
function exportAppearance(node: HTMLElement) {
  const choice = prefs.exportStyle
  if (choice === 'paper') return
  const sample = document.createElement('span')
  if (choice !== 'current') sample.dataset.theme = choice
  document.body.append(sample)
  try {
    const computed = getComputedStyle(sample)
    for (const key of ['--ink', '--paper', '--line', '--soft', '--accent', '--muted', '--font', '--mono']) {
      const v = computed.getPropertyValue(key).trim()
      if (v && !/[;{}<>]|url\s*\(/i.test(v)) node.style.setProperty(key, v)
    }
    node.style.colorScheme = (choice === 'current' ? effectiveTheme() : choice) === 'night' ? 'dark' : 'light'
  } finally {
    sample.remove()
  }
}
function pageCounter(value: string, title: string, meta: Publication) {
  return variables(value, title, meta)
    .split(/(\{(?:page|pages)\})/g)
    .map((piece) => {
      if (piece === '{page}' || piece === '{pages}') return 'counter(' + piece.slice(1, -1) + ')'
      return '"' + Array.from(piece, (c) => '\\' + c.codePointAt(0)!.toString(16) + ' ').join('') + '"'
    })
    .join(' ')
}

async function htmlOutput(node: HTMLElement, title: string, meta: Publication, unstyled = false) {
  node.className = 'prose ink-output ink-standalone'
  const page = document.implementation.createHTMLDocument(title)
  page.documentElement.lang =
    meta.lang && /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(meta.lang) ? meta.lang : 'zh-CN'
  for (const key of ['author', 'keywords', 'description', 'date', 'subject'] as const) {
    if (!meta[key]) continue
    const field = page.createElement('meta')
    field.name = key
    field.content = meta[key]!
    page.head.append(field)
  }
  page.head.insertAdjacentHTML(
    'afterbegin',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">",
  )
  if (prefs.exportOutline && node.querySelector('h1,h2,h3,h4,h5,h6')) {
    const outline = page.createElement('details')
    outline.className = 'ink-outline'
    const title = page.createElement('summary')
    title.textContent = '文档大纲'
    outline.append(title)
    for (const h of Array.from(node.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))) {
      const link = page.createElement('a')
      link.setAttribute('href', '#' + h.id)
      link.textContent = '　'.repeat(Number(h.tagName[1]) - 1) + (h.textContent || '无标题')
      outline.append(link, page.createElement('br'))
    }
    node.prepend(outline)
  }
  for (const [kind, body] of [
    ['header', prefs.htmlProlog],
    ['footer', prefs.htmlEpilog],
  ]) {
    if (!body) continue
    const section = page.createElement(kind)
    section.className = 'ink-publication'
    section.textContent = variables(body, title, meta)
    if (kind === 'header') node.prepend(section)
    else node.append(section)
  }
  if (unstyled) {
    for (const math of node.querySelectorAll('.math')) {
      const markup = math.querySelector('math')
      if (markup) {
        if (math.classList.contains('math-display')) markup.setAttribute('display', 'block')
        if (math.id) markup.id = math.id
        if (math.matches('a[href]')) math.replaceChildren(markup)
        else math.replaceWith(markup)
      }
    }
    for (const figure of node.querySelectorAll('figure.diagram')) {
      const image = figure.querySelector('img')
      const source = figure.getAttribute('data-source')
      if (image && source) image.alt = source
    }
    for (const code of node.querySelectorAll('pre code')) {
      code.textContent = code.textContent || ''
      const lang = code.parentElement?.dataset.lang
      if (lang) code.className = 'language-' + lang
    }
    for (const cell of node.querySelectorAll<HTMLElement>('th,td'))
      if (cell.style.textAlign) cell.setAttribute('align', cell.style.textAlign)
    for (const el of [node, ...node.querySelectorAll('*')]) {
      for (const attr of Array.from(el.attributes)) {
        if (
          attr.name === 'style' ||
          (attr.name.startsWith('data-') && attr.name !== 'data-diagram') ||
          (attr.name === 'class' &&
            !el.matches(
              'pre code,.toc,.footnote-ref,.footnote-backref,.footnotes,.footnote-item,.footnotes-sep,.frontmatter,.ink-alert,.alert-title,.page-break,.ink-outline,.ink-publication',
            ))
        )
          el.removeAttribute(attr.name)
      }
    }
  } else {
    exportAppearance(node)
    page.body.style.background = node.style.getPropertyValue('--paper') || '#fff'
    const style = page.createElement('style')
    const fontCss = node.querySelector('.math') ? (await import('./export-fonts')).embeddedMath : ''
    style.textContent = 'body{margin:0;background:#fff}' + fontCss + '\n' + stylesheet
    page.head.append(style)
  }
  page.body.append(node)
  return new TextEncoder().encode('<!doctype html>\n' + page.documentElement.outerHTML)
}

export async function makeExport(
  kind: 'html' | 'docx' | 'htmlPlain' | 'png' | 'jpg',
  markdown: string,
  path: string | null,
  title: string,
): Promise<Uint8Array> {
  const node = await article(markdown, path, prefs.exportMedia && (kind === 'html' || kind === 'htmlPlain'))
  const meta = publication(markdown, prefs.readPublishing)
  title = meta.title || title
  if (kind === 'html' || kind === 'htmlPlain') return htmlOutput(node, title, meta, kind === 'htmlPlain')
  if (kind === 'png' || kind === 'jpg') return imageOutput(node, kind)
  const { wordOutput } = await import('./export-word')
  await mount(node)
  try {
    return await wordOutput(node, title, meta)
  } finally {
    node.remove()
  }
}

let printing = false
export async function preparePrint(
  markdown: string,
  path: string | null,
  title: string,
): Promise<() => void> {
  if (printing) throw new Error('已有打印任务正在进行')
  printing = true
  try {
    const node = await article(markdown, path)
    const meta = publication(markdown, prefs.readPublishing)
    title = meta.title || title
    exportAppearance(node)
    node.classList.toggle('compact-print', prefs.compactPrint)
    for (const rule of node.querySelectorAll(':scope > hr:not(.page-break)')) {
      const after = rule.nextElementSibling
      if (!after?.matches('p,section.footnotes')) continue
      const unit = document.createElement('div')
      unit.className = 'print-group'
      rule.before(unit)
      unit.append(rule, after)
    }
    await mount(node)
    const rules = document.createElement('style')
    const paper = ['A4', 'A5', 'Letter', 'Legal'].includes(prefs.printPaper) ? prefs.printPaper : 'A4'
    const margin =
      prefs.printMargins === 'narrow' ? '10mm' : prefs.printMargins === 'wide' ? '27mm' : '20mm 20mm 22mm'
    const counter = (key: string, value: string) =>
      value
        ? '@' +
          key +
          '{content:' +
          pageCounter(value, title, meta) +
          ';font:9pt "Microsoft YaHei",sans-serif;color:#5f6968}'
        : ''
    rules.textContent =
      '@page{size:' +
      paper +
      (prefs.printLandscape ? ' landscape' : ' portrait') +
      ';margin:' +
      margin +
      ';' +
      counter('top-center', meta.header ?? prefs.printHeader) +
      counter('bottom-center', meta.footer ?? prefs.printFooter) +
      '}' +
      (prefs.startChapters ? '@media print{.ink-output>h1:not(:first-child){break-before:page}}' : '')
    document.head.append(rules)
    const oldTitle = document.title
    document.title = title
    let closed = false
    return () => {
      if (closed) return
      closed = true
      rules.remove()
      node.remove()
      if (document.title === title) document.title = oldTitle
      printing = false
    }
  } catch (error) {
    printing = false
    throw error
  }
}

export async function printPdf(markdown: string, path: string | null, title: string) {
  const release = await preparePrint(markdown, path, title)
  const done = () => {
    window.removeEventListener('afterprint', done)
    clearTimeout(timeout)
    release()
  }
  // WebView2 may return from print() before the user has closed its dialog.
  const timeout = window.setTimeout(done, 300000)
  window.addEventListener('afterprint', done)
  try {
    window.print()
  } catch (error) {
    done()
    throw error
  }
}

async function rasterize(node: HTMLElement, kind: 'png' | 'jpg', detail: boolean) {
  const { toCanvas } = await import('html-to-image')
  const math = node.querySelector('.katex') ? (await import('./export-fonts')).embeddedMath : ''
  for (const hidden of node.querySelectorAll('.katex-mathml,.ink-mathml')) hidden.remove()
  await document.fonts.ready
  const w = Math.ceil(Math.max(node.scrollWidth, node.getBoundingClientRect().width))
  const h = Math.ceil(Math.max(node.scrollHeight, node.getBoundingClientRect().height))
  if (!w || !h || w > 16000 || h > 31000 || w * h > 40_000_000)
    throw Error('单张图片过长，请缩小宽度、分段导出或使用 PDF。')
  const canvas = await toCanvas(node, {
    pixelRatio: detail ? Math.min(2, Math.sqrt(36_000_000 / (w * h)), 30000 / h) : 1,
    width: w,
    height: h,
    style: { position: 'static', left: 'auto', top: 'auto', margin: '0', boxSizing: 'border-box' },
    fontEmbedCSS: math || ' ',
    skipAutoScale: true,
    backgroundColor: getComputedStyle(node).backgroundColor || '#fff',
  })
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error('图片未生成'))),
      kind === 'jpg' ? 'image/jpeg' : 'image/png',
      prefs.imageQuality / 100,
    ),
  )
  return blob
}
async function imageOutput(node: HTMLElement, kind: 'png' | 'jpg') {
  exportAppearance(node)
  node.style.setProperty('--size', prefs.imageFont + 'px')
  node.style.width = prefs.imageWidth + 'px'
  node.style.padding = '38px 52px'
  node.querySelectorAll('pre').forEach((pre) => pre.classList.add('code-wrap'))
  await mount(node)
  try {
    return new Uint8Array(await (await rasterize(node, kind, false)).arrayBuffer())
  } finally {
    node.remove()
  }
}
export async function copyVisual(element: HTMLElement, mathml: boolean) {
  const { toast } = await import('./ui')
  if (mathml) {
    const math = element.matches('math') ? element : element.querySelector('math')
    if (!math) throw Error('未找到可复制的数学公式')
    await navigator.clipboard.writeText(new XMLSerializer().serializeToString(math))
    toast('已复制 MathML')
    return
  }
  const blob = await visualBlob(element, 'png')
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  toast('已复制图片')
}

export async function saveVisual(element: HTMLElement, kind: 'png' | 'jpg' | 'svg', file: string | null) {
  const { invoke, saveAs, folder, to64 } = await import('./bridge')
  const label = element.matches('.math') ? '公式' : '图表'
  const vector = kind === 'svg' ? await (await import('./vector')).vectorBytes(element) : undefined
  const dest = await saveAs(
    '保存' + label + '为 ' + kind.toUpperCase(),
    (file ? folder(file) : '') + label + '.' + kind,
    kind === 'jpg' ? ['jpg', 'jpeg'] : [kind],
  )
  if (!dest) return
  const data =
    kind === 'svg' ? vector! : new Uint8Array(await (await visualBlob(element, kind)).arrayBuffer())
  await invoke('save_resource', { path: dest, data: to64(data) })
  const { toast } = await import('./ui')
  toast(label + '已保存至 ' + dest)
}

async function visualBlob(element: HTMLElement, kind: 'png' | 'jpg') {
  const container = document.createElement('article')
  container.className = 'prose ink-output ink-exporting'
  container.style.cssText = 'width:max-content;max-width:2800px;padding:12px 18px'
  const copy = element.cloneNode(true) as HTMLElement
  copy.style.margin = '0'
  container.append(copy)
  await mount(container)
  try {
    await Promise.all(Array.from(container.querySelectorAll('img'), (img) => img.decode()))
    return await rasterize(container, kind, true)
  } finally {
    container.remove()
  }
}
