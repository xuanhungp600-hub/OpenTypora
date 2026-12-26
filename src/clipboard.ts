import type { EditorView } from '@codemirror/view'
import { blockText, diagramText, mathText, inlineCode } from './interchange'
import { syntaxTree } from '@codemirror/language'
import { fenceAt, insertInCode } from './code-tools'
import { tableFromSelection } from './editor-table'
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
export function textOf(root: DocumentFragment | HTMLElement) {
  for (const el of root.querySelectorAll<HTMLElement>('.math[data-tex]')) el.replaceWith(el.dataset.tex || '')
  for (const el of root.querySelectorAll('.katex')) {
    el.replaceWith(el.querySelector('annotation')?.textContent || el.textContent || '')
  }
  for (const el of root.querySelectorAll('br')) el.replaceWith('\n')
  for (const el of root.querySelectorAll('img')) el.replaceWith(el.alt)
  for (const el of root.querySelectorAll('td:not(:last-child),th:not(:last-child)')) el.append('\t')
  for (const el of root.querySelectorAll('p,li,tr,h1,h2,h3,h4,h5,h6,pre,blockquote')) el.append('\n')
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
  const block = fenceAt(state)
  if (
    block &&
    from >= block.from &&
    to <= block.to &&
    !empty &&
    data &&
    state.selection.ranges.length === 1
  ) {
    data.setData('text/plain', state.sliceDoc(from, to))
    event.preventDefault()
    event.stopPropagation()
    return
  }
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
export function fromHtml(source: string, documentImport = false) {
  const template = document.createElement('template')
  template.innerHTML = source
  const fragment = template.content
  for (const node of fragment.querySelectorAll(
    'script,style,iframe,object,embed,svg,noscript,head,title,meta,link,form,video,audio,canvas,[hidden],details.ink-outline,.ink-publication',
  ))
    node.remove()
  if (
    !documentImport &&
    !fragment.querySelector(
      'h1,h2,h3,h4,h5,h6,p,strong,b,i,em,u,s,del,code,pre,table,blockquote,ul,ol,a[href],mark,hr,span[style]',
    )
  )
    return ''
  // Preserve exact blank lines and spaces inside code while normalizing
  // the HTML block separators around it.
  const marker = '\uE000' + crypto.randomUUID() + ':'
  const literals: string[] = []
  const literal = (text: string) => '\n\n' + marker + (literals.push(text) - 1) + '\uE001\n\n'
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
    if (tag === 'nav' && el.classList.contains('toc')) return '\n\n[TOC]\n\n'
    if (el.matches('.page-break')) return '\n\n<!-- pagebreak -->\n\n'
    if (el.matches('figure.diagram,figure[data-diagram]')) {
      const result = diagramText(
        el.dataset.diagram || '',
        el.dataset.source || el.querySelector('img')?.alt || '',
      )
      if (result) return literal(result)
    }
    if (tag === 'math' || el.classList.contains('math') || el.classList.contains('katex')) {
      const raw =
        el.getAttribute('data-tex') ||
        el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      const display =
        el.classList.contains('math-display') ||
        el.getAttribute('display') === 'block' ||
        !!el.querySelector('math[display="block"]')
      if (raw) return display ? literal(mathText(raw, true)) : mathText(raw, false)
    }
    if (tag === 'sup' && el.classList.contains('footnote-ref')) {
      const id = el
        .querySelector('a')
        ?.getAttribute('href')
        ?.match(/^#fn(\d+)$/)?.[1]
      if (id) return '[^' + id + ']'
    }
    if (el.matches('.footnotes-sep,.footnote-backref')) return ''
    if (tag === 'ol' && el.closest('.footnotes'))
      return (
        '\n\n' +
        Array.from(el.children, (child, i) => {
          const num = child.id.match(/^fn(\d+)$/)?.[1] || String(i + 1)
          return '[^' + num + ']: ' + inside(child, level).trim().replace(/\n/g, '\n    ')
        }).join('\n\n') +
        '\n\n'
      )
    if (tag === 'blockquote' && el.classList.contains('ink-alert')) {
      const kind = el.className.match(/\balert-(note|tip|warning|important|caution)\b/)?.[1]
      if (kind) {
        el.querySelector('.alert-title')?.remove()
        return (
          '\n\n> [!' + kind.toUpperCase() + ']\n' + inside(el, level).trim().replace(/^/gm, '> ') + '\n\n'
        )
      }
    }
    if (tag === 'br') return '\n'
    if (tag === 'hr') return '\n\n---\n\n'
    if (tag === 'img') {
      const url = el.getAttribute('src') || ''
      const alt = (el.getAttribute('alt') || '').replace(/[[\]]/g, '')
      if (documentImport && /^data:image\/(?:png|jpeg|webp|avif|bmp|gif);base64,[a-z\d+/=]+$/i.test(url))
        return '![' + alt + '](' + url + ')'
      return /^https?:\/\//i.test(url) ? '![' + alt + '](' + destination(url) + ')' : alt
    }
    if (tag === 'input' && el.getAttribute('type') === 'checkbox')
      return el.hasAttribute('checked') ? '[x] ' : '[ ] '
    if (tag === 'pre' || tag === 'code') {
      const code = (el.textContent || '').replace(/\n$/, '')
      if (tag === 'code') return inlineCode(code)
      if (el.classList.contains('frontmatter')) return literal('---\n' + code + '\n---')
      const lang =
        el.getAttribute('data-lang') ||
        el.querySelector('code')?.className.match(/\blanguage-([^\s]+)/)?.[1] ||
        ''
      return literal(blockText(code, lang))
    }
    if (tag === 'table') {
      const rows = Array.from((el as HTMLTableElement).rows, (r) =>
        Array.from(r.cells, (c) => inside(c, level).trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|')),
      )
      if (!rows.length) return ''
      const count = rows.reduce((n, r) => Math.max(n, r.length), 1)
      if (rows.length * count > 150000) return '\n\n' + rows.map((r) => r.join('\t')).join('\n') + '\n\n'
      const first = (el as HTMLTableElement).rows[0]
      rows.splice(
        1,
        0,
        Array.from({ length: count }, (_, i) => {
          const c = first?.cells[i]
          const a = c?.style.textAlign || c?.getAttribute('align') || c?.getAttribute('data-align')
          return a === 'left' ? ':---' : a === 'right' ? '---:' : a === 'center' ? ':---:' : '---'
        }),
      )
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
              .replace(/^\[([ xX])\]\s+/, '[$1] ')
              .replace(/^([☑☐])\s*/, (_, box) => (box === '☑' ? '[x] ' : '[ ] '))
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
      // A plain HTML export carries the equation in MathML and retains
      // its generated navigation link. Rebuild the link from TeX on render.
      if (url && /^#ink-eq-\d+$/.test(url) && /^\$\\(?:eqref|ref)\s*\{[^{}]+\}\$$/.test(text)) return body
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
    .replace(new RegExp(marker + '(\\d+)\\uE001', 'g'), (_, index) => literals[Number(index)] || '')
}
export function onPaste(event: ClipboardEvent, view: EditorView, plain: boolean) {
  const data = event.clipboardData
  if (!data || view.state.selection.ranges.length !== 1) return false
  const { state } = view
  const { from, to, empty } = state.selection.main
  const raw = data.getData('text/plain')
  const html = data.getData('text/html')
  const block = fenceAt(state)
  if (block && raw && insertInCode(view, block, from, to, raw.replace(/\r\n?/g, '\n'), true)) {
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  let md = ''
  if (plain || inLiteral(view)) md = raw
  else if (!empty && /^https?:\/\/[^\s]+$/i.test(raw) && !state.sliceDoc(from, to).includes('\n')) {
    md = '[' + state.sliceDoc(from, to).replace(/]/g, '\\]') + '](' + destination(raw) + ')'
  } else if (prefs.richPaste) {
    md = data.getData('text/x-inkfold-markdown')
    if (!md && html && html.length < 2_000_000) md = fromHtml(html)
    if (
      !md &&
      empty &&
      !html &&
      raw.length < 120000 &&
      state.doc.lineAt(from).length === 0 &&
      /[^\t\r\n]\t/.test(raw) &&
      /[\r\n]/.test(raw)
    ) {
      try {
        const table = tableFromSelection(raw, true)
        if (table) md = table + '\n\n'
      } catch {
        // Fall back to the editor's ordinary plain paste without losing text.
      }
    }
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
