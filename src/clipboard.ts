import type { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { prefs } from './config'
import { render } from './render'
import { toast } from './ui'

function inLiteral(view: EditorView) {
  const { state } = view
  for (let n = syntaxTree(state).resolve(state.selection.main.head, -1); n; n = n.parent!) {
    if (/^(CodeBlock|FencedCode|InlineCode|InlineFormula|BlockMath|Table|Link|Image)$/.test(n.name))
      return true
  }
  return false
}
function destination(url: string) {
  return url
    .replace(/\s/g, (c) => encodeURIComponent(c))
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
}
function textOf(root: DocumentFragment | HTMLElement) {
  for (const el of root.querySelectorAll('.katex')) {
    el.replaceWith(el.querySelector('annotation')?.textContent || el.textContent || '')
  }
  for (const el of root.querySelectorAll('br')) el.replaceWith('\n')
  for (const el of root.querySelectorAll('img')) el.replaceWith(el.alt)
  for (const el of root.querySelectorAll('td:not(:last-child),th:not(:last-child)')) el.append('\t')
  for (const el of root.querySelectorAll('li,tr')) el.append('\n')
  return (root.textContent || '').replace(/\n{3,}/g, '\n\n').trimEnd()
}
export async function copyMarkdown(view: EditorView) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const md = empty ? state.doc.lineAt(from).text : state.sliceDoc(from, to)
  if (!md) return
  await navigator.clipboard.writeText(md)
  toast('已复制 Markdown')
}
export function onCopy(event: ClipboardEvent, view: EditorView) {
  const { state } = view
  const { from, to, empty } = state.selection.main
  const data = event.clipboardData
  if (empty || !data || state.selection.ranges.length !== 1 || to - from > 1_000_000 || inLiteral(view))
    return
  const md = state.sliceDoc(from, to)
  const fragment = document.createElement('template')
  fragment.innerHTML = render(md)
  const plain = textOf(fragment.content.cloneNode(true) as DocumentFragment)
  data.setData('text/plain', prefs.sourceCopy || !plain ? md : plain)
  data.setData('text/html', fragment.innerHTML)
  data.setData('text/x-inkfold-markdown', md)
  event.preventDefault()
  event.stopPropagation()
}

