import { Compartment, EditorState } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  placeholder,
  highlightActiveLine,
  highlightActiveLineGutter,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { codeParser } from './code-languages'
import {
  syntaxHighlighting,
  HighlightStyle,
  indentUnit,
  bracketMatching,
  foldGutter,
  foldKeymap,
} from '@codemirror/language'
import { closeCompletion } from '@codemirror/autocomplete'
import { search, searchKeymap, searchPanelOpen, getSearchQuery } from '@codemirror/search'
import { tags as t } from '@lezer/highlight'
import { command, writingInput, writingKeys } from './editor-actions'
import { codeKeys } from './code-tools'
import { prefs } from './config'
import { tableEnter } from './editor-table'
import { writingHints, followCaret } from './assist'
import { extraSyntax, live, redraw } from './editor-live'
import './editor.css'

const phrases = {
  Find: '查找',
  Replace: '替换为',
  next: '下一处',
  previous: '上一处',
  all: '全选匹配项',
  'match case': '区分大小写',
  regexp: '正则表达式',
  'by word': '全字匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转到行',
  go: '前往',
  'Fold line': '折叠行',
  'Unfold line': '展开行',
  'Folded lines': '已折叠的行',
  unfold: '展开',
  'current match': '当前匹配项',
  'on line': '所在行',
  'replaced $ matches': '替换 $ 处',
  'replaced match on line $': '已替换行 $ 内的匹配项',
}

