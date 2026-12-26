import { legacyFlow, legacySequence } from './legacy-diagrams'
import MarkdownIt, { type Env, type Token, type StateBlock, type StateInline } from 'markdown-it'
import footnote from 'markdown-it-footnote'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import mark from 'markdown-it-mark'
import deflist from 'markdown-it-deflist'
import abbr from 'markdown-it-abbr'
import { full as emoji } from 'markdown-it-emoji'
import DOMPurify from 'dompurify'
import { highlightCode, numberedCode, validLanguage } from './code-languages'
import katex from 'katex'
import 'katex/contrib/mhchem'
import { completeFormula, clearFormulaCache, restoreMathLabels } from './math-compat'
import { indexEquations, prepareEquation, type EquationIndex, type EquationContext } from './equations'
import { readImage } from './bridge'
import { blockStart, endOfBlock, safeBlock, localMedia, type MediaMode } from './local-embeds'
import { prefs } from './config'
import 'katex/dist/katex.min.css'
import './render.css'

// This is the same per-render environment populated by the metadata rule.
// markdown-it also allows renderer rules to be called without parsing a document.
declare module 'markdown-it' {
  interface Env {
    equations?: EquationContext
  }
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

export type Heading = { text: string; level: number; id: string; line: number; legacyId?: string }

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

function headingIds() {
  const used = new Set<string>()
  const next = new Map<string, number>()
  return (title: string) => {
    const base = title.replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s+/g, '-') || 'section'
    let id = /^ink-eq-\d+$/.test(base) ? base + '-heading' : base
    let suffix = next.get(base) ?? 1
    while (used.has(id)) id = base + '-' + suffix++
    next.set(base, suffix)
    used.add(id)
    return id
  }
}

function indexHeadings(tokens: Token[]): Heading[] {
  const result: Heading[] = []
  const canonical = headingIds()
  // Track the old numbering independently. Removing dashes used to merge
  // several different titles, which also affected later duplicate suffixes.
  const legacy = headingIds()
  const aliases: [Heading, Token, string][] = []
  tokens.forEach((t, i) => {
    if (t.type !== 'heading_open') return
    const text = label(tokens[i + 1]?.children)
    const normalized = text.normalize('NFC').toLowerCase()
    const id = canonical(normalized.replace(/–/g, '--').replace(/—/g, '---'))
    const old = legacy(normalized)
    t.attrSet('id', id)
    const entry = { text, level: Number(t.tag.slice(1)), id, line: (t.map?.[0] ?? 0) + 1 }
    result.push(entry)
    if (old !== id) aliases.push([entry, t, old])
  })
  if (aliases.length) {
    const ids = new Set(result.map((h) => h.id))
    for (const [entry, t, old] of aliases) {
      if (ids.has(old)) continue
      entry.legacyId = old
      t.meta = { ...t.meta, legacyId: old }
    }
  }
  return result
}

export function headingById(markdown: string, id: string) {
  const target = id.normalize('NFC')
  const all = headings(markdown)
  return all.find((h) => h.id === target || h.legacyId === target)
}

