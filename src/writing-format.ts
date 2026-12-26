import { EditorSelection, type EditorState, type SelectionRange, type ChangeSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { ancestor, indent } from './writing-input'

// Matched markers only. In particular, do not clear '*' used as literal text,
// strip the path from an image, or rewrite examples inside a code block.
const spans: Record<string, [string, string]> = {
  StrongEmphasis: ['**', '**'],
  Emphasis: ['*', '*'],
  Strikethrough: ['~~', '~~'],
  InlineCode: ['`', '`'],
  TextMark: ['==', '=='],
  Subscript: ['~', '~'],
  Superscript: ['^', '^'],
  Underline: ['<u>', '</u>'],
  InlineFormula: ['$', '$'],
}
const inlinePattern = new RegExp('^(' + Object.keys(spans).join('|') + ')$')
export const styles: Record<string, string> = {
  bold: 'StrongEmphasis',
  italic: 'Emphasis',
  strike: 'Strikethrough',
  code: 'InlineCode',
  highlight: 'TextMark',
  sub: 'Subscript',
  sup: 'Superscript',
  underline: 'Underline',
  inlineMath: 'InlineFormula',
}

function delimiters(state: EditorState, node: { name: string; from: number; to: number }) {
  const [defaultOpen, defaultClose] = spans[node.name]
  const start = state.sliceDoc(node.from, Math.min(node.to, node.from + 32))
  const code = node.name === 'InlineCode' && start.match(/^`+/)
  const width = code ? code[0].length : defaultOpen.length
  const end = node.name === 'InlineFormula' && /^(?:\$\$|\\[(\[])/.test(start) ? 2 : defaultClose.length
  return {
    from: node.from + (end === 2 && node.name === 'InlineFormula' ? 2 : width),
    to: node.to - (code ? width : end),
  }
}

export function wrap(view: EditorView, style: string) {
  const { state } = view
  const edit = state.changeByRange((range) => {
    const { from, to } = range
    const content = state.sliceDoc(from, to)
    let [open, close] = spans[style]
    const node = ancestor(state, from, new RegExp('^' + style + '$'))
    if (node && to <= node.to) {
      const inner = delimiters(state, node)
      if (range.empty && from >= inner.from && from <= inner.to)
        return { range: EditorSelection.cursor(node.to) }
      if (
        !range.empty &&
        ((from === inner.from && to === inner.to) || (from === node.from && to === node.to))
      ) {
        const text = state.sliceDoc(inner.from, inner.to)
        return {
          changes: { from: node.from, to: node.to, insert: text },
          range: EditorSelection.range(node.from, node.from + text.length),
        }
      }
    }
    if (
      from >= open.length &&
      state.sliceDoc(from - open.length, from) === open &&
      state.sliceDoc(to, Math.min(state.doc.length, to + close.length)) === close
    ) {
      return {
        changes: [
          { from: from - open.length, to: from },
          { from: to, to: to + close.length },
        ],
        range: EditorSelection.range(from - open.length, to - open.length),
      }
    }
    if (content.startsWith(open) && content.endsWith(close) && content.length >= open.length + close.length) {
      return {
        changes: { from, to, insert: content.slice(open.length, -close.length) },
        range: EditorSelection.range(from, to - close.length - open.length),
      }
    }
    if (style === 'InlineCode' && content.includes('`')) {
      const longest = Array.from(content.matchAll(/`+/g)).reduce((m, n) => Math.max(m, n[0].length), 0)
      open = '`'.repeat(longest + 1)
      close = open
      if (content.startsWith('`') || content.endsWith('`')) {
        open += ' '
        close = ' ' + close
      }
    }
    return {
      changes: { from, to, insert: open + content + close },
      range: EditorSelection.range(from + open.length, to + open.length),
    }
  })
  view.dispatch({ ...edit, scrollIntoView: true, userEvent: 'input.format' })
}

const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })
function word(state: EditorState, pos: number) {
  const line = state.doc.lineAt(pos)
  if (!line.length) return null
  const segments = segmenter.segment(line.text)
  const at = pos - line.from
  let part = segments.containing(at)
  if (!part?.isWordLike && at > 0) {
    const before = segments.containing(at - 1)
    if (before?.isWordLike || !part) part = before
  }
  if (!part) return null
  const start = line.from + part.index
  return EditorSelection.range(start, start + part.segment.length)
}

