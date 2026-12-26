import MarkdownIt, { type Token, type StateBlock, type StateInline } from 'markdown-it'
import footnote from 'markdown-it-footnote'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import mark from 'markdown-it-mark'
import deflist from 'markdown-it-deflist'
import abbr from 'markdown-it-abbr'
import { full as emoji } from 'markdown-it-emoji'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import powershell from 'highlight.js/lib/languages/powershell'
import toml from 'highlight.js/lib/languages/ini'
import dart from 'highlight.js/lib/languages/dart'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import lua from 'highlight.js/lib/languages/lua'
import scala from 'highlight.js/lib/languages/scala'
import vue from 'highlight.js/lib/languages/xml'
import katex from 'katex'
import { readImage } from './bridge'
import { prefs } from './config'
import 'katex/dist/katex.min.css'
import './render.css'

for (const [name, lang] of Object.entries({ powershell, toml, dart, kotlin, latex, lua, scala, vue })) {
  if (!hljs.getLanguage(name)) hljs.registerLanguage(name, lang)
}
const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
})
  .use(footnote)
  .use(deflist)
  .use(abbr)
  .use(emoji, { shortcuts: {} })
  .use(sub)
  .use(sup)
  .use(mark)
const escape = md.utils.escapeHtml

export type Heading = { text: string; level: number; id: string; line: number }

function label(tokens: Token[] | null): string {
  return (tokens || [])
    .map((t) => {
      if (t.children) return label(t.children)
      if (t.type === 'softbreak' || t.type === 'hardbreak') return ' '
      return /^(?:html_inline|footnote_ref)$/.test(t.type) ? '' : t.content
    })
    .join('')
    .trim()
}

