import { Prec, StateEffect, StateField, type EditorState, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import type { MarkdownConfig } from '@lezer/markdown'
import { Fragment, TableGrid, TaskBox, NoteMark, FencePreview } from './editor-widgets'
import { fitsTable } from './editor-table'
import { codeParser, highlightCode } from './code-languages'
import { codeBounds, CodeActions } from './code-tools'
import { prefs } from './config'
import { formulaPreview } from './live-formula'
import { blockStart, endOfBlock } from './local-embeds'
import { documentReferences, documentEquations, type Definitions } from './render'

const underline = { resolve: 'Underline' }
const mathOpener = /^(?:\$\$|\\\[)[ \t]*$/

// Parsing math as Markdown inline nodes avoids matching dollar signs in code.
export const extraSyntax: MarkdownConfig = {
  defineNodes: ['InlineFormula', 'TextMark', 'Underline', { name: 'BlockMath', block: true }],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'FencedCode',
      endLeaf(cx, line) {
        return cx.depth === 1 && mathOpener.test(line.text)
      },
      parse(cx, line) {
        if (cx.depth !== 1 || !mathOpener.test(line.text)) return false
        const from = cx.lineStart
        const closing = line.text[0] === '$' ? '$$' : '\\]'
        let to = from + line.text.length
        // Leave the next paragraph intact when the user has only typed an opener.
        while (cx.nextLine()) {
          const text = line.text.trimEnd()
          if (cx.lineStart - from > 65536 || (!text && !cx.peekLine().trimEnd().endsWith(closing))) break
          if (/^(?:#{1,6}\s|~{3,}|\x60{3,})/.test(text)) break
          to = cx.lineStart + line.text.length
          if (text.endsWith(closing)) {
            cx.nextLine()
            break
          }
        }
        cx.addElement(cx.elt('BlockMath', from, to))
        return true
      },
    },
  ],
  parseInline: [
    {
      name: 'Underline',
      before: 'HTMLTag',
      parse(cx, next, pos) {
        if (next !== 60) return -1
        if (cx.slice(pos, pos + 3).toLowerCase() === '<u>')
          return cx.addDelimiter(underline, pos, pos + 3, true, false)
        if (cx.slice(pos, pos + 4).toLowerCase() === '</u>')
          return cx.addDelimiter(underline, pos, pos + 4, false, true)
        return -1
      },
    },
    {
      name: 'FormulaOrMark',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== 36 && next !== 92 && next !== 61) return -1
        const pair = cx.slice(pos, pos + 2)
        const end =
          pair === '\\('
            ? '\\)'
            : pair === '\\['
              ? '\\]'
              : pair === '$$' || pair === '=='
                ? pair
                : next === 36 && prefs.inlineMath
                  ? '$'
                  : ''
        if (!end) return -1
        const start = pos + end.length
        if (end === '$' && !prefs.legacyMath && /\s/.test(cx.slice(start, start + 1))) return -1
        let i = start
        while (i < cx.end && i - start < 65536) {
          if (cx.slice(i, i + end.length) === end) {
            if (
              i === start ||
              (end === '$' &&
                !prefs.legacyMath &&
                (/\s/.test(cx.slice(i - 1, i)) || /\d/.test(cx.slice(i + 1, i + 2))))
            )
              return -1
            return cx.addElement(cx.elt(end === '==' ? 'TextMark' : 'InlineFormula', pos, i + end.length))
          }
          if (cx.char(i) === 92) i++
          i++
        }
        return -1
      },
    },
  ],
}

const reset = StateEffect.define<void>()
const viewport = StateEffect.define<{ from: number; to: number }>()
const threshold = 150_000
const buffer = 16_000

