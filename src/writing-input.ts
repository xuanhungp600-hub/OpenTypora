import { EditorSelection, findClusterBreak, type EditorState, type Line } from '@codemirror/state'
import { EditorView, type KeyBinding } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { indentMore, indentLess, indentWithTab } from '@codemirror/commands'
import { insertNewlineContinueMarkupCommand, deleteMarkupBackward } from '@codemirror/lang-markdown'
import { defaultLanguage, fenceAt, insertInCode, rememberLanguage, assignDefault } from './code-tools'
import { prefs } from './config'

const continueList = insertNewlineContinueMarkupCommand({ nonTightLists: false })
const inWriting = (view: EditorView) =>
  view.dom.classList.contains('if-live') &&
  !view.compositionStarted &&
  !view.state.readOnly &&
  view.state.selection.ranges.length === 1

function change(
  view: EditorView,
  from: number,
  to: number,
  insert: string,
  anchor = from + insert.length,
  head = anchor,
  event = 'input.type',
) {
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor, head },
    userEvent: event,
    scrollIntoView: true,
  })
  return true
}

function go(view: EditorView, anchor: number) {
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: 'select' })
  return true
}

// Input handlers see committed text instead of keyboard layout dependent key codes.
// Don't synthesize punctuation while the system IME owns the marked text.
const pairs = new Map(
  '() [] {} 〖〗 〘〙 〚〛 “” ‘’ 「」 『』 《》 （） 【】 〈〉 〔〕 ［］ ｛｝ "" \'\''
    .split(' ')
    .map((pair) => [pair[0], pair[1]] as const),
)
const ends = new Set(pairs.values())
export const writingInput = EditorView.inputHandler.of((view, from, to, char) => {
  if (!inWriting(view)) return false
  const { state } = view
  const selected = state.selection.main
  if (selected.from !== from || selected.to !== to) return false
  if (
    /[`~]/.test(char) ||
    (state.doc.lineAt(from).from === from && /^(?:`{3,}|~{3,})/.test(state.doc.lineAt(from).text))
  ) {
    const b = fenceAt(state, from)
    if (b && insertInCode(view, b, from, to, char, false)) return true
  }
  if (char.length !== 1 || !(prefs.pairs || prefs.smartPairs || prefs.smartPunctuation)) return false
  const before = state.sliceDoc(Math.max(0, from - 1), from)
  const after = state.sliceDoc(to, Math.min(to + 1, state.doc.length))
  if (before === '\\') return false
  if (
    from === to &&
    (prefs.smartPunctuation || prefs.smartPairs) &&
    !fenceAt(state, from) &&
    !ancestor(state, from, /^(?:InlineCode|BlockMath|InlineFormula|Link|Image|CodeBlock)$/)
  ) {
    if (prefs.smartPunctuation && !/^\s*(?:`{3,}|~{3,})/.test(state.doc.lineAt(from).text)) {
      if (
        char === '-' &&
        before === '-' &&
        state.doc.lineAt(from).from < from - 1 &&
        /\S/.test(state.sliceDoc(from - 2, from - 1))
      )
        return change(view, from - 1, to, '—')
      if (char === '"' || char === "'") {
        const smart = char === '"' ? '“”' : '‘’'
        if (after === smart[1]) return go(view, to + 1)
        if (/[\p{L}\p{N}]/u.test(before)) return change(view, from, to, smart[1])
        return change(view, from, to, smart, from + 1)
      }
    }
    if (prefs.smartPairs && '*~`$^_'.includes(char)) {
      const line = state.doc.lineAt(from),
        prefix = line.text.slice(0, from - line.from)
      if (char === '`' && /^ {0,3}`{2,}$/.test(prefix)) return false
      if (after === char && before === char) {
        if (char === '`' && prefix.trim() === '`') return go(view, to + 1)
        if (char === '*' || char === '~' || char === '_') return change(view, from, to, char + char, from + 1)
        return go(view, to + 1)
      }
      if (after === char) return go(view, to + 1)
      if (!prefix.trim() && char !== '`' && char !== '$') return false
      if (!before || /\s|\p{P}/u.test(before)) return change(view, from, to, char + char, from + 1)
    }
  }
  if (!prefs.pairs) return false
  if (from === to && char === after && ends.has(char)) return go(view, to + 1)
  const close = pairs.get(char) ?? (from !== to && '*~`=$^_'.includes(char) ? char : undefined)
  if (!close) return false
  if (from === to) {
    if (char === close && /[\p{L}\p{N}_]/u.test(before)) return false
    if (after && !/[\s\p{P}\p{S}]/u.test(after)) return false
  }
  return change(view, from, to, char + state.sliceDoc(from, to) + close, from + 1, to + 1)
})

function deletePair(view: EditorView) {
  const { state } = view
  const { head } = state.selection.main
  if (!prefs.pairs || !head || head === state.doc.length) return false
  const a = state.sliceDoc(head - 1, head)
  if (pairs.get(a) !== state.sliceDoc(head, head + 1)) return false
  return change(view, head - 1, head + 1, '', head - 1, head - 1, 'delete.backward')
}

// Resolve the outer Markdown tree even in a fenced block with a mounted language.
export function ancestor(state: EditorState, pos: number, names: RegExp) {
  const tree = syntaxTree(state)
  for (const side of [-1, 1] as const) {
    for (let node: ReturnType<typeof tree.resolve> | null = tree.resolve(pos, side); node; node = node.parent)
      if (names.test(node.name)) return node
  }
  return null
}

const isFence = /^(?:FencedCode|CodeBlock|BlockMath|MathBlock)$/
const mathLine = /^[ \t]*(?:\$\$|\\\])[ \t]*$/
const fenceStart = /^([ \t]*)(`{3,}|~{3,}|\$\$|\\\[)(.*)$/
function blockAt(state: EditorState, line: Line) {
  const { doc } = state
  const node = ancestor(state, line.from, isFence) ?? ancestor(state, line.to, isFence)
  if (node) {
    const start = doc.lineAt(node.from)
    const end = doc.lineAt(node.to)
    const closed =
      node.name === 'FencedCode'
        ? node.lastChild?.name === 'CodeMark' && end.number !== start.number
        : node.name === 'CodeBlock' || (mathLine.test(end.text) && end.number !== start.number)
    return { start, end, closed }
  }
  return null
}

function exitBlock(view: EditorView, end: Line) {
  const { doc } = view.state
  const width = prefs.paragraphs ? 2 : 1
  const following =
    view.state.sliceDoc(end.to, Math.min(doc.length, end.to + width)).match(/^\n*/)?.[0].length ?? 0
  if (following === width) return go(view, end.to + width)
  if (end.number < doc.lines && doc.line(end.number + 1).length && following === 1)
    return go(view, end.to + 1)
  return change(view, end.to + following, end.to + following, '\n'.repeat(width - following))
}

function exitFence(view: EditorView) {
  if (!inWriting(view)) return false
  const { state } = view
  const block = blockAt(state, state.doc.lineAt(state.selection.main.head))
  return block?.closed ? exitBlock(view, block.end) : false
}

const listPrefix = /^([ \t]*(?:>[ \t]*)*)([-*+]|\d{1,9}[.)])([ \t]+)(?:\[[ xX]\][ \t]+)?/
const quotePrefix = /^([ \t]*(?:>[ \t]*)*)>[ \t]*$/
function enter(view: EditorView) {
  if (!inWriting(view)) return false
  const { state } = view,
    { doc } = state
  const { from, to, empty } = state.selection.main
  const line = doc.lineAt(from)
  const block = blockAt(state, line)
  if (
    empty &&
    from === line.from &&
    block?.closed &&
    block.start.number + 1 === line.number &&
    block.end.number === line.number &&
    fenceAt(state, from)
  )
    return change(view, from, to, '\n', from)
  const opening = empty && from === line.to && fenceStart.exec(line.text)
  if (
    opening &&
    (!block || (block.start.number === line.number && !block.closed)) &&
    (!['$$', '\\['].includes(opening[2]) || !opening[3].trim())
  ) {
    const [, indent, fence] = opening
    const next = line.number < doc.lines ? doc.line(line.number + 1) : null
    if (!next?.text.trim()) {
      const tail = '\n' + indent + (fence === '\\[' ? '\\]' : fence) + (next ? '' : '\n')
      const lang = !opening[3].trim() && /^[`~]/.test(fence) ? defaultLanguage('typed') : ''
      if (/^[`~]/.test(fence)) rememberLanguage(opening[3].trim().split(/\s+/)[0] || lang)
      change(view, from, to, '\n' + indent + tail, from + 1 + indent.length)
      assignDefault(view, lang, from)
      return true
    }
  }
  if (block) {
    if (
      block.closed &&
      from === block.end.to &&
      empty &&
      (fenceStart.test(line.text) || mathLine.test(line.text))
    )
      return exitBlock(view, block.end)
    return false
  }
  if (ancestor(state, from, /^(?:Table|TableCell|HTMLBlock|CommentBlock|ProcessingInstructionBlock)$/))
    return false
  const item = listPrefix.exec(line.text)
  const quote = quotePrefix.exec(line.text)
  if (empty && from === line.to) {
    // At the end of an item keep the caret on the new line even when
    // CodeMirror has not measured the previous edit yet.
    if (item && item[0] !== line.text) {
      const [, margin, marker, space] = item
      const next = marker.replace(/^\d+/, (n) => (prefs.repeatOne ? '1' : String(Number(n) + 1)))
      const task = /\[[ xX]\]\s+$/.test(item[0]) ? '[ ] ' : ''
      return change(view, from, to, '\n' + margin + next + space + task)
    }
    if (item && /^[ 	]+$/.test(item[1])) return indent(view, false)
    // A blank marker ends the innermost level.  Keep the outer quote intact.
    const list = ancestor(state, from, /^ListItem$/)
    const nested = list?.parent?.parent?.name === 'ListItem'
    if (quote || (item && item[0] === line.text && !nested)) {
      const outer = (quote || item)![1]
      const separate = prefs.paragraphs && line.number > 1 && doc.line(line.number - 1).text.trim()
      return change(view, line.from, from, outer.includes('>') ? outer : separate ? '\n' : '')
    }
  }
  if (empty && continueList(view)) return true
  if (!prefs.paragraphs) return false
  // Preserve a normal line break when editing front matter and raw table rows.
  if (/^\s*\|.*\|\s*$/.test(line.text)) return false
  if (
    line.from < 8192 &&
    doc.line(1).text.trim() === '---' &&
    line.number > 1 &&
    !/\n(?:---|\.\.\.)[ \t]*\n/.test(state.sliceDoc(0, line.from))
  )
    return false
  return change(view, from, to, '\n\n')
}

function softBreak(view: EditorView) {
  if (!inWriting(view)) return false
  const { from, to } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  if (blockAt(view.state, line)) return false
  const prefix = line.text.slice(0, from - line.from)
  const quote = prefix.match(/^\s*(?:>[ \t]*)+/)?.[0] ?? ''
  const item = listPrefix.exec(prefix)
  const pad = item ? ' '.repeat(item[1].length + item[2].length + item[3].length - quote.length) : ''
  const spaces = prefix.trim() ? ' '.repeat(Math.max(0, 2 - (prefix.match(/ +$/)?.[0].length ?? 0))) : ''
  return change(view, from, to, spaces + '\n' + quote + pad)
}

function gap(view: EditorView, forward: boolean, vertical = false) {
  if (!prefs.paragraphs || !inWriting(view)) return null
  const { state } = view,
    { doc } = state
  const { head, empty } = state.selection.main
  if (!empty) return null
  const line = doc.lineAt(head)
  const start = forward ? line.number : line.number - 2
  if (
    (!vertical && head !== (forward ? line.to : line.from)) ||
    start < 1 ||
    start + 2 > doc.lines ||
    doc.line(start + 1).length
  )
    return null
  if (blockAt(state, line) && !fenceStart.test(line.text)) return null
  return { from: doc.line(start).to, to: doc.line(start + 2).from }
}

// At the boundary of a rendered span, the nearest visible character is inside
// both delimiters. Keep the pair intact until the last grapheme is deleted.
function eraseSpan(view: EditorView, forward: boolean) {
  const { state } = view,
    { head } = state.selection.main
  const tree = syntaxTree(state)
  const widths: Record<string, number> = {
    StrongEmphasis: 2,
    Emphasis: 1,
    Strikethrough: 2,
    TextMark: 2,
    Subscript: 1,
    Superscript: 1,
    Underline: 3,
    InlineCode: 1,
  }
  for (
    let node: ReturnType<typeof tree.resolve> | null = tree.resolve(head, forward ? 1 : -1);
    node;
    node = node.parent
  ) {
    if (!Object.hasOwn(widths, node.name) || head !== (forward ? node.from : node.to)) continue
    const width =
      node.name === 'InlineCode' && node.firstChild ? node.firstChild.to - node.from : widths[node.name]
    const a = node.from + width,
      b = node.to - (node.name === 'Underline' ? 4 : width)
    if (a >= b || state.doc.lineAt(a).number !== state.doc.lineAt(b).number) return false
    const body = state.sliceDoc(a, b)
    const stop = findClusterBreak(body, forward ? 0 : body.length, forward)
    const event = forward ? 'delete.forward' : 'delete.backward'
    if (stop === (forward ? body.length : 0))
      return change(view, node.from, node.to, '', node.from, node.from, event)
    const left = forward ? a : a + stop
    if (/[*_~`^$<>=\[\]()]/.test(body[forward ? 0 : body.length - 1])) return go(view, forward ? a : b)
    return change(view, left, forward ? a + stop : b, '', left, left, event)
  }
  return false
}

