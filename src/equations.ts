import type { Token } from 'markdown-it'

// Keep the original TeX on the output node. This document-scoped index is
// built from Markdown tokens, so code samples and front matter do not count.
type Target = { value: string; line: number }
type Entry = { source: string; prepared: string; numbers: string[] }
export type EquationIndex = {
  blocks: Map<number, Entry>
  labels: Map<string, Target | null>
}
export type EquationContext = { index: EquationIndex; line: number }

const environment =
  /^(\s*\\begin\s*\{(equation|alignat|align|gather|multline|flalign)(\*?)\})([\s\S]*)(\\end\s*\{\2\3\}\s*)$/
const references = /\\(eqref|ref)\s*\{([^{}\n]{1,128})\}/g
const label = /\\label\s*\{([^{}\n]{1,128})\}/g
const tag = /\\tag(\*?)\s*\{((?:[^{}]|\{[^{}]*\}){1,160})\}/
const isMathFence = (t: Token) => t.type === 'fence' && /^(math|katex)(?:\s|$)/i.test(t.info.trim())

// Only split at top-level AMS row boundaries. Nested matrices, \text{...},
// escaped control characters and TeX line comments may all contain "\\".
function rows(source: string, split: boolean, legacy = false) {
  const parts: [string, string][] = []
  let depth = 0,
    start = 0
  if (split) {
    const specials = /%[^\n]*|\\(begin|end)\s*\{[^{}]*\}|\\\\\*?(?:\s*\[[^\]\n]*\])?|\\newline\b|\\.|[{}]/g
    for (const m of source.matchAll(specials)) {
      if (m[1] === 'begin' || m[0] === '{') depth++
      else if (m[1] === 'end' || m[0] === '}') depth = Math.max(0, depth - 1)
      else if (!depth && (m[0].startsWith('\\\\') || (legacy && m[0] === '\\newline'))) {
        parts.push([source.slice(start, m.index), m[0] === '\\newline' ? '\\\\' : m[0]])
        start = m.index + m[0].length
      }
    }
  }
  parts.push([source.slice(start), ''])
  return parts
}

function uncomment(tex: string) {
  return tex.replace(/\\.|%[^\n]*/g, (s) => (s[0] === '%' ? '' : s))
}

// Preserve a single outer tag while optionally restoring legacy line breaks.
// Explicit environments and displaylines already control their own layout.
function legacyLines(tex: string) {
  if (/\\(?:begin|displaylines|substack)\b/.test(tex)) return tex
  const marker = tag.exec(tex)?.[0] || ''
  const parts = rows(marker ? tex.replace(marker, '') : tex, true, true)
  if (parts.length === 1) return tex
  const body = parts.map(([line, separator]) => line + separator).join('')
  return '\\begin{gathered}' + body + '\\end{gathered}' + marker
}

export function indexEquations(tokens: Token[], mode: string, breaks = false) {
  const index: EquationIndex = { blocks: new Map(), labels: new Map() }
  let counter = 0
  for (const t of tokens) {
    if (!t.map || (t.type !== 'math_display' && !isMathFence(t))) continue
    const source = t.content
    if (source.length > 8192) continue
    const line = t.map[0] + 1
    const expression = uncomment(source)
    const match = environment.exec(expression)
    const name = match?.[2] || ''
    const automatic = mode === 'all' || (mode === 'ams' && !!match && !match[3])
    const numbers: string[] = []
    const body = match?.[4] ?? expression
    const result = rows(body, !!name && name !== 'equation' && name !== 'multline')
      .map(([raw, separator]) => {
        const labels = Array.from(raw.matchAll(label), (m) => m[1].trim())
        const manual = tag.exec(raw)
        const muted = /\\(?:notag|nonumber)\b/.test(raw)
        let code = raw.replace(label, '').replace(/\\(?:notag|nonumber)\b/g, '')
        let value = manual?.[2]?.trim() || ''
        if (!manual && !muted && automatic && code.trim()) {
          value = String(++counter)
          code += '\\tag{' + value + '}'
        }
        if (value) numbers.push(value)
        for (const key of labels) {
          if (key) index.labels.set(key, !value || index.labels.has(key) ? null : { value, line })
        }
        return code + separator
      })
      .join('')
    // Suppress independent per-expression counters in KaTeX and MathJax.
    // We insert explicit tags for the rows that need them above.
    const prepared = match
      ? '\\begin{' + name + '*}' + result + '\\end{' + name + '*}'
      : breaks
        ? legacyLines(result)
        : result
    index.blocks.set(line, { source, prepared, numbers })
  }
  return index
}

export function prepareEquation(raw: string, display: boolean, context?: EquationContext) {
  const entry = display ? context?.index.blocks.get(context.line) : undefined
  const block = entry?.source.trim() === raw.trim() ? entry : undefined
  let unresolved = false
  let target = 0
  const tex = (block?.prepared ?? raw).replace(references, (whole, kind, key: string) => {
    const found = context?.index.labels.get(key.trim())
    // Only interpolate plain tag text. A referenced TeX command, raw HTML,
    // duplicate label or unnumbered equation can never inject a second macro.
    if (!found || !/^[\p{L}\p{N} .,:+()=\-–/]{1,96}$/u.test(found.value)) {
      unresolved = true
      return '\\text{??}'
    }
    if (!display && raw.trim() === whole) target = found.line
    return '\\text{' + (kind === 'eqref' ? '(' + found.value + ')' : found.value) + '}'
  })
  return {
    tex,
    target,
    unresolved,
    line: block?.numbers.length && context ? context.line : 0,
    numbers: block?.numbers.join(',') || '',
  }
}