// Large documents keep the syntax tree incremental and limit the live markup
// work to a generous band around the viewport. Source text is never truncated.
const trackViewport = ViewPlugin.fromClass(
  class {
    token = 0
    constructor(view: EditorView) {
      this.schedule(view)
    }
    update(update: ViewUpdate) {
      if (update.viewportChanged || update.docChanged) this.schedule(update.view)
    }
    schedule(view: EditorView) {
      if (this.token || view.state.doc.length < threshold) return
      this.token = requestAnimationFrame(() => {
        this.token = 0
        const { from, to } = view.viewport
        const band = view.state.field(windowBand, false)
        if (
          band &&
          ((from < band.from + buffer / 2 && band.from > 0) ||
            (to > band.to - buffer / 2 && band.to < view.state.doc.length))
        ) {
          view.dispatch({
            effects: viewport.of({
              from: Math.max(0, from - buffer),
              to: Math.min(view.state.doc.length, to + buffer),
            }),
          })
        }
      })
    }
    destroy() {
      cancelAnimationFrame(this.token)
    }
  },
)

const windowBand = StateField.define<{ from: number; to: number }>({
  create: (state) => ({ from: 0, to: Math.min(state.doc.length, buffer * 2) }),
  update(band, tr) {
    const effect = tr.effects.find((effect) => effect.is(viewport))
    return effect ? effect.value : band
  },
})

const wrapped: Record<string, [string, number]> = {
  StrongEmphasis: ['strong', 2],
  Emphasis: ['em', 1],
  Strikethrough: ['strike', 2],
  Subscript: ['sub', 1],
  Superscript: ['sup', 1],
  TextMark: ['mark', 2],
  InlineCode: ['code', 1],
  Underline: ['underline', 3],
}

const hiddenSyntax = Decoration.replace({ ifMask: true })

