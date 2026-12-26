import {
  autocompletion,
  acceptCompletion,
  closeCompletion,
  moveCompletionSelection,
  type CompletionContext,
  type Completion,
} from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { EditorView, keymap } from '@codemirror/view'
import { prefs } from './config'
import { headings } from './render'
import emoji from 'markdown-it-emoji/lib/data/full.mjs'
import { languages } from '@codemirror/language-data'

const symbols: Completion[] = Object.entries(emoji).map(([name, value]) => ({
  label: name,
  displayLabel: value + '  :' + name + ':',
  apply: name + ':',
  type: 'text',
}))
const fences: Completion[] = [
  ...new Set([
    'mermaid',
    'rust',
    'python',
    'javascript',
    'typescript',
    'json',
    'bash',
    'html',
    'css',
    'java',
    'cpp',
    'sql',
    'go',
    'yaml',
    'powershell',
    'csharp',
    'markdown',
    ...languages.map((l) => l.alias[0] || l.name.toLowerCase()).filter((name) => /^[\w#+-]+$/.test(name)),
  ]),
].map((label) => ({ label, type: 'type' }))
function hints(ctx: CompletionContext) {
  if (!prefs.suggestions || ctx.view?.composing || !ctx.state.selection.main.empty) return null
  const lang = ctx.matchBefore(/^(?:`{3,}|~{3,})[\w#+-]+$/)
  if (lang) {
    const prefix = lang.text.match(/^(?:`+|~+)/)![0]
    return { from: lang.from + prefix.length, options: fences, validFor: /^[\w#+-]*$/ }
  }
  const match = ctx.matchBefore(/(?:^|[^\w:]):[a-zA-Z0-9_+-]{2,}$/)
  const link = ctx.matchBefore(/\]\(#[^\s)]*$/)
  if (!link && !match) return null
  for (let n = syntaxTree(ctx.state).resolveInner(ctx.pos, -1); n; n = n.parent!) {
    if (/^(FencedCode|CodeBlock|InlineCode|InlineFormula|BlockMath)$/.test(n.name)) return null
  }
  if (link) {
    const choices = headings(ctx.state.doc.toString()).map(({ id, text, level }) => ({
      label: id,
      detail: '#'.repeat(level) + ' ' + text,
      apply: id + (ctx.state.sliceDoc(ctx.pos, ctx.pos + 1) === ')' ? '' : ')'),
    }))
    return { from: link.from + 3, options: choices }
  }
  if (match && ctx.state.sliceDoc(ctx.pos, ctx.pos + 1) !== ':') {
    return { from: match.from + match.text.indexOf(':') + 1, options: symbols, validFor: /^[\w+-]+$/ }
  }
  return null
}
export const writingHints = [
  autocompletion({
    override: [hints],
    activateOnTypingDelay: 90,
    interactionDelay: 0,
    defaultKeymap: false,
    icons: false,
    maxRenderedOptions: 8,
  }),
  keymap.of([
    { key: 'Escape', run: closeCompletion },
    { key: 'ArrowDown', run: moveCompletionSelection(true) },
    { key: 'ArrowUp', run: moveCompletionSelection(false) },
    { key: 'Tab', run: (view) => !view.compositionStarted && acceptCompletion(view) },
    {
      key: 'Enter',
      run(view) {
        // Enter after a language should start writing code immediately.
        if (/^\s*(?:`{3,}|~{3,})/.test(view.state.doc.lineAt(view.state.selection.main.head).text))
          return false
        return !view.compositionStarted && acceptCompletion(view)
      },
    },
  ]),
]
const pending = new WeakSet<EditorView>()
export function centerCaret(view: EditorView, force = false) {
  if (pending.has(view) || (!prefs.typewriter && !force)) return
  pending.add(view)
  requestAnimationFrame(() => {
    pending.delete(view)
    if (!view.dom.isConnected || !view.dom.offsetHeight || (!prefs.typewriter && !force) || view.composing)
      return
    view.dispatch({
      effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center', x: 'nearest' }),
    })
  })
}
export const followCaret = EditorView.updateListener.of((update) => {
  if (!prefs.typewriter || !update.view.hasFocus || !update.state.selection.main.empty) return
  if (
    update.docChanged ||
    (update.selectionSet &&
      (prefs.followClick || !update.transactions.some((t) => t.isUserEvent('select.pointer'))))
  )
    centerCaret(update.view)
})
