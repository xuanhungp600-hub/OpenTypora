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
import { languages } from '@codemirror/language-data'
import {
  syntaxHighlighting,
  HighlightStyle,
  indentUnit,
  bracketMatching,
  foldGutter,
  foldKeymap,
} from '@codemirror/language'
import { search, searchKeymap } from '@codemirror/search'
import { tags as t } from '@lezer/highlight'
import { command, writingInput, writingKeys } from './editor-actions'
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

export class Writer {
  readonly view: EditorView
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
      writingHints,
      writingInput,
      keymap.of([{ key: 'Enter', run: tableEnter }]),
    ]
    this.view = new EditorView({
      parent,
      doc: text,
      extensions: [
        EditorView.editorAttributes.of({ class: 'ink-writer' }),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          'aria-label': 'Markdown 编辑器',
          autocapitalize: 'off',
        }),
        EditorState.phrases.of(phrases),
        EditorView.lineWrapping,
        EditorState.tabSize.of(4),
        indentUnit.of('  '),
        markdown({
          base: markdownLanguage,
          extensions: extraSyntax,
          codeLanguages: languages,
          addKeymap: false,
          completeHTMLTags: false,
        }),
        history(),
        search({ top: true }),
        syntaxHighlighting(colors),
        this.mode.of(this.preview),
        followCaret,
        keymap.of([...writingKeys, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
        placeholder('开始写作…'),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChange(update.state.doc.toString())
          if (update.selectionSet || update.docChanged) onCursor()
        }),
      ],
    })
  }

  setSource(enabled: boolean) {
    if (enabled === this.source) return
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
    this.view.destroy()
  }
}
