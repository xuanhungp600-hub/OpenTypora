// Legacy sequence and flow notation is converted to a constrained, local
// Mermaid graph. User labels never become node IDs, links or directives.
const safe = (s: string) =>
  s
    .trim()
    .replace(/&/g, '＆')
    .replace(/["<>;{}#%]/g, (c) => '#' + c.charCodeAt(0) + ';')
    .replace(/\\n/g, '<br/>')
const linesOf = (s: string) =>
  s
    .replace(/\r/g, '')
    .split('\n')
    .map((t) => t.trim())
    .filter((t) => t && !t.startsWith('#') && !t.startsWith('//'))
const bad = (line: string) => new Error('无法解析图表行「' + line.slice(0, 80) + '」')
export function legacySequence(source: string) {
  const actors = new Map<string, string>(),
    ops: string[] = []
  const actor = (name: string) => {
    name = name.trim()
    if (!name) throw bad(name)
    if (!actors.has(name)) actors.set(name, 'P' + actors.size)
    return actors.get(name)!
  }
  let title = ''
  for (const line of linesOf(source)) {
    if (/^title\s*:/i.test(line)) {
      title = safe(line.slice(line.indexOf(':') + 1))
      continue
    }
    const declaration = /^participant\s+(.+)$/i.exec(line)
    if (declaration) {
      actor(declaration[1])
      continue
    }
    const note = /^note\s+(left of|right of|over)\s+([^:]+):\s*(.*)$/i.exec(line)
    if (note) {
      ops.push(
        'Note ' +
          note[1].toLowerCase() +
          ' ' +
          note[2].split(',').map(actor).join(',') +
          ': ' +
          safe(note[3]),
      )
      continue
    }
    const message = /^(.+?)\s*(--?>>?)\s*([^:]+?)\s*:\s*(.*)$/.exec(line)
    if (!message) throw bad(line)
    const [, from, arrow, to, body] = message
    // In the old dialect a single tip is a filled arrowhead.
    const mapped = (arrow.startsWith('--') ? '--' : '-') + (arrow.endsWith('>>') ? '>' : '>>')
    ops.push(actor(from) + mapped + actor(to) + ': ' + (safe(body) || ' '))
  }
  if (!actors.size) throw new Error('序列图缺少参与者')
  return [
    'sequenceDiagram',
    title ? 'title ' + title : '',
    ...Array.from(actors, ([name, id]) => 'participant ' + id + ' as ' + safe(name)),
    ...ops,
  ].join('\n')
}
export function legacyFlow(source: string) {
  const shapes: Record<string, [string, string]> = {
    start: ['([', '])'],
    end: ['([', '])'],
    operation: ['[', ']'],
    subroutine: ['[[', ']]'],
    condition: ['{', '}'],
    inputoutput: ['[/', '/]'],
    input: ['[/', '/]'],
    output: ['[\\', '\\]'],
    parallel: ['{{', '}}'],
  }
  const nodes = new Map<string, { id: string; text: string }>(),
    links: string[] = []
  for (const line of linesOf(source)) {
    const def = /^([\w.-]+)\s*=>\s*([a-z]+)\s*:\s*(.+)$/i.exec(line)
    if (!def) {
      links.push(line)
      continue
    }
    const kind = def[2].toLowerCase()
    if (!Object.hasOwn(shapes, kind)) throw bad(line)
    const [left, right] = shapes[kind]
    const id = 'N' + nodes.size
    const text = safe(def[3].split(':>')[0].split('|')[0])
    nodes.set(def[1], { id, text: id + left + '"' + text + '"' + right })
  }
  if (!nodes.size) throw new Error('流程图缺少节点')
  const graph = ['flowchart TD', ...Array.from(nodes.values(), (v) => v.text)]
  for (const link of links) {
    const chain = link.split(/\s*->\s*/).map((part) => {
      const ref = /^([\w.-]+)(?:\(([^)]*)\))?$/.exec(part)
      const node = ref && nodes.get(ref[1])
      if (!ref || !node) throw bad(part)
      const label = (ref[2] || '')
        .split(',')
        .map((t) => t.trim())
        .filter((s) => !/^(right|left|bottom|top|path\d*)$/i.test(s))[0]
      return { id: node.id, label: label ? safe(label) : '' }
    })
    if (chain.length < 2) throw bad(link)
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1],
        b = chain[i]
      graph.push(a.id + ' -->' + (a.label ? '|"' + a.label + '"|' : '') + ' ' + b.id)
    }
  }
  return graph.join('\n')
}
