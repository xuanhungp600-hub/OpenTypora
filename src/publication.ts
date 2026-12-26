// A deliberately small subset of YAML for publishing. Only top-level text
// and flat lists are used. No paths, commands, tags, includes or HTML input.
export type Publication = Partial<
  Record<
    | 'title'
    | 'author'
    | 'description'
    | 'subject'
    | 'keywords'
    | 'tags'
    | 'date'
    | 'header'
    | 'footer'
    | 'lang',
    string
  >
>
const supported = /^(?:title|author|description|subject|keywords|tags|date|header|footer|lang)$/
function scalar(text: string): string | undefined {
  text = text.trim()
  if (text.startsWith('"')) {
    try {
      const v = JSON.parse(text)
      return typeof v === 'string' ? v : undefined
    } catch {
      return
    }
  }
  if (text.startsWith("'")) return text.endsWith("'") ? text.slice(1, -1).replace(/''/g, "'") : undefined
  if (text.startsWith('[') && text.endsWith(']')) {
    const items = text.slice(1, -1).split(',')
    if (items.some((v) => /[[\]{}]/.test(v))) return
    return items.map(scalar).filter(Boolean).join(', ')
  }
  if (/^[!&*|>{[\]]/.test(text)) return
  return text.replace(/\s+#.*$/, '').trim()
}
export function publication(markdown: string, enabled: boolean): Publication {
  const fields: Publication = {}
  if (!enabled || !markdown.startsWith('---')) return fields
  const yaml = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(markdown.slice(0, 32768))?.[1]
  if (!yaml) return fields
  const lines = yaml.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^([a-z]+):(?:[ \t]+(.*))?$/.exec(lines[i])
    if (!m || !supported.test(m[1])) continue
    const key = m[1] as keyof Publication
    let value = scalar(m[2] || '')
    if (!value && !m[2] && ['author', 'tags', 'keywords'].includes(key)) {
      const items: string[] = []
      while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) {
        const next = scalar(lines[++i].replace(/^\s*-\s+/, ''))
        if (next) items.push(next)
      }
      value = items.join(', ')
    }
    if (value !== undefined) fields[key] = value.replace(/[\x00-\x1f]+/g, ' ').slice(0, 1024)
  }
  fields.keywords ||= fields.tags
  return fields
}
export function variables(value: string, title: string, meta: Publication) {
  return value.replace(
    /\$?\{(title|author|subject|description|date|keywords|pageNo|pageCount|page|pages)\}/g,
    (_, key: string) => {
      if (key === 'pageNo' || key === 'page') return '{page}'
      if (key === 'pageCount' || key === 'pages') return '{pages}'
      if (key === 'title') return meta.title || title
      if (key === 'date') return meta.date || new Date().toLocaleDateString()
      return meta[key as keyof Publication] || ''
    },
  )
}