export function headings(markdown: string): Heading[] {
  const env: { outline?: Heading[] } = {}
  md.options.linkify = prefs.autoLinks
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
  if (
    /^(?:<!--\s*pagebreak\s*-->|<div\s+style=["']\s*page-break-(?:after|before)\s*:\s*always;?\s*["']\s*><\/div>)$/i.test(
      line,
    )
  ) {
    if (silent) return true
    const tok = s.push('page_break', 'div', 0)
    tok.map = [start, start + 1]
    s.line = start + 1
    return true
  }
  if (blockStart.test(line)) {
    const i = endOfBlock(start, end, (n) => lineText(s, n))
    if (i >= 0) {
      if (silent) return true
      const tok = s.push('safe_html_block', '', 0)
      tok.block = true
      tok.map = [start, i + 1]
      tok.content = s.getLines(start, i + 1, s.blkIndent, false)
      s.line = i + 1
      return true
    }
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
        .replace(/^[ \t]*\n|\n[ \t]*$/g, '')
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
  if (!paren && !pair && !prefs.inlineMath) return false
  const strict = !paren && (pair || !prefs.legacyMath)
  const close = paren ? '\\)' : pair ? '$$' : '$'
  const begin = pos + close.length
  if (begin >= posMax || (strict && /\s/.test(src[begin]))) return false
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
  if (tail === begin || (strict && (/\s/.test(src[tail - 1]) || /\d/.test(src[after] || '')))) return false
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
  if (s.src.startsWith('<!--', s.pos)) {
    const stop = s.src.indexOf('-->', s.pos + 4)
    if (stop >= 0) {
      s.pos = stop + 3
      return true
    }
  }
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

function math(source: string, display: boolean, context?: EquationContext): string {
  const { tex, target, unresolved, line, numbers } = prepareEquation(source, display, context)
  const tag = display ? 'div' : target ? 'a' : 'span'
  const wrap = (body: string, pending = false) =>
    '<' +
    tag +
    ' class="math math-' +
    (display ? 'display' : 'inline') +
    (pending ? ' math-pending' : '') +
    (unresolved ? ' math-unresolved' : '') +
    '"' +
    (target ? ' href="#ink-eq-' + target + '" data-equation-link="' + target + '"' : '') +
    (line ? ' id="ink-eq-' + line + '" data-equation="' + escape(numbers) + '"' : '') +
    (unresolved ? ' title="公式引用尚未定义、标签重复或未编号"' : '') +
    (tex !== source ? ' data-typeset="' + escape(tex) + '"' : '') +
    ' data-tex="' +
    escape(source) +
    '">' +
    body +
    '</' +
    tag +
    '>'
  if (prefs.mathEngine === 'mathjax') return wrap(escape(source), true)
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
    return wrap(
      tex === source
        ? inner
        : inner.replace(
            /(<annotation\b[^>]*>)[\s\S]*?<\/annotation>/,
            (_, start) => start + escape(source) + '</annotation>',
          ),
    )
  } catch (error) {
    if (prefs.mathEngine === 'katex')
      return '<code class="math-error" title="' + escape(String(error)) + '">' + escape(source) + '</code>'
    return wrap(escape(source), true)
  }
}

function code(source: string, lang: string, context?: EquationContext) {
  const language = validLanguage(lang) ? lang.toLowerCase() : ''
  if (['mermaid', 'sequence', 'flow', 'flowchart', 'js-sequence-diagrams'].includes(language)) {
    return (
      '<figure class="diagram" data-diagram="' +
      language +
      '"><pre>' +
      escape(source.trim()) +
      '</pre></figure>\n'
    )
  }
  // markdown-it includes the separator before the closing fence in content.
  // Keep user-entered whitespace, but don't add a newline to copied TeX.
  if (language === 'math' || language === 'katex') return math(source.replace(/\n$/, ''), true, context)
  let inner = highlightCode(source, language) ?? escape(source)
  if (prefs.codeNumbers) inner = numberedCode(inner)
  return (
    '<pre class="code-block' +
    (prefs.codeWrap ? ' code-wrap' : '') +
    (prefs.codeNumbers ? ' numbered' : '') +
    '" data-code-scheme="' +
    (['ink', 'paper', 'mono'].includes(prefs.codeScheme) ? prefs.codeScheme : 'auto') +
    '" style="tab-size:' +
    prefs.codeIndent +
    '" data-lang="' +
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
  state.env.equations ??= { index: indexEquations(tokens, prefs.equationNumbers, prefs.mathBreaks), line: 1 }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (
      t.type === 'blockquote_open' &&
      tokens[i + 1]?.type === 'paragraph_open' &&
      tokens[i + 2]?.type === 'inline'
    ) {
      const parts = tokens[i + 2].children
      const head = parts?.[0]
      const found =
        head?.type === 'text' && /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i.exec(head.content)
      if (parts && head && found) {
        const kind = found[1].toLowerCase()
        const names: Record<string, string> = {
          note: '备注',
          tip: '提示',
          important: '重要',
          warning: '警告',
          caution: '注意',
        }
        t.attrJoin('class', 'ink-alert alert-' + kind)
        head.content = head.content.slice(found[0].length)
        if (!head.content && parts[1]?.type === 'softbreak') parts.splice(1, 1)
        const title = new state.Token('html_inline', '', 0)
        title.content = '<strong class="alert-title">' + names[kind] + '</strong>'
        parts.unshift(title)
      }
    }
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
rules.heading_open = (tokens, i, options, _env, renderer) => {
  const old = tokens[i].meta?.legacyId
  const start = renderer.renderToken(tokens, i, options)
  return typeof old === 'string' ? start + '<span id="' + escape(old) + '" aria-hidden="true"></span>' : start
}
rules.softbreak = () => (prefs.exportBreaks ? '<br>\n' : '\n')
function atEquation(t: Token, env?: Env): EquationContext | undefined {
  const context = env?.equations
  if (!context) return
  return { index: context.index, line: context.line + (t.map?.[0] ?? 0) }
}
rules.math_display = (ts, i, _opts, env) =>
  mappedBlock(math(ts[i].content, true, atEquation(ts[i], env)), ts[i]) + '\n'
rules.math_inline = (ts, i, _opts, env) => math(ts[i].content, false, env?.equations)
rules.frontmatter = (ts, i) => '<pre class="frontmatter">' + escape(ts[i].content) + '</pre>\n'
rules.page_break = () => '<div class="page-break"></div>\n'
const mappedBlock = (html: string, token: Token) =>
  token.map
    ? html.replace(/^<(\w+)/, (_, tag) => '<' + tag + ' data-line="' + (token.map![0] + 1) + '"')
    : html
rules.safe_html_block = (tokens, i, _options, env) => {
  const t = tokens[i],
    depth = Number(env?.htmlDepth || 0)
  const html =
    depth < 6
      ? safeBlock(t.content, (body) =>
          md
            .render(body, {
              htmlDepth: depth + 1,
              references: env?.references ? { ...env.references } : undefined,
            })
            .replace(/ data-line="\d+"/g, ''),
        )
      : ''
  return mappedBlock(html || '<pre>' + escape(t.content) + '</pre>', t) + '\n'
}
rules.fence = (ts, i, _opts, env) =>
  mappedBlock(code(ts[i].content, ts[i].info.trim().split(/\s+/)[0], atEquation(ts[i], env)), ts[i])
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

// The default attribute normalizer trims surrounding spaces, even on inert
// data attributes. Preserve only TeX input. Leave the normal checks in place.
const markdownCleaner = DOMPurify(window)
markdownCleaner.addHook('uponSanitizeAttribute', (node, attribute) => {
  if (attribute.attrName === 'data-tex' || attribute.attrName === 'data-typeset')
    attribute.attrValue = node.getAttribute(attribute.attrName) ?? attribute.attrValue
})
function clean(markup: string): string {
  return markdownCleaner.sanitize(markup, {
    ADD_TAGS: ['annotation', 'menclose', 'mpadded', 'mspace', 'semantics'],
    ADD_ATTR: ['encoding', 'mathvariant', 'stretchy', 'viewBox', 'preserveAspectRatio'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'body', 'base'],
  })
}
const equationCache = new WeakMap<object, { mode: string; index: EquationIndex }>()
// Resolve off-screen labels once per immutable CodeMirror document. Keep
// long documents on the viewport path. Full preview/export has no such limit.
export function documentEquations(
  doc: { length: number; toString(): string },
  line: number,
  source: string,
  display: boolean,
): EquationContext | undefined {
  if (
    !(
      display &&
      (prefs.equationNumbers !== 'none' || (prefs.mathBreaks && /\\\\|\\newline\b/.test(source)))
    ) &&
    !/\\(?:eqref|ref|label|tag|begin|notag|nonumber)\b/.test(source)
  )
    return
  if (doc.length > 150000) return { index: { blocks: new Map(), labels: new Map() }, line }
  let entry = equationCache.get(doc)
  const mode = [prefs.equationNumbers, prefs.inlineMath, prefs.legacyMath, prefs.mathBreaks].join(':')
  if (!entry || entry.mode !== mode) {
    const env: Env = {}
    md.parse(doc.toString(), env)
    if (!env.equations) return
    entry = { mode, index: env.equations.index }
    equationCache.set(doc, entry)
  }
  return { index: entry.index, line }
}
export function render(
  markdown: string,
  fullDocument?: string,
  refs?: Definitions,
  equations?: EquationContext,
): string {
  md.options.linkify = prefs.autoLinks
  // Rendering a fragment must never mutate cached definitions in the host document.
  const env = {
    equations,
    fullOutline: fullDocument === undefined ? undefined : headings(fullDocument),
    references: refs ? Object.assign(Object.create(null), refs) : undefined,
  }
  return clean(md.render(markdown, env))
}
type Reference = { href: string; title: string }
export type Definitions = Record<string, Reference>
const references = new WeakMap<{ length: number; toString(): string }, Definitions>()
// Resolve reference links against the real document, including escaped
// destinations, normalized labels and definitions after the current line.
export function documentReferences(doc: { length: number; toString(): string }, text?: string) {
  if (doc.length > 150000) return
  const m = text === undefined ? null : /^!?\[(.*?)\](?:\[([^\]]*)\])?$/.exec(text)
  if (text !== undefined && !m) return
  let refs = references.get(doc)
  if (!refs) {
    const source = doc.toString()
    const env: { references?: Definitions } = {}
    if (/^ {0,3}\[[^\]\n]+\]:/m.test(source)) md.parse(source, env)
    refs = env.references ?? (Object.create(null) as Definitions)
    references.set(doc, refs)
  }
  if (!m) return Object.keys(refs).length ? refs : undefined
  const key = md.utils.normalizeReference(m[2] || m[1])
  return Object.hasOwn(refs, key) ? refs : undefined
}
export function renderInline(markdown: string, refs?: Definitions, equations?: EquationContext): string {
  md.options.linkify = prefs.autoLinks
  return clean(md.renderInline(markdown, { references: refs, equations }))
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
    theme: prefs.diagramTheme as 'neutral' | 'default' | 'dark' | 'forest',
    fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif',
    maxTextSize: 50000,
  })
  return renderer
}
let lastTheme = ''
export let renderEpoch = 0
export function resetDiagrams() {
  renderEpoch++
  clearFormulaCache()
  diagrams.clear()
  mermaid = undefined
}
let mermaid: ReturnType<typeof createRenderer> | undefined
async function drawDiagram(source: string) {
  if (source.length > 50000) throw new Error('图表超过 50,000 字符')
  if (lastTheme !== prefs.diagramTheme) {
    mermaid = undefined
    lastTheme = prefs.diagramTheme
  }
  mermaid ??= createRenderer()
  const { svg, width } = await (await mermaid).render('ink' + ++sequence, source)
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  return { url, width }
}

