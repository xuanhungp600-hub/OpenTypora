import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import type { MarkdownConfig } from '@lezer/markdown'
import { Fragment, TableGrid, TaskBox } from './editor-widgets'

// Parsing math as Markdown inline nodes avoids matching dollar signs in code.
export const extraSyntax: MarkdownConfig = {
  defineNodes: ['InlineFormula', 'TextMark'],
  parseInline: [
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
                : next === 36
                  ? '$'
                  : ''
        if (!end) return -1
        const start = pos + end.length
        if (end === '$' && /\s/.test(cx.slice(start, start + 1))) return -1
        let i = start
        while (i < cx.end && i - start < 65536) {
          if (cx.slice(i, i + end.length) === end) {
            if (
              i === start ||
              (end === '$' && (/\s/.test(cx.slice(i - 1, i)) || /\d/.test(cx.slice(i + 1, i + 2))))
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
}
function build(state: EditorState, path: string | null): DecorationSet {
  const result: Range<Decoration>[] = []
  const { doc, selection } = state
  const active = (from: number, to: number) => selection.ranges.some((r) => r.to > from && r.from < to)
  const addLine = (at: number, style: string) => {
    result.push(Decoration.line({ class: 'if-' + style }).range(doc.lineAt(at).from))
  }
  const mark = (from: number, to: number, style: string) => {
    if (from < to) result.push(Decoration.mark({ class: 'if-' + style }).range(from, to))
  }
  const mask = (from: number, to: number) => {
    if (from < to) result.push(Decoration.replace({}).range(from, to))
  }
  const show = (from: number, to: number, block: boolean, context?: string) => {
    const text = state.sliceDoc(from, to)
    result.push(
      Decoration.replace({ widget: new Fragment(text, block, path, context), block, inclusive: false }).range(
        from,
        to,
      ),
    )
  }
  const span = doc.length < threshold ? { from: 0, to: doc.length } : state.field(windowBand)
  let frontEnd = 0
  if (!span.from && doc.line(1).text.trim() === '---') {
    const front = /^---\s*\n(?:[\s\S]*?\:.*?)\n[\s\S]*?^(?:---|\.\.\.)[ \t]*$/m.exec(
      state.sliceDoc(0, Math.min(doc.length, 8192)),
    )
    if (front && front.index === 0) {
      frontEnd = front[0].length
      if (!active(0, frontEnd)) show(0, frontEnd, true)
      else for (let n = 1; n <= doc.lineAt(frontEnd).number; n++) addLine(doc.line(n).from, 'raw')
    }
  }
  syntaxTree(state).iterate({
    from: Math.min(span.from, doc.length),
    to: Math.min(span.to, doc.length),
    enter(ref) {
      const { name, from, to } = ref
      if (name === 'Document' || to <= from) return
      if (from < frontEnd) return false
      const a = doc.lineAt(from),
        b = doc.lineAt(to)
      const solo = from === a.from && to === b.to
      const editing = active(from, to)
      const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name)
      if (heading) {
        addLine(from, 'h' + heading[1])
        return
      }
      if (Object.hasOwn(wrapped, name)) {
        const [style, count] = wrapped[name]
        const n = name === 'InlineCode' ? (ref.node.firstChild?.to ?? from + 1) - from : count
        mark(from, to, style)
        if (to - from > n * 2) {
          if (editing) {
            mark(from, from + n, 'syntax')
            mark(to - n, to, 'syntax')
          } else {
            mask(from, from + n)
            mask(to - n, to)
          }
        }
        if (name === 'InlineCode') return false
        return
      }
      switch (name) {
        case 'HeaderMark': {
          const prefix = state.sliceDoc(from, from + 1) === '#'
          const stop = to + (prefix && /\s/.test(state.sliceDoc(to, Math.min(to + 1, a.to))) ? 1 : 0)
          if (active(from, stop) || (a.to === to && a.from === from && prefix)) mark(from, to, 'syntax')
          else if (prefix) mask(from, stop)
          else if (from === a.from && from > 0 && !active(from - 1, to)) mask(from - 1, to)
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
          if (!editing && solo && to - from < 120_000) {
            result.push(
              Decoration.replace({
                block: true,
                inclusive: false,
                widget: new TableGrid(state.sliceDoc(from, to), from, path),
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
        case 'FencedCode':
        case 'CodeBlock':
        case 'HorizontalRule': {
          const complete =
            name !== 'FencedCode' || (a.number !== b.number && ref.node.lastChild?.name === 'CodeMark')
          if (!editing && complete && (solo || name === 'CodeBlock') && to - from < 120_000) {
            show(name === 'CodeBlock' ? a.from : from, to, true)
          } else {
            for (
              let i = Math.max(a.number, doc.lineAt(Math.min(doc.length, span.from)).number);
              i <= b.number && doc.line(i).from <= span.to;
              i++
            ) {
              const at = doc.line(i).from
              addLine(at, 'raw')
              if (name === 'FencedCode' && (i === a.number || (complete && i === b.number)))
                addLine(at, 'fence')
            }
          }
          return false
        }
        case 'Image':
        case 'InlineFormula':
        case 'Emoji':
        case 'Link':
        case 'URL':
        case 'Autolink': {
          const text = state.sliceDoc(from, to)
          if (name === 'Link' && /^\[toc\]$/i.test(text) && solo) {
            if (!editing) show(from, to, true, doc.toString())
            return false
          }
          if (name === 'Link' && !ref.node.getChild('URL')) return false
          const block = solo && (name === 'Image' || (name === 'InlineFormula' && /^(\$\$|\\\[)/.test(text)))
          if (!editing && (a.number === b.number || block)) show(from, to, block)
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
  return [
    windowBand,
    trackViewport,
    StateField.define<DecorationSet>({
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
    }),
  ]
}
