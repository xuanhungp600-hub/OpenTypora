import { EditorView } from '@codemirror/view'
import { deleteLine, moveLineDown, moveLineUp, copyLineDown } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import { prefs, savePrefs } from './config'
import { fenceAt, insertInCode } from './code-tools'
import { render, enhance, resetDiagrams } from './render'
import { textOf } from './clipboard'
import { $, esc, panel, toast, error, button, dialog, popup } from './ui'
import { ancestor } from './writing-input'
import { redraw } from './editor-live'
import { scope } from './writing-format'

const alerts = ['note', 'tip', 'important', 'warning', 'caution']
const lineOps: Record<string, (v: EditorView) => boolean> = {
  moveUp: moveLineUp,
  moveDown: moveLineDown,
  duplicateLine: copyLineDown,
  deleteLine,
}
function replace(
  view: EditorView,
  from: number,
  to: number,
  insert: string,
  anchor = from + insert.length,
  head = anchor,
) {
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor, head },
    userEvent: 'input.format',
    scrollIntoView: true,
  })
  view.focus()
}
async function copyAs(view: EditorView, kind: string) {
  const state = view.state,
    { from, to, empty } = state.selection.main
  const source = empty ? state.doc.lineAt(from).text : state.sliceDoc(from, to)
  if (!source) return
  const template = document.createElement('template')
  template.innerHTML = render(source)
  for (const img of template.content.querySelectorAll<HTMLImageElement>('img[data-image]'))
    img.replaceWith(img.alt)
  if (kind === 'copyHTML' && template.content.querySelector('figure.diagram, .math-pending')) {
    const holder = document.createElement('div')
    holder.append(template.content)
    await enhance(holder, null, 'label')
    template.content.append(...holder.childNodes)
  }
  const literal = fenceAt(state)
  const plain =
    literal && from >= literal.from && to <= literal.to
      ? source
      : textOf(template.content.cloneNode(true) as DocumentFragment)
  if (kind === 'copySimple') {
    for (const el of Array.from(template.content.querySelectorAll('*'))) {
      if (el.tagName === 'SPAN') el.replaceWith(...el.childNodes)
      else
        for (const attr of Array.from(el.attributes))
          if (!['href', 'title', 'alt', 'start', 'colspan', 'rowspan'].includes(attr.name))
            el.removeAttribute(attr.name)
    }
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([template.innerHTML], { type: 'text/html' }),
      }),
    ])
  } else await navigator.clipboard.writeText(kind === 'copyHTML' ? template.innerHTML : plain)
  toast('已复制')
}
async function reference(view: EditorView) {
  const state = view.state,
    { from, to } = state.selection.main
  const source = state.doc.toString(),
    selected = state.sliceDoc(from, to)
  let n = 1
  while (source.includes('[ref' + n + ']')) n++
  const ok = await panel(
    '插入链接引用',
    '<label>显示文字<input id="refText" value="' +
      esc(selected) +
      '" placeholder="链接文字"></label><label>标识<input id="refId" value="ref' +
      n +
      '"></label><label>网址或相对路径<input id="refUrl" autofocus placeholder="https:// 或文档名.md"></label>',
    [
      ['ok', '插入', 'primary'],
      ['', '取消'],
    ],
  )
  if (ok !== 'ok') return
  const val = (id: string) => $<HTMLInputElement>('#' + id).value.trim()
  const id = val('refId'),
    label = val('refText') || id,
    url = val('refUrl')
  if (
    !id ||
    /[\r\n[\]^]/.test(id) ||
    !url ||
    /[\r\n<>]/.test(url) ||
    /^(?:file|vbscript|data|javascript):/i.test(url)
  )
    throw Error('请检查引用标识和地址。')
  if (source.toLowerCase().includes('[' + id.toLowerCase() + ']:')) throw Error('引用标识已存在')
  if (state.doc !== view.state.doc) throw Error('文档已经变化，请重试。')
  const link = '[' + label.replace(/[[\]]/g, '\\$&') + '][' + id + ']'
  view.dispatch({
    changes: [
      { from, to, insert: link },
      { from: state.doc.length, insert: '\n\n[' + id + ']: <' + url + '>' },
    ],
    selection: { anchor: from + link.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  })
  view.focus()
}

function normalizeSpace(view: EditorView, id: string) {
  const { state } = view,
    { doc } = state,
    range = state.selection.main
  const a = range.empty ? 1 : doc.lineAt(range.from).number,
    z = range.empty ? doc.lines : doc.lineAt(range.to).number
  const changes: { from: number; to: number; insert: string }[] = []
  let wasEmpty = false
  for (let n = a; n <= z; n++) {
    const line = doc.line(n)
    const skip = ancestor(state, line.from, /^(?:FencedCode|BlockMath|CodeBlock|HTMLBlock)$/)
    if (skip) {
      wasEmpty = false
      n = Math.min(z, doc.lineAt(skip.to).number)
      continue
    }
    let text = line.text
    if (id === 'normalizeBlank') {
      if (!text.trim() && wasEmpty && n > 1) changes.push({ from: line.from - 1, to: line.to, insert: '' })
      wasEmpty = !text.trim()
      continue
    }
    if (id === 'trimTrailing')
      text = text.trim() ? text.replace(/[ \t]+$/, (m) => (m.endsWith('  ') ? '  ' : '')) : ''
    if (id === 'tabsToSpaces') text = text.replace(/^\t+/, (s) => ' '.repeat(s.length * prefs.listIndent))
    if (id === 'spacesToTabs')
      text = text.replace(
        /^ +/,
        (s) => '\t'.repeat(Math.floor(s.length / prefs.listIndent)) + ' '.repeat(s.length % prefs.listIndent),
      )
    if (text !== line.text) changes.push({ from: line.from, to: line.to, insert: text })
  }
  if (changes.length) view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true })
  toast('已处理 ' + changes.length + ' 行，跳过代码和公式块')
  view.focus()
}
function paragraph(view: EditorView, above: boolean) {
  const { state } = view,
    sel = state.selection.main
  const node = ancestor(
    state,
    sel.head,
    /^(?:FencedCode|BlockMath|Blockquote|Table|ListItem|Paragraph|ATXHeading[1-6]|SetextHeading[12]|HTMLBlock)$/,
  )
  const line = state.doc.lineAt((above ? node?.from : node?.to) ?? sel.head)
  const gap = prefs.paragraphs ? '\n\n' : '\n'
  if (above) replace(view, line.from, line.from, gap, line.from)
  else replace(view, line.to, line.to, gap)
}
function frontMatter(view: EditorView) {
  const content = view.state.doc.toString()
  if (/^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.test(content)) {
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from }, scrollIntoView: true })
    view.focus()
    return
  }
  replace(view, 0, 0, '---\ntitle: \n---\n\n', 11)
}
function unitRange(view: EditorView, sentence: boolean) {
  const { state } = view,
    sel = state.selection.main,
    doc = state.doc
  const line = doc.lineAt(sel.head)
  const block = ancestor(
    state,
    sel.head,
    /^(?:FencedCode|CodeBlock|BlockMath|Table|ListItem|ATXHeading[1-6]|SetextHeading[12]|HTMLBlock|Blockquote|Paragraph)$/,
  )
  if (!block) return { from: line.from, to: line.to }
  if (!sentence) return { from: block.from, to: block.to }
  if (/^(?:CodeBlock|FencedCode|BlockMath|HTMLBlock|Table)$/.test(block.name))
    return { from: line.from, to: line.to }
  const text = state.sliceDoc(block.from, block.to)
  const parts = new Intl.Segmenter('zh-Hans', { granularity: 'sentence' }).segment(text)
  const item = parts.containing(Math.min(text.length - 1, Math.max(0, sel.head - block.from)))
  if (!item) return { from: line.from, to: line.to }
  const from = block.from + item.index
  return { from, to: from + item.segment.length }
}
export function extraWriting(view: EditorView, id: string) {
  const state = view.state,
    sel = state.selection.main,
    { from, to } = sel,
    doc = state.doc
  if (Object.hasOwn(lineOps, id)) {
    const b = fenceAt(state)
    if (b && from >= b.from && to <= b.to) {
      if (
        (id === 'moveUp' && doc.lineAt(from).number === b.open.number + 1) ||
        (id === 'moveDown' && doc.lineAt(to).number === b.close.number - 1)
      )
        return true
      if (
        id === 'deleteLine' &&
        doc.lineAt(from).number === b.open.number + 1 &&
        doc.lineAt(to).number === b.close.number - 1
      ) {
        replace(view, b.from, b.to, '')
        return true
      }
    }
    lineOps[id](view)
    view.focus()
    return true
  }
  if (alerts.includes(id)) {
    const quote = ancestor(state, from, /^Blockquote$/)
    const first = doc.lineAt(quote?.from ?? from),
      last = doc.lineAt(quote?.to ?? to)
    const selected = state.sliceDoc(first.from, last.to)
    const body = selected
      .replace(/^> *\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\] *(?:\n|$)/i, '')
      .split('\n')
      .map((line) => '> ' + line.replace(/^> ?/, ''))
      .join('\n')
    replace(view, first.from, last.to, '> [!' + id.toUpperCase() + ']\n' + body)
    return true
  }
  switch (id) {
    case 'selectSentence':
    case 'selectParagraph':
    case 'deleteSentence':
    case 'deleteParagraph': {
      let part = unitRange(view, id.endsWith('Sentence'))
      if (id.startsWith('select')) {
        view.dispatch({
          selection: { anchor: part.from, head: part.to },
          userEvent: 'select',
          scrollIntoView: true,
        })
        view.focus()
      } else {
        if (!sel.empty) part = sel
        else if (id === 'deleteParagraph') {
          if (part.to < doc.length && state.sliceDoc(part.to, part.to + 1) === '\n') part.to++
          if (part.to < doc.length && state.sliceDoc(part.to, part.to + 1) === '\n') part.to++
        }
        replace(view, part.from, part.to, '')
      }
      break
    }
    case 'beforeParagraph':
    case 'afterParagraph':
      paragraph(view, id === 'beforeParagraph')
      break
    case 'frontMatter':
      frontMatter(view)
      break
    case 'reference':
      void reference(view).catch(error)
      break
    case 'trimTrailing':
    case 'normalizeBlank':
    case 'tabsToSpaces':
    case 'spacesToTabs':
      normalizeSpace(view, id)
      break
    case 'pageBreak':
      replace(view, from, to, state.sliceDoc(from, to) + '\n\n<!-- pagebreak -->\n\n')
      break
    case 'comment': {
      const text = state.sliceDoc(from, to)
      if (text.startsWith('<!--') && text.endsWith('-->')) replace(view, from, to, text.slice(4, -3).trim())
      else if (
        from >= 5 &&
        state.sliceDoc(from - 5, from) === '<!-- ' &&
        state.sliceDoc(to, Math.min(doc.length, to + 4)) === ' -->'
      )
        replace(view, from - 5, to + 4, text)
      else replace(view, from, to, '<!-- ' + text + ' -->', from + 5, to + 5)
      break
    }
    case 'copyPlain':
    case 'copyHTML':
    case 'copySimple':
      void copyAs(view, id).catch(error)
      break
    case 'pastePlain':
      navigator.clipboard
        .readText()
        .then((raw) => {
          if (view.state.doc !== doc || !view.dom.isConnected || view.state.readOnly || !raw) return
          const b = fenceAt(view.state, from)
          const value = raw.replace(/\r\n?/g, '\n')
          if (!b || !insertInCode(view, b, from, to, value, true)) replace(view, from, to, value)
          else view.focus()
        })
        .catch(error)
      break
    case 'deleteScope':
    case 'toLineStart':
    case 'toLineEnd': {
      const s = !sel.empty
        ? sel
        : id === 'deleteScope'
          ? scope(state, sel)
          : id === 'toLineStart'
            ? { from: doc.lineAt(from).from, to }
            : { from, to: doc.lineAt(to).to }
      if (s) replace(view, s.from, s.to, '')
      break
    }
    case 'refreshMath':
      resetDiagrams()
      view.dispatch({ effects: redraw() })
      view.focus()
      break
    default:
      return false
  }
  return true
}

