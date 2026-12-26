import { redo, selectAll, undo } from '@codemirror/commands'
import { openSearchPanel, closeSearchPanel } from '@codemirror/search'
import type { EditorView, KeyBinding } from '@codemirror/view'
import { codeCommand, defaultLanguage, selectCode, fenceAt, assignDefault } from './code-tools'
import { prefs } from './config'
import { codeDelimiter } from './interchange'
import { tableFromSelection } from './editor-table'
import { toast } from './ui'
import { paragraphKeys } from './writing-input'
import { textCommand, wrap, styles } from './writing-format'
export { writingInput } from './writing-input'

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
        ? (prefs.repeatOne ? 1 : i - start.number + 1) + '. '
        : name === 'ul'
          ? prefs.bullet + ' '
          : name === 'task'
            ? prefs.bullet + ' [ ] '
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
  let body: string,
    offset: number,
    languageAt = -1
  switch (name) {
    case 'rule':
      body = selection + (selection ? '\n\n' : '') + '---'
      offset = body.length + suffix.length
      break
    case 'table': {
      if (selection.includes('\t') || selection.includes('\n')) {
        body = tableFromSelection(selection)
        if (!body) return toast('未找到可转换的表格内容。')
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
      const fence = name === 'math' ? '$$' : codeDelimiter(selection)
      const title = fence + (name === 'mermaid' ? 'mermaid' : '')
      if (name === 'fence') languageAt = from + prefix.length + title.length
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
  if (languageAt >= 0) assignDefault(view, defaultLanguage('menu'), languageAt)
}

function openReplace(view: EditorView) {
  openSearchPanel(view)
  view.dom.querySelector<HTMLInputElement>('.cm-search [name=replace]')?.select()
  return true
}

export const writingKeys: KeyBinding[] = [
  { key: 'Mod-h', run: openReplace, scope: 'editor search-panel' },
  ...paragraphKeys,
]

export function command(view: EditorView, name: string) {
  if (codeCommand(view, name)) return
  if (name === 'selectAll' && selectCode(view)) return
  if (name === 'fence' && view.dom.classList.contains('if-live')) {
    const block = fenceAt(view.state)
    const range = view.state.selection.main
    if (block && range.from >= block.open.from && range.to <= block.close.to) {
      codeCommand(view, 'unwrapCode')
      return
    }
  }
  if (
    (name === 'find' || name === 'replace') &&
    view.dom.querySelector('.cm-search input[name=' + (name === 'find' ? 'search' : 'replace') + ']') ===
      document.activeElement
  ) {
    closeSearchPanel(view)
    view.focus()
    return
  }
  if (name === 'find') return void openSearchPanel(view)
  if (name === 'replace') return void openReplace(view)
  if (name === 'undo') undo(view)
  else if (name === 'redo') redo(view)
  else if (name === 'selectAll') selectAll(view)
  else if (Object.hasOwn(styles, name)) wrap(view, styles[name])
  else if (/^(?:h[1-6]|paragraph|quote|ul|ol|task)$/.test(name)) styleLines(view, name)
  else if (/^(?:fence|math|mermaid|rule|table)$/.test(name)) addBlock(view, name)
  else textCommand(view, name)
  view.focus()
}