const colors = HighlightStyle.define([
  { tag: [t.comment, t.meta, t.processingInstruction], color: 'var(--muted)' },
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.modifier, t.special(t.bool)],
    color: 'color-mix(in srgb, #cb479b 72%, var(--ink))',
  },
  { tag: [t.string, t.regexp, t.escape, t.inserted], color: 'var(--accent)' },
  {
    tag: [t.number, t.bool, t.null, t.atom, t.attributeName, t.deleted],
    color: 'color-mix(in srgb, #d17828 70%, var(--ink))',
  },
  {
    tag: [t.typeName, t.className, t.tagName, t.function(t.variableName), t.function(t.propertyName)],
    color: 'color-mix(in srgb, #428ff2 72%, var(--ink))',
  },
])
const markdownColors = HighlightStyle.define([
  { tag: t.heading, fontWeight: '700', color: 'var(--accent)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: [t.quote, t.contentSeparator], color: 'var(--muted)' },
])

// Keep the real search query, regex and whole-word behavior in CodeMirror.
const matchCounters = new WeakMap<EditorView, number>()
function countMatches(view: EditorView) {
  clearTimeout(matchCounters.get(view))
  if (!searchPanelOpen(view.state)) return
  matchCounters.set(
    view,
    window.setTimeout(() => {
      if (!view.dom.isConnected || !searchPanelOpen(view.state)) return
      const panel = view.dom.querySelector<HTMLElement>('.cm-search')
      if (!panel) return
      let count = panel.querySelector<HTMLElement>('.ink-results')
      if (!count) {
        count = document.createElement('output')
        count.className = 'ink-results'
        count.setAttribute('aria-live', 'polite')
        panel.querySelector('[name=search]')?.after(count)
      }
      const query = getSearchQuery(view.state)
      if (!query.search || !query.valid) {
        count.textContent = query.search ? '表达式无效' : ''
        return
      }
      if (view.state.doc.length > 2_000_000) {
        count.textContent = ''
        return
      }
      const cursor = query.getCursor(view.state),
        selection = view.state.selection.main
      const start = performance.now()
      let total = 0,
        index = 0,
        bounded = false
      for (let hit = cursor.next(); !hit.done; hit = cursor.next()) {
        total++
        if (hit.value.from === selection.from && hit.value.to === selection.to) index = total
        if (total >= 10000 || (total % 128 === 0 && performance.now() - start > 24)) {
          bounded = true
          break
        }
      }
      count.textContent = (index ? index + ' / ' : '') + total + (bounded ? '+' : '') + ' 处'
    }, 95),
  )
}
export class Writer {
  readonly view: EditorView
  private readonly options = new Compartment()
  private readonly syntax = new Compartment()
  private mathMode = [prefs.inlineMath, prefs.legacyMath].join('/')
  private markdownSyntax() {
    return markdown({
      base: markdownLanguage,
      extensions: extraSyntax,
      codeLanguages: codeParser,
      addKeymap: false,
      completeHTMLTags: false,
    })
  }
  private locked = false
  setLocked(locked: boolean) {
    if (this.locked === locked) return
    this.view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
    this.locked = locked
    this.refreshSettings()
  }
  private editorOptions() {
    return [
      EditorState.tabSize.of(prefs.codeIndent),
      this.source && !prefs.sourceWrap ? [] : EditorView.lineWrapping,
      EditorState.readOnly.of(this.locked),
      EditorView.editable.of(!this.locked),
      EditorState.changeFilter.of((tr) => !this.locked || !tr.docChanged || tr.isUserEvent('input.reload')),
      indentUnit.of(' '.repeat(prefs.listIndent)),
      EditorView.contentAttributes.of({
        spellcheck: String(prefs.spelling && !this.source),
        'aria-label': 'Markdown 编辑器',
        autocapitalize: 'off',
      }),
    ]
  }
  refreshSettings() {
    const mode = [prefs.inlineMath, prefs.legacyMath].join('/')
    const effects = [this.options.reconfigure(this.editorOptions()), redraw()]
    if (this.mathMode !== mode) {
      this.mathMode = mode
      effects.push(this.syntax.reconfigure(this.markdownSyntax()))
    }
    this.view.dispatch({ effects })
    this.view.requestMeasure()
  }
  private readonly mode = new Compartment()
  private readonly preview
  private source = false
  private path: string | null

  constructor(
    parent: HTMLElement,
    text: string,
    path: string | null,
    onChange: (text: string) => void,
    onCursor: () => void,
  ) {
    this.path = path
    this.preview = [
      live(() => this.path),
      EditorView.editorAttributes.of({ class: 'if-live' }),
      writingInput,
      keymap.of([{ key: 'Enter', run: tableEnter }]),
    ]
    this.view = new EditorView({
      parent,
      doc: text,
      extensions: [
        EditorView.editorAttributes.of({ class: 'ink-writer' }),
        this.options.of(this.editorOptions()),
        EditorState.phrases.of(phrases),
        this.syntax.of(this.markdownSyntax()),
        history(),
        search({ top: true }),
        syntaxHighlighting(colors),
        codeKeys,
        // Pending completion timers may outlive a compartment. Keep their
        // state mounted, and close/hide suggestions when switching modes.
        writingHints,
        this.mode.of(this.preview),
        followCaret,
        keymap.of([...writingKeys, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
        placeholder('开始写作…'),
        EditorView.updateListener.of((update) => {
          if (
            searchPanelOpen(update.state) &&
            (update.selectionSet ||
              update.docChanged ||
              !searchPanelOpen(update.startState) ||
              getSearchQuery(update.state) !== getSearchQuery(update.startState))
          )
            countMatches(update.view)
          if (update.docChanged) onChange(update.state.doc.toString())
          if (update.selectionSet || update.docChanged) onCursor()
        }),
      ],
    })
    // CodeMirror commits on keyup/change. Pasting with the mouse, speech input
    // and IME commits can change the text without a subsequent key release.
    const commitSearch = (event: Event) => {
      const field = event.target
      if (!(field instanceof HTMLInputElement) || (event as InputEvent).isComposing) return
      if (field.matches('.cm-search input[name=search],.cm-search input[name=replace]'))
        field.dispatchEvent(new Event('change'))
    }
    this.view.dom.addEventListener('input', commitSearch)
    this.view.dom.addEventListener('compositionend', commitSearch)
  }

  setSource(enabled: boolean) {
    if (enabled === this.source) return
    if (enabled) closeCompletion(this.view)
    this.source = enabled
    this.view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
    const source = [
      lineNumbers(),
      foldGutter(),
      bracketMatching(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      keymap.of(foldKeymap),
      syntaxHighlighting(markdownColors),
      EditorView.editorAttributes.of({ class: 'if-source' }),
    ]
    this.view.dispatch({
      effects: [
        this.options.reconfigure(this.editorOptions()),
        this.mode.reconfigure(enabled ? source : this.preview),
        EditorView.scrollIntoView(this.view.state.selection.main.head),
      ],
    })
  }

  setPath(path: string | null) {
    if (this.path === path) return
    this.path = path
    this.view.dispatch({ effects: redraw() })
  }

  command(name: string) {
    command(this.view, name)
  }
  focus() {
    this.view.focus()
  }
  destroy() {
    this.view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
    clearTimeout(matchCounters.get(this.view))
    this.view.destroy()
  }
}
