import { EditorState, EditorSelection, type ChangeSpec, type Line, Prec } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { syntaxTree, ensureSyntaxTree, indentUnit, indentRange } from '@codemirror/language'
import { EditorView, WidgetType, keymap, type KeyBinding } from '@codemirror/view'
import { languageChoices, languageName, syntaxFor, validLanguage } from './code-languages'
import { prefs, savePrefs } from './config'
import { $, esc, error, toast, popup, hidePopup, showPopup, icon } from './ui'

export interface CodeBlock {
  open: Line
  close: Line
  from: number
  to: number
  mark: string
  lang: string
  infoStart: number
}
export function codeBounds(state: EditorState, open: Line, close: Line): CodeBlock | null {
  const matched = /^( {0,3})(`{3,}|~{3,})([ \t]*)([^ \t]*)/.exec(open.text)
  if (!matched || open.number >= close.number) return null
  const [, pad, mark, spaces, lang] = matched
  if (!close.text.trim().startsWith(mark) || !/^(?:`+|~+)$/.test(close.text.trim())) return null
  return {
    open,
    close,
    mark,
    lang,
    from: open.to + 1,
    to: Math.max(open.to + 1, close.from - 1),
    infoStart: open.from + pad.length + mark.length + spaces.length,
  }
}
export function fenceAt(state: EditorState, pos = state.selection.main.head) {
  const tree = syntaxTree(state)
  for (const side of [-1, 1] as const) {
    for (
      let node: ReturnType<typeof tree.resolve> | null = tree.resolve(pos, side);
      node;
      node = node.parent
    ) {
      if (node.name !== 'FencedCode' || node.lastChild?.name !== 'CodeMark') continue
      return codeBounds(state, state.doc.lineAt(node.from), state.doc.lineAt(node.to))
    }
  }
  return null
}
// An inner closing fence must stay literal. Edit both outer marks together
// with the inserted text so undo cannot leave a half-expanded block behind.
export function insertInCode(
  view: EditorView,
  b: CodeBlock,
  from: number,
  to: number,
  text: string,
  paste: boolean,
) {
  const { state } = view
  if (state.readOnly || from < b.from || to > b.to) return false
  const emptyFence = b.close.number === b.open.number + 1
  const combined = emptyFence
    ? text
    : state.sliceDoc(state.doc.lineAt(from).from, from) + text + state.sliceDoc(to, state.doc.lineAt(to).to)
  const closing = b.mark[0] === '`' ? /^ {0,3}(`+)[ \t]*$/gm : /^ {0,3}(~+)[ \t]*$/gm
  let width = b.mark.length
  for (const match of combined.matchAll(closing)) width = Math.max(width, match[1].length + 1)
  const extra = width - b.mark.length
  if (!extra && !paste && !emptyFence) return false
  const changes: ChangeSpec[] = [{ from, to, insert: text + (emptyFence ? '\n' : '') }]
  if (extra) {
    const start = b.open.from + b.open.text.indexOf(b.mark)
    changes.unshift({ from: start, insert: b.mark[0].repeat(extra) })
    const tail = b.close.text.trim()
    // A closing marker may already be wider than the opening one.
    if (tail.length < width)
      changes.push({
        from: b.close.from + b.close.text.indexOf(tail),
        insert: b.mark[0].repeat(width - tail.length),
      })
  }
  view.dispatch({
    changes,
    selection: { anchor: from + extra + text.length },
    userEvent: paste ? 'input.paste' : 'input.type',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  })
  return true
}
export function defaultLanguage(mode: 'typed' | 'menu') {
  const value = ((prefs.codeUseLast && prefs.lastLanguage) || prefs.codeDefault).trim()
  return validLanguage(value) && (prefs.codeApply === 'both' || prefs.codeApply === mode) ? value : ''
}
export function rememberLanguage(lang: string) {
  lang = lang.trim()
  if (
    !lang ||
    !validLanguage(lang) ||
    prefs.lastLanguage === lang ||
    /^(?:flow(chart)?|sequence|mermaid|math|katex)$/.test(lang)
  )
    return
  prefs.lastLanguage = lang
  savePrefs()
}
const autoLang = new WeakMap<EditorView, { doc: EditorState['doc']; at: number; length: number }>()
export function assignDefault(view: EditorView, lang: string, at: number) {
  if (!lang) return
  view.dispatch({
    changes: { from: at, insert: lang },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.language',
  })
  autoLang.set(view, { doc: view.state.doc, at, length: lang.length })
}
function activeBody(view: EditorView, read = false) {
  const state = view.state
  if ((!read && state.readOnly) || view.compositionStarted || state.selection.ranges.length !== 1) return null
  const block = fenceAt(state),
    { from, to } = state.selection.main
  return block && block.close.number > block.open.number + 1 && from >= block.from && to <= block.to
    ? block
    : null
}
function focus(view: EditorView, pos: number, end = pos) {
  view.dispatch({ selection: { anchor: pos, head: end }, scrollIntoView: true, userEvent: 'select' })
  view.focus()
  return true
}
function replace(
  view: EditorView,
  from: number,
  to: number,
  insert: string,
  anchor = from + insert.length,
  event = 'input.type',
) {
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor },
    scrollIntoView: true,
    userEvent: event,
  })
  view.focus()
  return true
}
export function selectCode(view: EditorView) {
  const b = activeBody(view, true)
  if (!b || !view.dom.classList.contains('if-live')) return false
  const range = view.state.selection.main
  if (range.from === b.from && range.to === b.to) return false
  return focus(view, b.from, b.to)
}

function inside(view: EditorView, b: CodeBlock) {
  if (b.close.number === b.open.number + 1) return replace(view, b.from, b.from, '\n', b.from)
  return focus(view, b.to)
}
function leave(view: EditorView, b: CodeBlock, before = false) {
  const width = prefs.paragraphs ? 2 : 1
  const { doc } = view.state
  if (before) {
    if (b.open.number > 1 && doc.line(b.open.number - 1).length === 0) return focus(view, b.open.from - 1)
    return replace(view, b.open.from, b.open.from, '\n'.repeat(width), b.open.from)
  }
  const after = view.state.sliceDoc(b.close.to, Math.min(doc.length, b.close.to + width))
  if (after.startsWith('\n\n')) return focus(view, b.close.to + width)
  if (after.startsWith('\n') && after.length > 1) return focus(view, b.close.to + 1)
  const n = after.startsWith('\n') ? 1 : 0
  return replace(view, b.close.to + n, b.close.to + n, '\n'.repeat(width - n))
}
export function languagePicker(view: EditorView, b: CodeBlock, anchor?: HTMLElement) {
  const last = view.state
  const fromCard = !!anchor?.closest('.if-code-card')
  const start = anchor || view.dom.querySelector<HTMLElement>('.if-code-actions .ink-language') || view.dom
  showPopup(
    start,
    '<div class="ink-picker"><input aria-label="代码语言" autocomplete="off" spellcheck="false" placeholder="搜索或输入代码语言"><div role="listbox"></div></div>',
  )
  start.classList.remove('open')
  const input = $<HTMLInputElement>('input', popup),
    rows = $('[role="listbox"]', popup)
  input.value = b.lang
  let index = -1,
    values: string[] = []
  const choose = (lang: string, direction = 0) => {
    lang = lang.trim()
    if (!validLanguage(lang)) {
      error('请使用代码语言名或有效别名，最多 50 个字符')
      return
    }
    hidePopup()
    if (!view.dom.isConnected || view.state.doc !== last.doc) {
      toast('正文已变化，请重新选取代码块')
      return
    }
    if (view.state.readOnly) return
    if (lang === b.lang) {
      if (direction > 0) leave(view, b)
      else if (direction < 0) inside(view, b)
      else view.focus()
      return
    }
    rememberLanguage(lang)
    const selection = last.selection.main
    const changes = last.changes({ from: b.infoStart, to: b.infoStart + b.lang.length, insert: lang })
    const keep = fromCard || (selection.from >= b.from && selection.to <= b.to)
    view.dispatch({
      changes,
      selection: keep ? last.selection.map(changes) : { anchor: changes.mapPos(b.to, 1) },
      userEvent: 'input.language',
      annotations: isolateHistory.of('full'),
    })
    const updated = fenceAt(view.state, changes.mapPos(b.open.from, 1))
    if (updated && direction > 0) leave(view, updated)
    else if (updated && direction < 0) inside(view, updated)
    else view.focus()
  }
  const draw = () => {
    const key = input.value.toLowerCase().trim()
    index = -1
    values = languageChoices
      .filter((v) => v.includes(key))
      .sort((a, b) => Number(b.startsWith(key)) - Number(a.startsWith(key)))
      .slice(0, 36)
    if (!key) values.unshift('')
    rows.innerHTML =
      values
        .map(
          (v, i) =>
            '<button type="button" role="option" data-code-choice="' +
            i +
            '">' +
            esc(v || '纯文本 · 不指定语言') +
            '</button>',
        )
        .join('') || '<small>回车保留自定义语言名</small>'
    const rect = start.getBoundingClientRect()
    popup.style.top =
      Math.max(
        5,
        rect.bottom + popup.offsetHeight + 6 < innerHeight
          ? rect.bottom + 3
          : rect.top - popup.offsetHeight - 4,
      ) + 'px'
    popup.style.left =
      Math.max(5, Math.min(innerWidth - popup.offsetWidth - 6, rect.right - popup.offsetWidth)) + 'px'
    rows.scrollTop = 0
  }
  rows.onmousedown = (e) => e.preventDefault()
  rows.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-code-choice]')
    if (btn) choose(values[Number(btn.dataset.codeChoice)])
  }
  input.oninput = draw
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (!['Escape', 'Enter', 'Tab', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      hidePopup()
      view.focus()
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab')
      return choose(index < 0 ? input.value : values[index], e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0)
    if (!anchor && input.value === b.lang && index === -1)
      return choose(input.value, e.key === 'ArrowDown' ? 1 : -1)
    if (values.length) {
      index =
        index < 0
          ? e.key === 'ArrowDown'
            ? 0
            : values.length - 1
          : (index + (e.key === 'ArrowDown' ? 1 : -1) + values.length) % values.length
      Array.from(rows.children).forEach((el, i) => el.classList.toggle('current', index === i))
      rows.children[index].scrollIntoView({ block: 'nearest' })
    }
  }
  draw()
  input.focus()
  input.select()
  return true
}

const unit = () => (prefs.codeTabs ? '\t' : ' '.repeat(prefs.codeIndent))
function codeIndent(view: EditorView, more: boolean, tab = false) {
  const block = activeBody(view)
  if (!block) return false
  const { from, to, empty } = view.state.selection.main,
    { doc } = view.state
  if (tab && more && empty) {
    const prefix = view.state.sliceDoc(doc.lineAt(from).from, from)
    const col = Array.from(prefix).reduce(
      (n, c) => n + (c === '\t' ? prefs.codeIndent - (n % prefs.codeIndent) : 1),
      0,
    )
    return replace(
      view,
      from,
      to,
      prefs.codeTabs ? '\t' : ' '.repeat(prefs.codeIndent - (col % prefs.codeIndent)),
    )
  }
  const edits: ChangeSpec[] = []
  for (
    let i = doc.lineAt(from).number;
    i <= doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to).number;
    i++
  ) {
    const line = doc.line(i)
    if (more) edits.push({ from: line.from, insert: unit() })
    else {
      const leading = line.text.match(/^\t|^ +/)?.[0] || ''
      if (leading.length)
        edits.push({
          from: line.from,
          to: line.from + (leading.length % prefs.codeIndent || prefs.codeIndent),
        })
    }
  }
  if (edits.length) {
    const changes = view.state.changes(edits)
    const r = view.state.selection.main
    const selection = r.empty
      ? { anchor: changes.mapPos(r.from, 1) }
      : EditorSelection.single(
          changes.mapPos(r.anchor, r.anchor === r.from ? -1 : 1),
          changes.mapPos(r.head, r.head === r.from ? -1 : 1),
        )
    view.dispatch({ changes, selection, userEvent: 'input.indent', scrollIntoView: true })
  }
  view.focus()
  return true
}

// Parse only the code body as its own language. Markdown list indentation,
// opening markers, metadata, and the closing fence never reach the indenter.
async function reindent(view: EditorView, b: CodeBlock, whole: boolean) {
  const state = view.state
  const desc = syntaxFor(b.lang)
  if (!desc) {
    toast('请先选择支持语法缩进的语言，可用 Tab 手动调整。')
    return
  }
  const body = state.sliceDoc(b.from, b.to)
  if (body.length > 350000) throw Error('代码过长，已保留原缩进。')
  const support = await desc.load()
  if (!view.dom.isConnected || view.state.readOnly || view.state.doc !== state.doc)
    throw Error('代码已更改，请重新调整缩进。')
  const standalone = EditorState.create({
    doc: body,
    extensions: [support, indentUnit.of(unit()), EditorState.tabSize.of(prefs.codeIndent)],
  })
  if (!ensureSyntaxTree(standalone, body.length, 240)) throw Error('语法分析未完成，已保留原内容。')
  const sel = state.selection.main
  const lo = whole ? 0 : Math.max(0, sel.from - b.from)
  let hi = whole ? body.length : Math.min(body.length, sel.to - b.from)
  if (hi > lo && !whole && standalone.doc.lineAt(hi).from === hi) hi--
  if (lo > hi) {
    toast('请先在代码内选择行')
    return
  }
  const edits: ChangeSpec[] = []
  indentRange(standalone, lo, hi).iterChanges((from, to, _c, _d, insert) => {
    const line = standalone.doc.lineAt(from)
    if (!line.text.trim() || !/^[ \t]*$/.test(line.text.slice(0, to - line.from))) return
    // An interior line in a multi-line literal has significant whitespace.
    const at = syntaxTree(standalone).resolveInner(to, 1)
    for (let n: typeof at | null = at; n; n = n.parent)
      if (n.from < from && /String|Template|Heredoc|Literal|Comment|CDATA/i.test(n.name)) return
    edits.push({ from: b.from + from, to: b.from + to, insert: insert.toString() })
  })
  if (edits.length) view.dispatch({ changes: edits, scrollIntoView: true, userEvent: 'input.indent' })
  else toast('已检查缩进，无需更改')
  view.focus()
}

// Languages without a line marker use one matched pair around the selected
// lines. Keep indentation and trailing spaces outside the pair. Never create
// a partial comment by wrapping text containing an embedded terminator.
function pairedComment(view: EditorView, start: string, end: string) {
  const { state } = view
  const { doc } = state
  const range = state.selection.main
  const first = doc.lineAt(range.from)
  const last = doc.lineAt(!range.empty && doc.lineAt(range.to).from === range.to ? range.to - 1 : range.to)
  const from = first.from + first.text.length - first.text.trimStart().length
  const to = Math.max(from, last.from + last.text.trimEnd().length)
  const body = state.sliceDoc(from, to)
  const wrapped = body.startsWith(start) && body.endsWith(end) && body.length >= start.length + end.length
  const content = wrapped ? body.slice(start.length, -end.length) : body
  if (
    content.includes(end) ||
    (start === '<!--' && content.includes('--')) ||
    (start === '(*' && content.includes(start))
  ) {
    toast('选中的代码含有注释分隔符，已保留原文。')
    return
  }
  const padded = content.length >= 2 && content.startsWith(' ') && content.endsWith(' ')
  const changes = state.changes(
    wrapped
      ? [
          { from, to: from + start.length + Number(padded) },
          { from: to - end.length - Number(padded), to },
        ]
      : [
          { from, insert: start + ' ' },
          { from: to, insert: ' ' + end },
        ],
  )
  const position = (pos: number) => changes.mapPos(pos, pos === to ? -1 : 1)
  const selection = range.empty
    ? { anchor: !body ? from + start.length + 1 : position(range.head) }
    : EditorSelection.single(
        changes.mapPos(range.anchor, range.anchor === range.from ? -1 : 1),
        changes.mapPos(range.head, range.head === range.from ? -1 : 1),
      )
  view.dispatch({ changes, selection, userEvent: 'input.comment', scrollIntoView: true })
  view.focus()
}

function commentLines(view: EditorView, block: CodeBlock) {
  const { state } = view,
    { doc } = state
  const { from, to } = state.selection.main
  if (from < block.from || to > block.to) {
    toast('请把选区留在代码块内。')
    return
  }
  const lang = languageName(block.lang)
  if (/^(?:html|xml|svg|markdown|xhtml|mathml)$/.test(lang)) return pairedComment(view, '<!--', '-->')
  if (lang === 'css') return pairedComment(view, '/*', '*/')
  if (lang === 'iecst') return pairedComment(view, '(*', '*)')
  const prefix =
    /^(?:cpp|c|csharp|clike|javascript|js|typescript|ts|tsx|jsx|rust|rs|go|java|swift|kotlin|dart|scala|php|fsharp|objectivec|jsonc|json5|groovy|scss|less|protobuf|zig|d|solidity|pseudocode)$/.test(
      lang,
    )
      ? '//'
      : /^(?:python|py|bash|sh|zsh|powershell|ps|ruby|rb|yaml|yml|toml|perl|julia|r|dockerfile|makefile|cmake|tcl|elixir|graphql|fish|nginx|apache|ini|conf)$/.test(
            lang,
          )
        ? '#'
        : /^(?:sql|mysql|pgsql|postgresql|mssql|mariadb|plsql|lua|haskell|hs|vhdl|ada|elm)$/.test(lang)
          ? '--'
          : /^(?:matlab|latex|erlang)$/.test(lang)
            ? '%'
            : /^(?:mermaid|flowchart-v2)$/.test(lang)
              ? '%%'
              : /^(?:vbnet|vbscript|vba)$/.test(lang)
                ? "'"
                : lang === 'dos'
                  ? 'REM'
                  : /^(?:lisp|clojure|x86asm|armasm|scheme)$/.test(lang)
                    ? ';'
                    : ''
  if (!prefix) {
    toast('该语言没有内置行注释规则，已保留代码。')
    return
  }
  const last = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to).number
  const lines: Line[] = []
  for (let n = doc.lineAt(from).number; n <= last; n++) {
    const line = doc.line(n)
    if (line.text.trim() || from === to) lines.push(line)
  }
  const remove = lines.every((l) =>
    lang === 'dos' ? /^REM(?:\s|$)/.test(l.text.trimStart()) : l.text.trimStart().startsWith(prefix),
  )
  const edits = lines.map((line) => {
    const at = line.from + line.text.length - line.text.trimStart().length
    if (!remove) return { from: at, insert: prefix + ' ' }
    const end = at + prefix.length
    return { from: at, to: end + Number(state.sliceDoc(end, Math.min(line.to, end + 1)) === ' ') }
  })
  if (edits.length) {
    const changes = state.changes(edits)
    const sel = state.selection.main
    view.dispatch({
      changes,
      selection: sel.empty
        ? { anchor: changes.mapPos(from, 1) }
        : EditorSelection.single(
            changes.mapPos(sel.anchor, sel.anchor === from ? -1 : 1),
            changes.mapPos(sel.head, sel.head === from ? -1 : 1),
          ),
      userEvent: 'input.comment',
      scrollIntoView: true,
    })
  }
  view.focus()
}

function codeEnter(view: EditorView) {
  const b = activeBody(view)
  if (!b) return false
  const { from, to } = view.state.selection.main,
    line = view.state.doc.lineAt(from)
  const before = view.state.sliceDoc(line.from, from),
    after = view.state.sliceDoc(to, view.state.doc.lineAt(to).to)
  const lead = before.match(/^[ \t]*/)?.[0] || ''
  const lang = languageName(b.lang)
  const open = /^(?:html|xml|xhtml|svg)$/.test(lang)
    ? /<([a-z][\w:.-]*)(?:\s[^<>]*)?>\s*$/i.exec(before)
    : null
  const element =
    open &&
    !/\/\s*>\s*$/.test(open[0]) &&
    !(
      lang === 'html' &&
      /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(open[1])
    )
  const statement = before.replace(/\/\/.*$/, '').trimEnd()
  const structured =
    (lang === 'iecst' &&
      (/^\s*(?:PROGRAM|FUNCTION(?:_BLOCK)?|VAR(?:_\w+)?|STRUCT|REPEAT|ELSE|TYPE)\b/i.test(statement) ||
        /\b(?:THEN|DO|OF)$/i.test(statement))) ||
    (lang === 'pseudocode' &&
      (/^\s*(?:PROCEDURE|FUNCTION|FOR|WHILE|REPEAT|ELSE|OTHERWISE|CASE|BEGIN)\b/i.test(statement) ||
        /\bTHEN$/i.test(statement)))
  const block =
    /[({\[]\s*$/.test(before) ||
    (/^(?:python|yaml|yml)$/.test(lang) && /:\s*(?:#.*)?$/.test(before)) ||
    (/^(?:ruby|lua|bash|sh)$/.test(lang) && /\b(?:then|do|function|else)\s*$/.test(before)) ||
    element ||
    structured
  const bridge =
    block &&
    (/^\s*[)}\]]/.test(after) ||
      /^\s*<\//.test(after) ||
      (structured && /^\s*(?:END_?\w*|NEXT|UNTIL|ELSE|ELSIF)\b/i.test(after)))
  let indent = lead + (block ? unit() : '')
  if (!block && /^\s*[)}\]]/.test(after) && !before.trim())
    indent = lead.slice(0, Math.max(0, lead.length - unit().length))
  return replace(view, from, to, '\n' + indent + (bridge ? '\n' + lead : ''), from + 1 + indent.length)
}

export function codeCommand(view: EditorView, id: string, position?: number, button?: HTMLElement) {
  if (
    ![
      'copyCode',
      'copyFence',
      'codeLanguage',
      'indentCode',
      'indentBlock',
      'toggleCodeComment',
      'removeCode',
      'exitCode',
      'beforeCode',
      'unwrapCode',
      'indent',
      'outdent',
    ].includes(id)
  )
    return false
  if (id === 'indent' || id === 'outdent') return codeIndent(view, id === 'indent')
  const b = fenceAt(view.state, position)
  if (!b) {
    toast('请将光标置于完整的代码块中')
    return true
  }
  const raw = view.state.sliceDoc(b.from, b.to)
  if (id === 'copyCode' || id === 'copyFence') {
    // The context-menu button is removed when the command fires. Restore
    // keyboard navigation without disturbing the user's selection.
    view.focus()
    if (id === 'copyCode' && !raw) {
      toast('代码块为空，剪贴板未更改')
      return true
    }
    navigator.clipboard
      .writeText(id === 'copyFence' ? view.state.sliceDoc(b.open.from, b.close.to) : raw)
      .then(() => toast('已复制代码内容'))
      .catch(error)
    return true
  }
  if (view.state.readOnly) {
    toast('当前文档只读')
    return true
  }
  if (id === 'toggleCodeComment') {
    commentLines(view, b)
    return true
  }
  if (id === 'codeLanguage')
    return languagePicker(
      view,
      b,
      button || view.dom.querySelector<HTMLElement>('.if-code-actions .ink-language') || undefined,
    )
  if (id === 'removeCode' || id === 'unwrapCode')
    return replace(view, b.open.from, b.close.to, id === 'unwrapCode' ? raw : '', b.open.from, 'input.format')
  if (id === 'exitCode' || id === 'beforeCode') return leave(view, b, id === 'beforeCode')
  void reindent(view, b, id === 'indentBlock').catch(error)
  return true
}

export class CodeActions extends WidgetType {
  constructor(
    readonly at: number,
    readonly lang: string,
  ) {
    super()
  }
  eq(other: CodeActions) {
    return this.at === other.at && this.lang === other.lang
  }
  toDOM(view: EditorView) {
    const node = document.createElement('span')
    node.className = 'if-code-actions'
    node.innerHTML =
      '<button type="button" data-action="indentBlock" title="调整整个代码块的缩进">' +
      icon('indent', 14) +
      '缩进</button>' +
      '<button type="button" data-action="copyCode" title="复制代码块内容">复制</button>' +
      '<button type="button" data-action="codeLanguage" aria-label="选择代码语言" class="ink-language">' +
      esc(this.lang || '代码语言') +
      icon('down', 13) +
      '</button>'
    node.onmousedown = (e) => e.preventDefault()
    node.onclick = (e) => {
      const button = (e.target as Element).closest('button')
      if (button) {
        e.stopPropagation()
        codeCommand(view, button.dataset.action!, this.at, button)
      }
    }
    return node
  }
}

function boundary(view: EditorView, direction: 1 | -1, vertical: boolean) {
  const b = activeBody(view)
  if (!b || !view.dom.classList.contains('if-live') || !view.state.selection.main.empty) return false
  const sel = view.state.selection.main
  if (vertical) {
    const line = view.state.doc.lineAt(sel.head)
    if (line.number !== (direction > 0 ? b.close.number - 1 : b.open.number + 1)) return false
    // Preserve normal up/down within wrapped lines. An end widget may
    // map its screen coordinates onto the final code line.
    if (prefs.codeWrap) {
      const edge = view.moveToLineBoundary(sel, direction > 0, true)
      if (edge.head !== (direction > 0 ? line.to : line.from)) return false
    }
  } else if (sel.head !== (direction > 0 ? b.to : b.from)) return false
  if (vertical && direction > 0) return languagePicker(view, b)
  if (direction < 0 && b.open.number === 1) return focus(view, b.open.to)
  if (direction > 0 && b.close.number === view.state.doc.lines) return focus(view, b.close.to)
  return focus(view, direction < 0 ? b.open.from - 1 : b.close.to + 1)
}
const handlers: KeyBinding[] = [
  { key: 'Enter', run: codeEnter },
  { key: 'Shift-Enter', run: codeEnter },
  {
    key: 'Mod-Enter',
    run: (v) => {
      const b = activeBody(v)
      return b ? leave(v, b) : false
    },
  },
  {
    key: 'Tab',
    run: (v) => codeIndent(v, true, true),
    shift: (v) => {
      const b = activeBody(v)
      if (!b) return false
      if (!prefs.codeShiftAuto || !v.dom.classList.contains('if-live')) return codeIndent(v, false)
      void reindent(v, b, false).catch(error)
      return true
    },
  },
  { key: 'ArrowDown', run: (v) => boundary(v, 1, true) },
  { key: 'ArrowUp', run: (v) => boundary(v, -1, true) },
  { key: 'ArrowLeft', run: (v) => boundary(v, -1, false) },
  { key: 'ArrowRight', run: (v) => boundary(v, 1, false) },
  {
    key: 'Backspace',
    run: (v) => {
      const b = activeBody(v)
      if (b && v.dom.classList.contains('if-live') && v.state.selection.main.empty) {
        const at = v.state.selection.main.head
        const prefix = v.state.sliceDoc(v.state.doc.lineAt(at).from, at)
        if (/^ +$/.test(prefix)) {
          const width = prefix.length % prefs.codeIndent || prefs.codeIndent
          return replace(v, at - width, at, '', at - width, 'delete.backward')
        }
      }
      if (
        !b ||
        !v.dom.classList.contains('if-live') ||
        !v.state.selection.main.empty ||
        v.state.selection.main.head !== b.from
      )
        return false
      const auto = autoLang.get(v)
      if (auto && auto.doc === v.state.doc && auto.at === b.infoStart) {
        autoLang.delete(v)
        return replace(v, auto.at, auto.at + auto.length, '', b.from - auto.length, 'delete.language')
      }
      if (b.from === b.to) return codeCommand(v, 'removeCode')
      return focus(v, b.open.to)
    },
  },
  {
    key: 'Delete',
    run: (v) => {
      const b = activeBody(v)
      return (
        !!b &&
        v.dom.classList.contains('if-live') &&
        v.state.selection.main.empty &&
        v.state.selection.main.head === b.to &&
        focus(v, b.close.from)
      )
    },
  },
]
export const codeKeys = Prec.high(keymap.of(handlers))