async function loadDiagram(figure: HTMLElement) {
  const pre = figure.querySelector('pre')
  if (!pre) return
  const source = pre.textContent || ''
  figure.dataset.source = source
  const language = figure.dataset.diagram || 'mermaid'
  const key = JSON.stringify([prefs.diagramTheme, language, source])
  try {
    let request = diagrams.get(key)
    if (!request) {
      if (source.length > 50000) throw Error('图表超过 50,000 字符')
      const converted = language.startsWith('flow')
        ? legacyFlow(source)
        : language.includes('sequence')
          ? legacySequence(source)
          : source
      request = drawDiagram(converted)
      if (diagrams.size >= 16) diagrams.delete(diagrams.keys().next().value!)
      diagrams.set(key, request)
    }
    const { url, width } = await request
    const img = new Image()
    img.src = url
    img.alt = source.split('\n', 1)[0].slice(0, 120) || 'Mermaid'
    img.width = Math.ceil(width)
    await img.decode()
    figure.replaceChildren(img)
  } catch (error) {
    diagrams.delete(key)
    const msg = document.createElement('figcaption')
    msg.textContent = language + ' · ' + String(error).slice(0, 260)
    figure.replaceChildren(pre, msg)
  }
}

export async function enhance(
  root: HTMLElement,
  path: string | null,
  media: MediaMode = 'interactive',
): Promise<void> {
  restoreMathLabels(root)
  await localMedia(root, path, media)
  const queue = [
    ...Array.from(root.querySelectorAll<HTMLElement>('.math-pending'), (n) => () => completeFormula(n)),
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
