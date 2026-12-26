import { EditorSelection } from '@codemirror/state'
import { indentWithTab, redo, selectAll, undo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import type { EditorView, KeyBinding } from '@codemirror/view'

const inline: Record<string, string> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  code: '`',
  highlight: '==',
  sub: '~',
  sup: '^',
  inlineMath: '$',
}

function wrap(view: EditorView, token: string) {
  const { state } = view
  const edit = state.changeByRange((range) => {
    const { from, to } = range
    const content = state.sliceDoc(from, to)
    const width = token.length
    if (
      from >= width &&
      state.sliceDoc(from - width, from) === token &&
      state.sliceDoc(to, to + width) === token
    ) {
      return {
        changes: [
          { from: from - width, to: from },
          { from: to, to: to + width },
        ],
        range: EditorSelection.range(from - width, to - width),
      }
    }
    if (content.startsWith(token) && content.endsWith(token) && content.length >= 2 * width) {
      return {
        changes: { from, to, insert: content.slice(width, -width) },
        range: EditorSelection.range(from, to - 2 * width),
      }
    }
    return {
      changes: { from, to, insert: token + content + token },
      range: EditorSelection.range(from + width, to + width),
    }
  })
  view.dispatch({ ...edit, scrollIntoView: true, userEvent: 'input.format' })
}

function styleLines(view: EditorView, name: string) {
  const { doc, selection } = view.state
  const { from, to } = selection.main
  const start = doc.lineAt(from)
  const end = doc.lineAt(from !== to && doc.lineAt(to).from === to ? to - 1 : to)
  const heading = /^h[1-6]$/.test(name)
  const headingPrefix = heading ? '#'.repeat(Number(name[1])) + ' ' : ''
  const before = /^(\s*)(#{1,6}\s+|>\s?|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/
  const changes = []
  let cursor = from
  for (let i = start.number; i <= end.number; i++) {
    const line = doc.line(i)
    const [, indent, current = ''] = line.text.match(before)!
    const list =
      name === 'ol'
        ? i - start.number + 1 + '. '
        : name === 'ul'
          ? '- '
          : name === 'task'
            ? '- [ ] '
            : name === 'quote'
              ? '> '
              : headingPrefix
    const matches =
      name === 'task'
        ? /\[[ xX]\]/.test(current)
        : name === 'ol'
          ? /^\d+[.)]/.test(current)
          : name === 'ul'
            ? /^[-+*]\s+$/.test(current)
            : current === list
    const prefix = matches ? '' : list
    const at = line.from + indent.length
    changes.push({ from: at, to: at + current.length, insert: prefix })
    if (i === start.number && from <= at + current.length) cursor = at + prefix.length
    else if (i === start.number) cursor = from + prefix.length - current.length
  }
  const changeset = view.state.changes(changes)
  view.dispatch({
    changes: changeset,
    scrollIntoView: true,
    userEvent: 'input.format',
    selection: from === to ? { anchor: cursor } : { anchor: start.from, head: changeset.mapPos(end.to, 1) },
  })
}