// Parse a detached template. Never attach pasted nodes, scripts, styles or URLs to the page.
export function fromHtml(source: string) {
  const template = document.createElement('template')
  template.innerHTML = source
  const fragment = template.content
  for (const node of fragment.querySelectorAll(
    'script,style,iframe,object,embed,svg,noscript,head,meta,link,form,video,audio,canvas,[hidden]',
  ))
    node.remove()
  if (
    !fragment.querySelector(
      'h1,h2,h3,h4,h5,h6,p,strong,b,i,em,u,s,del,code,pre,table,blockquote,ul,ol,a[href],mark,hr,span[style]',
    )
  )
    return ''
  function inside(el: ParentNode, level: number): string {
    if (level > 40) return el.textContent || ''
    return [...el.childNodes].map((child) => convert(child, level + 1)).join('')
  }
  function convert(node: Node, level: number): string {
    if (node.nodeType === Node.TEXT_NODE)
      return (node.textContent || '').replace(/[\t\r\n ]+/g, ' ').replace(/\u00a0/g, ' ')
    if (!(node.nodeType === Node.ELEMENT_NODE)) return ''
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'br') return '\n'
    if (tag === 'hr') return '\n\n---\n\n'
    if (tag === 'img') {
      const url = el.getAttribute('src') || ''
      const alt = (el.getAttribute('alt') || '').replace(/[[\]]/g, '')
      return /^https?:\/\//i.test(url) ? '![' + alt + '](' + destination(url) + ')' : alt
    }
    if (tag === 'input' && el.getAttribute('type') === 'checkbox')
      return el.hasAttribute('checked') ? '[x] ' : '[ ] '
    if (tag === 'pre' || tag === 'code') {
      const code = (el.textContent || '').replace(/\n$/, '')
      const ticks = '`'.repeat(
        [...code.matchAll(/`+/g)].reduce((n, m) => Math.max(n, m[0].length + 1), tag === 'pre' ? 3 : 1),
      )
      const lang = el.querySelector('code')?.className.match(/language-([\w#+-]+)/)?.[1] || ''
      return tag === 'pre'
        ? '\n\n' + ticks + lang + '\n' + code + '\n' + ticks + '\n\n'
        : ticks + code + ticks
    }
    if (tag === 'table') {
      const rows = Array.from((el as HTMLTableElement).rows, (r) =>
        Array.from(r.cells, (c) => inside(c, level).trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|')),
      )
      if (!rows.length) return ''
      const count = rows.reduce((n, r) => Math.max(n, r.length), 1)
      rows.splice(1, 0, Array(count).fill('---'))
      return (
        '\n\n' +
        rows
          .map((row) => '| ' + Array.from({ length: count }, (_, i) => row[i] || '').join(' | ') + ' |')
          .join('\n') +
        '\n\n'
      )
    }
    if (tag === 'ul' || tag === 'ol') {
      let order = Number(el.getAttribute('start')) || 1
      const list = [...el.children]
        .filter((c) => c.tagName === 'LI')
        .map((li) => {
          const mark = tag === 'ol' ? order++ + '. ' : '- '
          return (
            mark +
            inside(li, level)
              .trim()
              .replace(/\n+/g, '\n' + ' '.repeat(mark.length))
          )
        })
        .join('\n')
      return '\n\n' + list + '\n\n'
    }
    const body = inside(el, level)
    const text = body.trim()
    if (!text) return body
    if (/^h[1-6]$/.test(tag)) return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + text + '\n\n'
    if (tag === 'blockquote') return '\n\n' + text.replace(/^/gm, '> ') + '\n\n'
    if (/^(?:p|section|article|div|header|footer)$/.test(tag)) return '\n\n' + text + '\n\n'
    if (tag === 'a') {
      const url = el.getAttribute('href')?.trim()
      if (url && /^(https?:\/\/|mailto:|#)/i.test(url))
        return '[' + text.replace(/]/g, '\\]') + '](' + destination(url) + ')'
    }
    const wrap = (a: string, b = a) => body.replace(text, () => a + text + b)
    if (tag === 'strong' || tag === 'b' || /^(?:bold|[6-9]00)$/.test(el.style?.fontWeight)) return wrap('**')
    if (tag === 'em' || tag === 'i' || el.style?.fontStyle === 'italic') return wrap('*')
    if (tag === 'u' || el.style?.textDecoration.includes('underline')) return wrap('<u>', '</u>')
    if (tag === 'del' || tag === 's' || tag === 'strike') return wrap('~~')
    if (tag === 'mark') return wrap('==')
    return body
  }
  return inside(fragment, 0)
    .replace(/\n(?:[ \t]*\n){2,}/g, '\n\n')
    .trim()
}
export function onPaste(event: ClipboardEvent, view: EditorView, plain: boolean) {
  const data = event.clipboardData
  if (!data || view.state.selection.ranges.length !== 1) return false
  const { state } = view
  const { from, to, empty } = state.selection.main
  const raw = data.getData('text/plain')
  const html = data.getData('text/html')
  let md = ''
  if (plain || inLiteral(view)) md = raw
  else if (!empty && /^https?:\/\/[^\s]+$/i.test(raw) && !state.sliceDoc(from, to).includes('\n')) {
    md = '[' + state.sliceDoc(from, to).replace(/]/g, '\\]') + '](' + destination(raw) + ')'
  } else if (prefs.richPaste) {
    md = data.getData('text/x-inkfold-markdown')
    if (!md && html && html.length < 2_000_000) md = fromHtml(html)
  }
  if (!md) return false
  event.preventDefault()
  event.stopPropagation()
  view.dispatch({
    ...state.replaceSelection(md.replace(/\r\n?/g, '\n')),
    userEvent: 'input.paste',
    scrollIntoView: true,
  })
  return true
}
