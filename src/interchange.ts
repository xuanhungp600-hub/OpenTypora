// Portable metadata attached to visible content. No hidden document snapshots.
const language = /^(?:[a-z0-9_+#.-]{0,50}|text\/javascript)$/i
// Avoid materializing an array for every backtick in large source selections.
export function codeDelimiter(source: string, min = 3) {
  let width = min
  for (const run of source.matchAll(/`+/g)) width = Math.max(width, run[0].length + 1)
  return '`'.repeat(width)
}
export function blockText(source: string, lang = '') {
  const mark = codeDelimiter(source)
  return mark + (language.test(lang) ? lang : '') + '\n' + source + '\n' + mark
}
export const codeStyle = (lang = '') =>
  'InkCode_' +
  (language.test(lang) ? Array.from(lang, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('') : '')
export function codeLabel(id: string) {
  if (!/^InkCode_(?:[0-9a-f]{2}){0,50}$/.test(id)) return ''
  return id.slice(8).replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)))
}
export function diagramText(kind: string, source: string) {
  if (
    !/^(?:flow(?:chart)?|sequence|js-sequence-diagrams|mermaid)$/.test(kind) ||
    !source ||
    source.length > 50000
  )
    return ''
  return blockText(source, kind)
}
export function mathText(tex: string, display: boolean) {
  if (!tex) return ''
  if (display || tex.includes('\n'))
    return /^\s*\$\$\s*$/m.test(tex) ? blockText(tex, 'math') : '$$\n' + tex + '\n$$'
  return '$' + tex + '$'
}
export function inlineCode(source: string) {
  const mark = codeDelimiter(source, 1)
  const pad = /^`|`$|^ .* $/.test(source) ? ' ' : ''
  return mark + pad + source + pad + mark
}

export const alertLabels: Record<string, string> = {
  NOTE: '备注',
  TIP: '提示',
  IMPORTANT: '重要',
  WARNING: '警告',
  CAUTION: '注意',
}
export function quoteStyle(el: Element) {
  const type = el.className.match(/\balert-(note|tip|important|warning|caution)\b/i)?.[1].toUpperCase()
  return type ? 'InkAlert' + type : 'InkQuote'
}
export function asQuote(style: string, paragraph: string) {
  if (style === 'InkQuote') return paragraph.trim().replace(/^/gm, '> ')
  const type = style.slice('InkAlert'.length)
  if (!Object.hasOwn(alertLabels, type)) return paragraph
  const label = alertLabels[type]
  const body = paragraph.trim().replace(new RegExp('^(?:\\*\\*)?' + label + '(?:\\*\\*)?\\s*'), '')
  return '> [!' + type + ']\n' + body.replace(/^/gm, '> ')
}
export const noteId = (el: Element) =>
  el
    .querySelector('a')
    ?.getAttribute('href')
    ?.match(/^#fn(\d+)$/)?.[1] || ''