// Keep the status bar and dialog on the same source-text counting rules.
// A global test advances without retaining an array of every word in a book.
function countMatches(text: string, pattern: RegExp) {
  let count = 0
  while (pattern.test(text)) count++
  return count
}
export function wordCount(text: string) {
  return countMatches(
    text,
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{Script=Latin}\p{Script=Cyrillic}\p{N}]+(?:['’_-][\p{Script=Latin}\p{Script=Cyrillic}\p{N}]+)*|\p{L}/gu,
  )
}

export function statistics(text: string, selection: string) {
  const values = (s: string) => {
    const words = wordCount(s)
    const chars = s.length - countMatches(s, /[\uD800-\uDBFF][\uDC00-\uDFFF]/g)
    const han = countMatches(s, /\p{Script=Han}/gu)
    const latin = countMatches(s, /[\p{Script=Latin}\p{N}]+(?:['’_-][\p{Script=Latin}\p{N}]+)*/gu)
    const trimmed = s.trim()
    return [
      words,
      han,
      latin,
      chars,
      chars - countMatches(s, /\s/g),
      trimmed ? 1 + countMatches(trimmed, /\n(?:[^\S\n]*\n)+/g) : 0,
      s ? countMatches(s, /\n/g) + 1 : 0,
      new TextEncoder().encode(s).length,
      Math.ceil(words / 400),
    ]
  }
  const all = values(text),
    picked = values(selection)
  return panel(
    '字数统计',
    '<table class="ink-info"><thead><tr><th>Markdown 源文</th><th>全文</th><th>选区</th></tr></thead><tbody>' +
      [
        '字词数',
        '汉字',
        '西文单词与数字',
        '字符（含空白）',
        '字符（不含空白）',
        '段落',
        '行数',
        'UTF-8 字节',
        '阅读时间（分钟）',
      ]
        .map(
          (label, i) =>
            '<tr><td>' +
            label +
            '</td><td>' +
            all[i].toLocaleString() +
            '</td><td>' +
            (selection ? picked[i].toLocaleString() : '—') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>',
    [['', '关闭', 'primary']],
  )
}

export function floatingTools(active: () => EditorView | undefined) {
  const box = document.createElement('div')
  box.className = 'ink-float'
  box.hidden = true
  box.innerHTML = ['bold', 'italic', 'strike', 'code', 'link', 'highlight']
    .map((id) =>
      button(
        id,
        (
          {
            bold: '加粗',
            italic: '斜体',
            strike: '删除线',
            code: '行内代码',
            link: '链接',
            highlight: '高亮',
          } as Record<string, string>
        )[id],
      ),
    )
    .join('')
  box.onmousedown = (e) => e.preventDefault()
  document.body.append(box)
  let scheduled = false
  function paint() {
    scheduled = false
    const v = active()
    box.hidden = true
    if (
      !v ||
      !v.hasFocus ||
      v.composing ||
      dialog.open ||
      !popup.hidden ||
      !prefs.floatTools ||
      !v.dom.classList.contains('if-live') ||
      document.body.classList.contains('focus')
    )
      return
    const sel = v.state.selection.main
    if (
      sel.empty ||
      sel.to - sel.from > 32000 ||
      fenceAt(v.state) ||
      ancestor(v.state, sel.from, /^(InlineCode|FencedCode|BlockMath)$/)
    )
      return
    const start = v.coordsAtPos(sel.from),
      end = v.coordsAtPos(sel.to),
      area = v.scrollDOM.getBoundingClientRect()
    if (!start || !end || start.top < area.top || end.bottom > area.bottom) return
    box.hidden = false
    const left = Math.max(
      8,
      Math.min(innerWidth - box.offsetWidth - 8, (start.left + end.right - box.offsetWidth) / 2),
    )
    box.style.left = left + 'px'
    box.style.top =
      (start.top - box.offsetHeight - 8 < area.top ? end.bottom + 8 : start.top - box.offsetHeight - 8) + 'px'
  }
  function refresh() {
    if (!scheduled) {
      scheduled = true
      requestAnimationFrame(paint)
    }
  }
  document.addEventListener('selectionchange', refresh)
  document.addEventListener('focusin', refresh)
  document.addEventListener('scroll', refresh, true)
  window.addEventListener('resize', refresh)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') box.hidden = true
  })
  window.addEventListener('blur', () => {
    box.hidden = true
  })
  return refresh
}