function scope(state: EditorState, range: SelectionRange) {
  const node = ancestor(state, range.from, inlinePattern)
  if (node && range.to <= node.to) {
    const inner = delimiters(state, node)
    if (range.from !== inner.from || range.to !== inner.to) return EditorSelection.range(inner.from, inner.to)
    return EditorSelection.range(node.from, node.to)
  }
  const line = state.doc.lineAt(range.head)
  return EditorSelection.range(line.from, line.to)
}

function clear(view: EditorView) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const here = ancestor(state, from, inlinePattern)
  const line = state.doc.lineAt(from)
  const start = empty ? (here?.from ?? line.from) : from
  const end = empty ? (here?.to ?? line.to) : to
  const edits: { from: number; to: number }[] = []
  syntaxTree(state).iterate({
    from: start,
    to: end,
    enter(ref) {
      if (ref.name === 'FencedCode' || ref.name === 'CodeBlock' || ref.name === 'Image') return false
      if (!inlinePattern.test(ref.name) || ref.name === 'InlineFormula') return
      const inner = delimiters(state, ref)
      if (inner.from < start || inner.to > end || inner.from > inner.to) return
      edits.push({ from: ref.from, to: inner.from }, { from: inner.to, to: ref.to })
    },
  })
  if (edits.length)
    view.dispatch({
      changes: edits.sort((a, b) => a.from - b.from),
      userEvent: 'input.format',
      scrollIntoView: true,
    })
}

function transformLines(view: EditorView, name: string) {
  const { state } = view,
    { doc } = state
  const { from, to } = state.selection.main
  const start = doc.lineAt(from)
  const end = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to)
  const changes: ChangeSpec[] = []
  for (let i = start.number; i <= end.number; i++) {
    const line = doc.line(i)
    if (!line.text.trim() && start.number !== end.number) continue
    if (ancestor(state, line.from, /^(?:FencedCode|BlockMath|Table)$/)) continue
    const indent = line.text.match(/^[ \t]*(?:>[ \t]*)*/)?.[0] ?? ''
    const rest = line.text.slice(indent.length)
    const at = line.from + indent.length
    if (name === 'toggleTask') {
      const list = rest.match(/^(?:[-*+]|\d+[.)])[ \t]+/)?.[0] ?? ''
      const task = rest.slice(list.length).match(/^\[([xX ])\](?:\s|$)/)
      const mark = at + list.length
      if (task) changes.push({ from: mark + 1, to: mark + 2, insert: task[1] === ' ' ? 'x' : ' ' })
      else changes.push({ from: mark, insert: (list ? '' : '- ') + '[ ] ' })
    } else {
      const heading = rest.match(/^(#{1,6})(?:[ \t]+|$)/)
      const level = heading?.[1].length ?? 0
      const next = name === 'headingUp' ? Math.min(6, level + 1) : Math.max(0, level - 1)
      if (next !== level)
        changes.push({
          from: at,
          to: at + (heading?.[0].length ?? 0),
          insert: next ? '#'.repeat(next) + ' ' : '',
        })
    }
  }
  if (!changes.length) return
  const mapping = state.changes(changes)
  view.dispatch({
    changes: mapping,
    selection: { anchor: mapping.mapPos(from, 1), head: mapping.mapPos(to, 1) },
    scrollIntoView: true,
    userEvent: 'input.format',
  })
}

export function textCommand(view: EditorView, name: string) {
  const { state } = view
  const range = state.selection.main
  const line = state.doc.lineAt(range.head)
  let target: SelectionRange | null = null
  switch (name) {
    case 'clearFormat':
      return clear(view)
    case 'headingUp':
    case 'headingDown':
    case 'toggleTask':
      return transformLines(view, name)
    case 'indent':
    case 'outdent':
      return indent(view, name === 'indent')
    case 'jumpSelection':
      return view.dispatch({ effects: EditorView.scrollIntoView(range.head, { y: 'center' }) })
    case 'selectLine':
      target = EditorSelection.range(line.from, line.to)
      break
    case 'selectScope':
      target = scope(state, range)
      break
    case 'selectWord':
      target = word(state, range.head)
      break
    case 'deleteWord': {
      const drop = range.empty ? word(state, range.head) : range
      if (drop)
        view.dispatch({
          changes: { from: drop.from, to: drop.to },
          selection: { anchor: drop.from },
          scrollIntoView: true,
          userEvent: 'delete.selection',
        })
      return
    }
  }
  if (target)
    view.dispatch({ selection: EditorSelection.create([target]), scrollIntoView: true, userEvent: 'select' })
}