function indexHeadings(tokens: Token[]): Heading[] {
  const result: Heading[] = []
  const used = new Set<string>()
  const next = new Map<string, number>()
  tokens.forEach((t, i) => {
    if (t.type !== 'heading_open') return
    const text = label(tokens[i + 1]?.children)
    const base =
      text
        .normalize('NFC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
        .replace(/\s+/g, '-') || 'section'
    let id = base
    let suffix = next.get(base) ?? 1
    while (used.has(id)) id = base + '-' + suffix++
    next.set(base, suffix)
    used.add(id)
    t.attrSet('id', id)
    result.push({ text, level: Number(t.tag.slice(1)), id, line: (t.map?.[0] ?? 0) + 1 })
  })
  return result
}

export function headings(markdown: string): Heading[] {
  const env: { outline?: Heading[] } = {}
  md.parse(markdown, env)
  return env.outline || []
}

function lineText(s: StateBlock, line: number) {
  return s.src.slice(s.bMarks[line] + s.tShift[line], s.eMarks[line]).trimEnd()
}

function specialBlock(s: StateBlock, start: number, end: number, silent: boolean) {
  if (s.sCount[start] - s.blkIndent >= 4) return false
  const line = lineText(s, start)
  if (/^\[toc\]$/i.test(line)) {
    if (silent) return true
    const tok = s.push('toc', 'nav', 0)
    tok.map = [start, start + 1]
    s.line = start + 1
    return true
  }
  if (/^<!--\s*pagebreak\s*-->$/i.test(line)) {
    if (silent) return true
    const tok = s.push('page_break', 'div', 0)
    tok.map = [start, start + 1]
    s.line = start + 1
    return true
  }
  const front = start === 0 && s.parentType === 'root' && line === '---'
  if (!front && !line.startsWith('$$') && !line.startsWith('\\[')) return false
  const closing = front ? '---' : line.startsWith('$$') ? '$$' : '\\]'
  let last = start
  if (front || line.length < 4 || !line.endsWith(closing)) {
    last++
    while (last < end) {
      const tail = lineText(s, last)
      if (front ? /^(?:---|\.\.\.)$/.test(tail) : tail.endsWith(closing)) break
      if (s.sCount[last] < s.blkIndent && tail.length) return false
      last++
    }
    if (last === end) return false
  }
  if (front && !/^[^\s:][^\r\n:]*:/m.test(s.getLines(start + 1, last, 0, false))) return false
  if (silent) return true
  const tok = s.push(front ? 'frontmatter' : 'math_display', 'div', 0)
  tok.block = true
  tok.map = [start, last + 1]
  tok.content = front
    ? s.getLines(start + 1, last, 0, false)
    : s
        .getLines(start, last + 1, s.blkIndent, false)
        .trim()
        .slice(2, -2)
        .trim()
  s.line = last + 1
  return true
}

// Opening and closing delimiters have to touch content. A dollar followed by
// digits cannot close a formula, so prices such as "$15 and $30" remain text.
function mathInline(s: StateInline, silent: boolean) {
  const { src, pos, posMax } = s
  const paren = src.startsWith('\\(', pos)
  const pair = src.startsWith('$$', pos)
  if (!paren && src[pos] !== '$') return false
  const close = paren ? '\\)' : pair ? '$$' : '$'
  const begin = pos + close.length
  if (begin >= posMax || (!paren && /\s/.test(src[begin]))) return false
  let tail = begin
  for (;;) {
    tail = src.indexOf(close, tail)
    if (tail < 0 || tail >= posMax) return false
    let slashes = 0
    for (let i = tail - 1; i >= begin && src[i] === '\\'; i--) slashes++
    if (slashes % 2 === 0) break
    tail += close.length
  }
  const after = tail + close.length
  if (tail === begin || (!paren && (/\s/.test(src[tail - 1]) || /\d/.test(src[after] || '')))) return false
  if (!silent) s.push('math_inline', 'span', 0).content = src.slice(begin, tail)
  s.pos = after
  return true
}

// Keep HTML off. Convert a single image to the same inert token used for
// Markdown images, without creating a live img or permitting arbitrary CSS.
function imageTag(s: StateInline, silent: boolean) {
  const source = s.src.slice(s.pos, s.posMax)
  if (!/^<img\s/i.test(source)) return false
  const close = source.indexOf('>')
  if (close < 0) return false
  const attributes = source.slice(4, close)
  const values = new Map<string, string>()
  for (const pair of attributes.matchAll(/\s+([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    values.set(pair[1].toLowerCase(), md.utils.unescapeAll(pair[2] ?? pair[3] ?? pair[4]))
  }
  if (!values.get('src')) return false
  if (!silent) {
    const image = s.push('image', 'img', 0)
    image.attrSet('src', values.get('src')!)
    image.attrSet('title', values.get('title') || '')
    image.attrSet('alt', values.get('alt') || '')
    const width = values.get('width') || values.get('style')?.match(/(?:^|;)\s*width:\s*(\d+)(?:px)?\b/i)?.[1]
    if (width && /^[1-9]\d{0,3}$/.test(width)) image.attrSet('width', width)
  }
  s.pos += close + 1
  return true
}

function formattingTag(s: StateInline, silent: boolean) {
  if (s.src[s.pos] !== '<') return false
  if (imageTag(s, silent)) return true
  const match =
    /^<\/?(?:u|kbd|ins|del|s|sup|sub|small|ruby|rp|rt|b|i|em|strong|mark|br|wbr|details|summary|center|code|hr)\s*\/?>/i.exec(
      s.src.slice(s.pos),
    )
  if (!match) return false
  if (!silent) s.push('html_inline', '', 0).content = match[0]
  s.pos += match[0].length
  return true
}

function math(tex: string, display: boolean): string {
  const tag = display ? 'div' : 'span'
  try {
    const inner = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      maxSize: 24,
      maxExpand: 1000,
      trust: false,
      strict: 'ignore',
      output: 'htmlAndMathml',
    })
    return (
      '<' +
      tag +
      ' class="math math-' +
      (display ? 'display' : 'inline') +
      '" data-tex="' +
      escape(tex) +
      '">' +
      inner +
      '</' +
      tag +
      '>'
    )
  } catch (error) {
    return '<code class="math-error" title="' + escape(String(error)) + '">' + escape(tex) + '</code>'
  }
}

function code(source: string, lang: string) {
  const language = /^[a-z0-9_+#.-]{1,40}$/i.test(lang) ? lang.toLowerCase() : ''
  if (language === 'mermaid') {
    return '<figure class="diagram"><pre>' + escape(source.trim()) + '</pre></figure>\n'
  }
  if (language === 'math' || language === 'katex') return math(source, true)
  let inner = escape(source)
  if (language && hljs.getLanguage(language) && source.length < 200000) {
    try {
      inner = hljs.highlight(source, { language, ignoreIllegals: true }).value
    } catch {
      /* retain plain source */
    }
  }
  return (
    '<pre class="code-block" data-lang="' +
    language +
    '"><code class="hljs language-' +
    language +
    '">' +
    inner +
    '</code></pre>\n'
  )
}

md.block.ruler.before('fence', 'special_block', specialBlock, {
  alt: ['paragraph', 'reference', 'blockquote', 'list'],
})
md.inline.ruler.before('escape', 'formula', mathInline)
md.inline.ruler.before('html_inline', 'formatting_tag', formattingTag)
md.core.ruler.push('metadata', (state) => {
  const { tokens } = state
  state.env.outline = indexHeadings(tokens)
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.map && t.block && !t.hidden && t.nesting === 1) t.attrSet('data-line', String(t.map[0] + 1))
    if (
      t.type !== 'inline' ||
      tokens[i - 2]?.type !== 'list_item_open' ||
      tokens[i - 1]?.type !== 'paragraph_open'
    )
      continue
    const first = t.children?.[0]
    const check = first?.type === 'text' && /^\[([xX ])\](?:\s+|$)/.exec(first.content)
    if (first && check) {
      const done = check[1] !== ' '
      tokens[i - 2].attrJoin('class', done ? 'task-list-item done' : 'task-list-item')
      first.content = first.content.slice(check[0].length)
      const box = new state.Token('html_inline', '', 0)
      box.content = '<input type="checkbox" disabled' + (done ? ' checked' : '') + '> '
      t.children!.unshift(box)
    }
  }
})

const rules = md.renderer.rules
rules.softbreak = () => (prefs.exportBreaks ? '<br>\n' : '\n')
rules.math_display = (ts, i) => mappedBlock(math(ts[i].content, true), ts[i]) + '\n'
rules.math_inline = (ts, i) => math(ts[i].content, false)
rules.frontmatter = (ts, i) => '<pre class="frontmatter">' + escape(ts[i].content) + '</pre>\n'
rules.page_break = () => '<div class="page-break"></div>\n'
const mappedBlock = (html: string, token: Token) =>
  token.map
    ? html.replace(/^<(\w+)/, (_, tag) => '<' + tag + ' data-line="' + (token.map![0] + 1) + '"')
    : html
rules.fence = (ts, i) => mappedBlock(code(ts[i].content, ts[i].info.trim().split(/\s+/)[0]), ts[i])
rules.code_block = (ts, i) => code(ts[i].content, '')
rules.image = (ts, i) => {
  const t = ts[i]
  const src = String(t.attrGet('src') || '')
  const title = String(t.attrGet('title') || '')
  const alt =
    label(t.children) ||
    String(t.attrGet('alt') || '') ||
    title ||
    (src.startsWith('data:') ? '图片' : src.split('/').at(-1)?.slice(0, 64)) ||
    '图片'
  const width = Number(t.attrGet('width'))
  return (
    '<img alt="' +
    escape(alt) +
    '" data-image="' +
    escape(src) +
    '"' +
    (title ? ' title="' + escape(title) + '"' : '') +
    (width ? ' width="' + width + '"' : '') +
    '>'
  )
}
rules.toc = (_ts, _i, _options, env) => {
  const outline = (env?.fullOutline || env?.outline || []) as Heading[]
  const min = outline.reduce((n, h) => Math.min(n, h.level), 6)
  const items = outline
    .map(
      (h) =>
        '<a style="padding-left:' +
        (h.level - min) * 1.3 +
        'em" href="#' +
        escape(h.id) +
        '">' +
        escape(h.text) +
        '</a>',
    )
    .join('')
  return '<nav class="toc" aria-label="目录">' + (items || '暂无标题') + '</nav>\n'
}

function clean(markup: string): string {
  return DOMPurify.sanitize(markup, {
    ADD_TAGS: ['annotation', 'menclose', 'mpadded', 'mspace', 'semantics'],
    ADD_ATTR: ['encoding', 'mathvariant', 'stretchy', 'viewBox', 'preserveAspectRatio'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'body', 'base'],
  })
}
export function render(markdown: string, fullDocument?: string): string {
  return clean(md.render(markdown, fullDocument === undefined ? {} : { fullOutline: headings(fullDocument) }))
}
export function renderInline(markdown: string): string {
  return clean(md.renderInline(markdown))
}

const rasterData = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|avif);base64,[a-zA-Z0-9+/=\r\n]+$/i
async function imageSource(raw: string, documentPath: string | null) {
  if (rasterData.test(raw)) return raw
  const local = decodeURIComponent(raw.split(/[?#]/, 1)[0]).trim()
  if (!local || /^[\\/]{2}/.test(local) || (/^[a-z][\w+.-]*:/i.test(local) && !/^[a-z]:[\\/]/i.test(local))) {
    throw new Error('离线模式下不加载外部图片')
  }
  // The native reader resolves escaped relative links against a saved file.
  const data = await readImage(documentPath ? raw : local, documentPath)
  if (!/^data:image\//i.test(data)) throw new Error('图片格式无效')
  return data
}

async function loadImage(img: HTMLImageElement, path: string | null) {
  const original = img.dataset.image || ''
  try {
    img.src = await imageSource(original, path)
    await img.decode()
    img.classList.remove('image-error')
  } catch (error) {
    img.removeAttribute('src')
    img.classList.add('image-error')
    img.title = String(error)
  }
}

// Isolate each diagram as an image. SVG markup, links and styles never join
// the editor DOM. Cached renders share work between preview and export.
const diagrams = new Map<string, Promise<{ url: string; width: number }>>()
let sequence = 0
const createRenderer = async () => {
  const { createMermaid } = await import('mermaid')
  const renderer = createMermaid()
  renderer.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'neutral',
    fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif',
    maxTextSize: 50000,
  })
  return renderer
}
let mermaid: ReturnType<typeof createRenderer> | undefined
async function drawDiagram(source: string) {
  if (source.length > 50000) throw new Error('图表超过 50,000 字符')
  mermaid ??= createRenderer()
  const { svg, width } = await (await mermaid).render('ink' + ++sequence, source)
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  return { url, width }
}

async function loadDiagram(figure: HTMLElement) {
  const pre = figure.querySelector('pre')
  if (!pre) return
  const source = pre.textContent || ''
  try {
    let request = diagrams.get(source)
    if (!request) {
      request = drawDiagram(source)
      if (diagrams.size >= 16) diagrams.delete(diagrams.keys().next().value!)
      diagrams.set(source, request)
    }
    const { url, width } = await request
    const img = new Image()
    img.src = url
    img.alt = source.split('\n', 1)[0].slice(0, 120) || 'Mermaid'
    img.width = Math.ceil(width)
    await img.decode()
    figure.replaceChildren(img)
  } catch (error) {
    diagrams.delete(source)
    const msg = document.createElement('figcaption')
    msg.textContent = 'Mermaid · ' + String(error).slice(0, 260)
    figure.replaceChildren(pre, msg)
  }
}

export async function enhance(root: HTMLElement, path: string | null): Promise<void> {
  const queue = [
    ...Array.from(
      root.querySelectorAll<HTMLImageElement>('img[data-image]'),
      (img) => () => loadImage(img, path),
    ),
    ...Array.from(
      root.querySelectorAll<HTMLElement>('figure.diagram'),
      (figure) => () => loadDiagram(figure),
    ),
  ]
  let cursor = 0
  const worker = async () => {
    while (cursor < queue.length) await queue[cursor++]()
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
}