function addBlock(view: EditorView, name: string) {
  const { state } = view
  const { from, to } = state.selection.main
  const selection = state.sliceDoc(from, to)
  const before = state.sliceDoc(Math.max(0, from - 2), from)
  const after = state.sliceDoc(to, Math.min(to + 2, state.doc.length))
  const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const suffix = !after || !after.startsWith('\n') ? '\n\n' : after.startsWith('\n\n') ? '' : '\n'
  let body: string, offset: number
  switch (name) {
    case 'rule':
      body = selection + (selection ? '\n\n' : '') + '---'
      offset = body.length + suffix.length
      break
    case 'table': {
      if (selection.includes('\t') || selection.includes('\n')) {
        const rows = selection
          .trimEnd()
          .split('\n')
          .map((row) => row.split('\t'))
        const columns = Math.max(1, ...rows.map((row) => row.length))
        rows.splice(1, 0, Array(columns).fill('---'))
        body = rows
          .map(
            (row) =>
              '| ' +
              Array.from({ length: columns }, (_, i) => (row[i] || '').replace(/\|/g, '\\|')).join(' | ') +
              ' |',
          )
          .join('\n')
      } else {
        body =
          '| ' +
          (selection.replace(/\|/g, '\\|') || '名称') +
          ' | 说明 | 备注 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
      }
      offset = body.length + suffix.length
      break
    }
    default: {
      const fence =
        name === 'math'
          ? '$$'
          : '`'.repeat(Math.max(3, ...Array.from(selection.matchAll(/`+/g), (m) => m[0].length + 1)))
      const title = fence + (name === 'mermaid' ? 'mermaid' : '')
      const content = selection || (name === 'mermaid' ? 'flowchart LR\n    A[开始] --> B[完成]' : '')
      body = title + '\n' + content + '\n' + fence
      offset = title.length + 1 + content.length
      break
    }
  }
  view.dispatch({
    changes: { from, to, insert: prefix + body + suffix },
    selection: { anchor: from + prefix.length + offset },
    scrollIntoView: true,
    userEvent: 'input.format',
  })
}

function smartEnter(view: EditorView) {
  if (view.composing) return false
  const { doc, selection } = view.state
  const { head, empty } = selection.main
  const line = doc.lineAt(head)
  if (!empty || line.to !== head || selection.ranges.length > 1) return false
  const fence = line.text.match(/^(\s*)(`{3,}|~{3,}|\$\$)[^\s]*\s*$/)
  if (!fence) return false
  const node = syntaxTree(view.state).resolveInner(line.from + fence[1].length + 1)
  const block = node.name === 'CodeMark' ? node.parent : node
  if (block && (block.name === 'FencedCode' || block.name === 'BlockMath') && block.from < line.from)
    return false
  if (line.number < doc.lines && doc.line(line.number + 1).text.trim()) return false
  const indent = fence[1]
  const insert = '\n' + indent + '\n' + indent + fence[2] + (line.number === doc.lines ? '\n' : '')
  view.dispatch({
    changes: { from: head, insert },
    selection: { anchor: head + indent.length + 1 },
    userEvent: 'input.type',
    scrollIntoView: true,
  })
  return true
}

function openReplace(view: EditorView) {
  openSearchPanel(view)
  view.dom.querySelector<HTMLInputElement>('.cm-search [name=replace]')?.select()
  return true
}

export const writingKeys: KeyBinding[] = [
  { key: 'Mod-h', run: openReplace, scope: 'editor search-panel' },
  { key: 'Enter', run: smartEnter },
  { key: 'Enter', run: insertNewlineContinueMarkupCommand({ nonTightLists: false }) },
  { key: 'Backspace', run: deleteMarkupBackward },
  {
    key: 'Shift-Enter',
    run(view) {
      if (view.composing) return false
      const node = syntaxTree(view.state).resolveInner(view.state.selection.main.head, -1)
      if (node.name === 'CodeText' || node.name === 'BlockMath') return false
      view.dispatch({ ...view.state.replaceSelection('  \n'), scrollIntoView: true, userEvent: 'input.type' })
      return true
    },
  },
  indentWithTab,
]

export function command(view: EditorView, name: string) {
  if (name === 'find') return void openSearchPanel(view)
  if (name === 'replace') return void openReplace(view)
  if (name === 'undo') undo(view)
  else if (name === 'redo') redo(view)
  else if (name === 'selectAll') selectAll(view)
  else if (Object.hasOwn(inline, name)) wrap(view, inline[name])
  else if (/^(?:h[1-6]|paragraph|quote|ul|ol|task)$/.test(name)) styleLines(view, name)
  else if (/^(?:fence|math|mermaid|rule|table)$/.test(name)) addBlock(view, name)
  view.focus()
}