// Move over hidden delimiters as a unit, without turning their neighbours
// into atomic ranges for Backspace, unwrapping or selecting source text.
function crossMarker(view: EditorView, decorations: DecorationSet, direction: 1 | -1) {
  const { main, ranges } = view.state.selection
  if (view.compositionStarted || ranges.length !== 1 || !main.empty) return false
  const { head } = main
  let target = head
  decorations.between(Math.max(0, head - 1), Math.min(view.state.doc.length, head + 1), (from, to, value) => {
    if (
      !value.spec.ifMask ||
      (from === view.state.doc.lineAt(from).from &&
        /^(?:#{1,6}|>|[-+*])\s/.test(view.state.sliceDoc(from, to)))
    )
      return
    if (direction === 1 && head === from) target = to
    if (direction === -1 && head === to) target = from
  })
  if (target === head || Math.abs(target - head) < 2) return false
  view.dispatch({ selection: { anchor: target }, scrollIntoView: true, userEvent: 'select' })
  return true
}

// Lazily index references once per document revision, independent of caret moves.
const notesCache = new WeakMap<EditorState['doc'], Map<number, { to: number; widget: NoteMark }>>()
function notes(state: EditorState) {
  const doc = state.doc
  const cached = notesCache.get(doc)
  if (cached) return cached
  const marks = new Map<number, { to: number; widget: NoteMark }>()
  const definitions = new Map<string, { from: number; to: number; text: string }>()
  const refs: { id: string; from: number; to: number }[] = []
  if (doc.length > threshold) return marks
  const source = doc.toString()
  const tree = syntaxTree(state)
  for (const m of source.matchAll(/\[\^([^\]\s]+)\]/g)) {
    const from = m.index!,
      to = from + m[0].length
    if (source[from - 1] === '\\') continue
    let skip = false
    for (let n: ReturnType<typeof tree.resolve> | null = tree.resolve(from + 1, 1); n; n = n.parent) {
      if (
        /^(?:InlineCode|FencedCode|CodeBlock|BlockMath|InlineFormula|Image|Table|HTMLBlock)$/.test(n.name)
      ) {
        skip = true
        break
      }
    }
    if (skip) continue
    const line = doc.lineAt(from)
    if (source[to] === ':' && /^[ ]{0,3}$/.test(source.slice(line.from, from))) {
      definitions.set(m[1], { from, to: to + 1, text: source.slice(to + 1, line.to).trim() })
    } else refs.push({ id: m[1], from, to })
  }
  const numbers = new Map<string, string>()
  for (const { id, from, to } of refs) {
    const def = definitions.get(id)
    if (!def) continue
    if (!numbers.has(id)) {
      const label = String(numbers.size + 1)
      numbers.set(id, label)
      marks.set(def.from, {
        to: def.to,
        widget: new NoteMark(label + '.', '返回正文 · Ctrl+单击编辑标记', from + 2, true),
      })
    }
    marks.set(from, {
      to,
      widget: new NoteMark(
        '[' + numbers.get(id) + ']',
        def.text + '\n单击编辑脚注 · Ctrl+单击编辑标记',
        def.to,
        false,
      ),
    })
  }
  notesCache.set(doc, marks)
  return marks
}

// Unmounted languages use the same escaped token stream as preview. Never
// project tokens onto changed text, nor let markup replace editable source.
const fallbackTokens = new WeakMap<object, Map<number, Range<Decoration>[]>>()
function activeTokens(state: EditorState, from: number, to: number, lang: string) {
  if (!lang || to - from > 50000 || codeParser(lang)) return []
  let cache = fallbackTokens.get(state.doc)
  if (!cache) fallbackTokens.set(state.doc, (cache = new Map()))
  const found = cache.get(from)
  if (found) return found
  const tokens: Range<Decoration>[] = []
  const source = state.sliceDoc(from, to)
  const html = highlightCode(source, lang)
  if (html) {
    const template = document.createElement('template')
    template.innerHTML = html
    if (template.content.textContent === source) {
      let index = from
      const tree = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
      for (let node = tree.nextNode(); node; node = tree.nextNode()) {
        const next = index + (node.textContent?.length || 0)
        const cls = node.parentElement?.className
        if (next > index && cls && /^hljs-[a-z_ -]+$/i.test(cls))
          tokens.push(Decoration.mark({ class: 'ink-token ' + cls }).range(index, next))
        index = next
      }
    }
  }
  cache.set(from, tokens)
  return tokens
}
function build(state: EditorState, path: string | null): DecorationSet {
  const result: Range<Decoration>[] = []
  const { doc, selection } = state
  const active = (from: number, to: number) => selection.ranges.some((r) => r.to > from && r.from < to)
  const inBlock = (from: number, to: number) => selection.ranges.some((r) => r.to >= from && r.from <= to)
  const addLine = (at: number, style: string) => {
    result.push(Decoration.line({ class: 'if-' + style }).range(doc.lineAt(at).from))
  }
  const mark = (from: number, to: number, style: string) => {
    if (from < to) result.push(Decoration.mark({ class: 'if-' + style }).range(from, to))
  }
  const mask = (from: number, to: number) => {
    if (from < to) result.push(hiddenSyntax.range(from, to))
  }
  const show = (from: number, to: number, block: boolean, context?: string, refs?: Definitions) => {
    const text = state.sliceDoc(from, to)
    const equations = /^(?:\$|\\[([]| {0,3}(?:`{3,}|~{3,})[ \t]*(?:math|katex)\b)/i.test(text)
      ? documentEquations(doc, doc.lineAt(from).number, text, block)
      : undefined
    result.push(
      Decoration.replace({
        widget: new Fragment(text, block, path, context, refs, equations),
        block,
        inclusive: false,
      }).range(from, to),
    )
  }
  const span = doc.length < threshold ? { from: 0, to: doc.length } : state.field(windowBand)
  const firstLine = doc.lineAt(Math.min(doc.length, span.from)).number
  const lastLine = doc.lineAt(Math.min(doc.length, span.to)).number
  const lit = new Set<number>()
  const light = (from: number, to: number) => {
    const first = Math.max(doc.lineAt(from).number, firstLine)
    const last = Math.min(doc.lineAt(to).number, lastLine)
    for (let n = first; n <= last; n++)
      if (!lit.has(n)) {
        lit.add(n)
        addLine(doc.line(n).from, 'lit')
      }
  }
  // Apply a line decoration even on a completely empty page or new paragraph.
  // CSS can switch focus mode instantly, without reconfiguring each open tab.
  for (const range of selection.ranges) light(range.from, range.to)
  let frontEnd = 0
  if (!span.from && doc.line(1).text.trim() === '---') {
    const front = /^---\s*\n(?:[\s\S]*?\:.*?)\n[\s\S]*?^(?:---|\.\.\.)[ \t]*$/m.exec(
      state.sliceDoc(0, Math.min(doc.length, 8192)),
    )
    if (front && front.index === 0) {
      frontEnd = front[0].length
      if (!inBlock(0, frontEnd)) show(0, frontEnd, true)
      else {
        light(0, frontEnd)
        for (let n = 1; n <= doc.lineAt(frontEnd).number; n++) addLine(doc.line(n).from, 'raw')
      }
    }
  }
  // CommonMark HTMLBlock stops at the first blank line. For complete, bounded
  // fragments (notably <details>), coalesce the remaining sibling nodes here.
  const htmlRanges: { from: number; to: number }[] = []
  let covered = -1
  syntaxTree(state).iterate({
    from: Math.min(span.from, doc.length),
    to: Math.min(span.to, doc.length),
    enter(ref) {
      if (ref.name === 'Document') return
      if (ref.from >= frontEnd && ref.from > covered && ref.name === 'HTMLBlock') {
        const line = doc.lineAt(ref.from)
        if (line.from === ref.from && blockStart.test(line.text)) {
          const n = endOfBlock(line.number, doc.lines + 1, (i) => doc.line(i).text)
          if (n >= 0) {
            const end = doc.line(n).to
            if (end >= ref.to) {
              covered = end
              htmlRanges.push({ from: line.from, to: end })
              if (!inBlock(line.from, end)) {
                const refs = /^<details\b/i.test(line.text) ? documentReferences(doc) : undefined
                show(line.from, end, true, undefined, refs)
              } else light(line.from, end)
            }
          }
        }
      }
      return false
    },
  })
  const noteMarks = notes(state)
  for (const [from, entry] of noteMarks) {
    if (
      from < span.from ||
      from > span.to ||
      from < frontEnd ||
      active(from, entry.to) ||
      htmlRanges.some((r) => from >= r.from && from <= r.to)
    )
      continue
    result.push(Decoration.replace({ widget: entry.widget }).range(from, entry.to))
  }
  let htmlIndex = 0
  syntaxTree(state).iterate({
    from: Math.min(span.from, doc.length),
    to: Math.min(span.to, doc.length),
    enter(ref) {
      const { name, from, to } = ref
      if (name === 'Document' || to <= from) return
      while (htmlIndex < htmlRanges.length && htmlRanges[htmlIndex].to < from) htmlIndex++
      if (htmlRanges[htmlIndex] && from >= htmlRanges[htmlIndex].from) return false
      if (from < frontEnd || ((name === 'Link' || name === 'LinkReference') && noteMarks.has(from)))
        return false
      const a = doc.lineAt(from),
        b = doc.lineAt(to)
      const solo = from === a.from && to === b.to
      const editing = active(from, to)
      if (a.number !== b.number && ref.type.is('LeafBlock') && inBlock(from, to)) light(from, to)
      const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name)
      if (heading) {
        addLine(from, 'h' + heading[1])
        return
      }
      if (Object.hasOwn(wrapped, name)) {
        const [style, count] = wrapped[name]
        const n = name === 'InlineCode' ? (ref.node.firstChild?.to ?? from + 1) - from : count
        const end = name === 'Underline' ? 4 : n
        if (to - from > n + end) {
          mark(from + n, to - end, style)
          if (editing) {
            mark(from, from + n, 'syntax')
            mark(to - end, to, 'syntax')
          } else {
            mask(from, from + n)
            mask(to - end, to)
          }
        }
        if (name === 'InlineCode') return false
        return
      }
      switch (name) {
        case 'HeaderMark': {
          const prefix = state.sliceDoc(from, from + 1) === '#'
          const stop = to + (prefix && /\s/.test(state.sliceDoc(to, Math.min(to + 1, a.to))) ? 1 : 0)
          if (
            (prefs.showCurrent && inBlock(a.from, a.to)) ||
            active(from, stop) ||
            (a.to === stop && a.from === from && prefix)
          )
            mark(from, to, 'syntax')
          else if (prefix) mask(from, stop)
          else if (from === a.from && from > 0 && !active(from - 1, to)) mask(from - 1, to)
          break
        }
        case 'Blockquote': {
          if (
            solo &&
            !inBlock(a.from, b.to) &&
            /^> *\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.test(a.text) &&
            to - from < 30000
          ) {
            show(from, to, true)
            return false
          }
          break
        }
        case 'QuoteMark':
          addLine(from, 'quote')
          if (editing) mark(from, to, 'syntax')
          else mask(from, to + (state.sliceDoc(to, Math.min(to + 1, a.to)) === ' ' ? 1 : 0))
          break
        case 'ListMark': {
          addLine(from, 'item')
          if (ref.node.nextSibling?.name === 'Task' && !active(from, ref.node.nextSibling.from)) {
            mask(from, ref.node.nextSibling.from)
          } else if (to - from === 1 && !editing) {
            mark(from, to, 'bullet')
          } else mark(from, to, 'number')
          break
        }
        case 'TaskMarker':
          if (!editing) {
            const done = state.sliceDoc(from + 1, to - 1).toLowerCase() === 'x'
            result.push(Decoration.replace({ widget: new TaskBox(done, from) }).range(from, to))
            if (done) mark(to, a.to, 'done')
          }
          return false
        case 'Table':
          if (!editing && solo && to - from < 120_000 && fitsTable(state.sliceDoc(from, to))) {
            const source = state.sliceDoc(from, to)
            result.push(
              Decoration.replace({
                block: true,
                inclusive: false,
                widget: new TableGrid(
                  source,
                  from,
                  path,
                  documentEquations(doc, a.number, source, false),
                  source.includes('[') ? documentReferences(doc) : undefined,
                ),
              }).range(from, to),
            )
          } else {
            for (
              let i = Math.max(a.number, doc.lineAt(Math.min(doc.length, span.from)).number);
              i <= b.number && doc.line(i).from <= span.to;
              i++
            )
              addLine(doc.line(i).from, 'raw')
          }
          return false
        case 'BlockMath':
        case 'FencedCode':
        case 'CodeBlock':
        case 'HorizontalRule': {
          const complete =
            name === 'BlockMath'
              ? a.number !== b.number && b.text.trimEnd().endsWith(a.text[0] === '$' ? '$$' : '\\]')
              : name !== 'FencedCode' || (a.number !== b.number && ref.node.lastChild?.name === 'CodeMark')
          const isolated =
            solo ||
            (name === 'FencedCode' &&
              ref.node.parent?.name === 'Document' &&
              /^ {0,3}$/.test(state.sliceDoc(a.from, from)) &&
              !state.sliceDoc(to, b.to).trim())
          const code =
            name === 'FencedCode' && complete && isolated && b.number > a.number + 1
              ? codeBounds(state, a, b)
              : null
          if (
            code &&
            inBlock(a.from, b.to) &&
            selection.ranges.every((r) => r.from >= code.from && r.to <= code.to)
          ) {
            for (const token of activeTokens(state, code.from, code.to, code.lang)) result.push(token)
            result.push(Decoration.line({ class: 'if-code-head' }).range(a.from))
            result.push(Decoration.replace({}).range(a.from, a.to))
            for (let n = Math.max(firstLine, a.number + 1); n <= Math.min(lastLine, b.number - 1); n++) {
              const attributes: Record<string, string> = {
                class: 'if-raw if-code-body' + (prefs.codeWrap ? '' : ' if-long-code'),
              }
              if (prefs.codeNumbers) attributes['data-n'] = String(n - a.number)
              result.push(Decoration.line({ attributes }).range(doc.line(n).from))
            }
            result.push(Decoration.line({ class: 'if-code-foot' }).range(b.from))
            result.push(
              Decoration.replace({ widget: new CodeActions(a.from, code.lang) }).range(b.from, b.to),
            )
            if (
              prefs.previewFences &&
              /^(?:mermaid|flow(?:chart)?|sequence|js-sequence-diagrams|math|katex)$/i.test(code.lang) &&
              code.to - code.from <= 50000 &&
              state.sliceDoc(code.from, code.to).trim()
            ) {
              result.push(
                Decoration.widget({
                  widget: new FencePreview(
                    state.sliceDoc(a.from, b.to),
                    /^(?:math|katex)$/i.test(code.lang)
                      ? documentEquations(doc, a.number, state.sliceDoc(code.from, code.to), true)
                      : undefined,
                  ),
                  block: true,
                  side: 1,
                }).range(b.to),
              )
            }
            return false
          }
          if (
            !inBlock(a.from, b.to) &&
            complete &&
            (isolated || name === 'CodeBlock') &&
            to - from < 120_000
          ) {
            show(a.from, b.to, true)
          } else {
            for (
              let i = Math.max(a.number, doc.lineAt(Math.min(doc.length, span.from)).number);
              i <= b.number && doc.line(i).from <= span.to;
              i++
            ) {
              const at = doc.line(i).from
              addLine(at, 'raw')
              if (
                (name === 'FencedCode' || name === 'BlockMath') &&
                (i === a.number || (complete && i === b.number))
              )
                addLine(at, 'fence')
            }
          }
          return false
        }
        case 'HTMLBlock':
        case 'HTMLTag': {
          if (/^<img\s[^>\n]+>$/i.test(state.sliceDoc(from, to)) && !inBlock(from, to)) show(from, to, solo)
          return false
        }
        case 'Image':
        case 'InlineFormula':
        case 'Emoji':
        case 'Link':
        case 'URL':
        case 'Autolink': {
          const text = state.sliceDoc(from, to)
          if (
            !prefs.autoLinks &&
            (name === 'Autolink' || name === 'URL') &&
            !text.startsWith('<') &&
            !['Link', 'Autolink'].includes(ref.node.parent?.name || '')
          )
            return false
          if (name === 'Link' && /^\[toc\]$/i.test(text) && solo) {
            if (!editing) show(from, to, true, doc.toString())
            return false
          }
          if ((name === 'Link' || name === 'Image') && !ref.node.getChild('URL')) {
            const refs = documentReferences(doc, text)
            if (refs && !editing) show(from, to, name === 'Image' && solo, undefined, refs)
            return false
          }
          const block = solo && (name === 'Image' || (name === 'InlineFormula' && /^(\$\$|\\\[)/.test(text)))
          if (!(block ? inBlock(from, to) : editing) && (a.number === b.number || block))
            show(from, to, block)
          else mark(from, to, name === 'InlineFormula' ? 'code' : 'link')
          return false
        }
      }
    },
  })
  return Decoration.set(result, true)
}

export const redraw = () => reset.of(undefined)

export function live(getPath: () => string | null) {
  const field = StateField.define<DecorationSet>({
    create: (state) => build(state, getPath()),
    update(previous, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        tr.effects.some((e) => e.is(reset) || e.is(viewport)) ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      )
        return build(tr.state, getPath())
      return previous
    },
    provide: (field) => EditorView.decorations.from(field),
  })
  return [
    windowBand,
    trackViewport,
    field,
    formulaPreview,
    Prec.high(
      keymap.of([
        { key: 'ArrowLeft', run: (view) => crossMarker(view, view.state.field(field), -1) },
        { key: 'ArrowRight', run: (view) => crossMarker(view, view.state.field(field), 1) },
      ]),
    ),
  ]
}