function erase(view: EditorView, forward: boolean) {
  if (!inWriting(view) || !view.state.selection.main.empty) return false
  if (!forward && deletePair(view)) return true
  if (eraseSpan(view, forward)) return true
  const { state } = view,
    { doc } = state
  const { head } = state.selection.main
  const line = doc.lineAt(head)
  if (!forward && head > line.from && !blockAt(state, line)) {
    const before = line.text.slice(0, head - line.from)
    if (/^(?:#{1,6} |> ?)$/.test(before))
      return change(view, line.from, head, '', line.from, line.from, 'delete.backward')
    if (listPrefix.exec(before)?.[0] === before) {
      const keep = before.match(/^\s*(?:>[ \t]*)+/)?.[0] ?? ''
      if (before.slice(keep.length).startsWith(' ')) return indent(view, false)
      const pos = line.from + keep.length
      return change(view, pos, head, '', pos, pos, 'delete.backward')
    }
    if (deleteMarkupBackward(view)) return true
  }
  const range = gap(view, forward)
  if (!range) return false
  const { from, to } = range
  return change(view, from, to, '', from, from, forward ? 'delete.forward' : 'delete.backward')
}

function arrow(view: EditorView, forward: boolean, vertical: boolean) {
  const range = gap(view, forward, vertical)
  if (!range) return false
  if (!vertical) return go(view, forward ? range.to : range.from)
  const first = view.moveVertically(view.state.selection.main, forward)
  if (first.head !== range.from + 1) return false
  const target = view.moveVertically(first, forward)
  view.dispatch({ selection: EditorSelection.create([target]), scrollIntoView: true, userEvent: 'select' })
  return true
}

export function indent(view: EditorView, more: boolean) {
  const { state } = view
  const start = state.doc.lineAt(state.selection.main.from)
  const end = state.doc.lineAt(state.selection.main.to)
  const item = listPrefix.exec(start.text)
  if (item && start.number === end.number && !blockAt(state, start)) {
    const prefix = item[1]
    const quoted = prefix.includes('>') ? prefix.lastIndexOf('>') + 1 : 0
    const at = start.from + quoted + (quoted && prefix[quoted] === ' ' ? 1 : 0)
    // Use the parent's Markdown content column (three spaces after "1. ").
    const previous = start.number > 1 ? listPrefix.exec(state.doc.line(start.number - 1).text) : null
    let width = prefs.alignList && previous ? previous[2].length + previous[3].length : prefs.listIndent
    if (!more) {
      for (let n = start.number - 1; n > 0; n--) {
        const parent = listPrefix.exec(state.doc.line(n).text)
        if (!parent) break
        if (parent[1].length < prefix.length && prefix.startsWith(parent[1])) {
          width = prefix.length - parent[1].length
          break
        }
      }
    }
    const available = start.from + prefix.length - at
    if (!more && !available) return false
    const change = more
      ? { from: at, insert: ' '.repeat(width) }
      : { from: at, to: at + Math.min(width, available) }
    view.dispatch({ changes: change, scrollIntoView: true, userEvent: 'input.indent' })
    return true
  }
  return (more ? indentMore : indentLess)(view)
}

export const paragraphKeys: KeyBinding[] = [
  {
    key: 'End',
    run: (view) => {
      if (!inWriting(view)) return false
      const { head, empty } = view.state.selection.main
      const line = view.state.doc.lineAt(head)
      return empty && !!listPrefix.exec(line.text) && (head === line.to || go(view, line.to))
    },
  },
  { key: 'Enter', run: enter },
  { key: 'Shift-Enter', run: softBreak },
  { key: 'Mod-Enter', run: exitFence },
  { key: 'Backspace', run: (view) => erase(view, false) },
  { key: 'Delete', run: (view) => erase(view, true) },
  { key: 'ArrowLeft', run: (view) => arrow(view, false, false) },
  { key: 'ArrowRight', run: (view) => arrow(view, true, false) },
  { key: 'ArrowUp', run: (view) => arrow(view, false, true) },
  { key: 'ArrowDown', run: (view) => arrow(view, true, true) },
  {
    key: 'Tab',
    run: (view) => inWriting(view) && indent(view, true),
    shift: (view) => inWriting(view) && indent(view, false),
  },
  indentWithTab,
]
