// Parse only self-contained HTML fragments. Never mount the source tree.
// Rebuild structural HTML with known attributes and render media on request.
import { filename, folder, invoke } from './bridge'
import { esc } from './ui'
const known = new Set(
  'div p center section article blockquote h1 h2 h3 h4 h5 h6 table thead tbody tfoot th tr td caption pre code kbd ul ol li b strong u i em del s mark sup sub small ruby rt rp br wbr hr details summary a span img'.split(
    ' ',
  ),
)
export const mediaExtensions = [
  'mp4',
  'm4v',
  'webm',
  'ogv',
  'mp3',
  'wav',
  'm4a',
  'ogg',
  'oga',
  'flac',
  'weba',
]
export const blockStart = /^<(video|audio|iframe|details|table|center|div|p|pre|section|article)(?=[\s>])/i
// Both the live editor and the Markdown renderer use identical bounds.
// Expand a block across blank lines only if its own closing tag is present.
export function endOfBlock(start: number, limit: number, read: (i: number) => string) {
  const element = blockStart.exec(read(start).trimStart())?.[1].toLowerCase()
  if (!element) return -1
  const tags = new RegExp('<(/?)' + element + '(?=[\\s>])[^>]*>', 'gi')
  let depth = 0,
    size = 0
  for (let i = start; i < Math.min(start + 500, limit); i++) {
    const current = read(i).trimEnd()
    if ((size += current.length + 1) > 120000) break
    for (const tag of current.matchAll(tags)) {
      depth += tag[1] ? -1 : 1
      if (depth < 0) return -1
    }
    if (depth === 0 && current.toLowerCase().endsWith('</' + element + '>')) return i
  }
  return -1
}
const url = (v: string) => /^https?:\/\/[^\s<>"']+$/i.test(v)
const local = (v: string) => v.length <= 4096 && !!v && !/^[\\/]|^[a-z][\w+.-]*:|[\x00-\x1f]/i.test(v)
const caption = (name: string) => {
  try {
    return decodeURIComponent(filename(name))
  } catch {
    return filename(name)
  }
}

export function mediaMarkdown(doc: string, file: string) {
  const parent = folder(doc)
  if (!parent || !file.toLowerCase().startsWith(parent.toLowerCase()))
    throw Error('请先把媒体放在文档目录或其子目录中。')
  const relative = file.slice(parent.length).split(/[\\/]/).map(encodeURIComponent).join('/')
  const ext = relative.split('.').at(-1)?.toLowerCase() || ''
  if (!mediaExtensions.includes(ext)) throw Error('暂不支持此媒体格式。')
  const kind = ['mp4', 'm4v', 'webm', 'ogv'].includes(ext) ? 'video' : 'audio'
  return '<' + kind + ' controls src="' + relative + '"></' + kind + '>'
}
function mediaMarkup(el: Element, kind: string) {
  const src = (el.getAttribute('src') || el.querySelector('source[src]')?.getAttribute('src') || '').trim()
  const title = (el.getAttribute('title') || '').trim().slice(0, 140)
  if (url(src))
    return (
      '<p class="external-media"><a href="' +
      esc(src) +
      '">' +
      esc(title || '打开外部媒体 · ' + new URL(src).hostname) +
      '</a></p>'
    )
  if (kind === 'iframe' || !local(src)) return ''
  const width = el.getAttribute('width') || ''
  return (
    '<figure class="ink-media" data-kind="' +
    kind +
    '" data-media="' +
    esc(src) +
    '"' +
    (/^[1-9]\d{1,3}$/.test(width) ? ' data-width="' + width + '"' : '') +
    '><figcaption>' +
    esc(title || caption(src)) +
    '</figcaption></figure>'
  )
}
export function safeBlock(raw: string, renderBody: (md: string) => string) {
  const template = document.createElement('template')
  template.innerHTML = raw
  const node = template.content.firstElementChild
  if (
    !node ||
    template.content.childElementCount !== 1 ||
    [...template.content.childNodes].some((n) => n !== node && n.textContent?.trim())
  )
    return ''
  const kind = node.localName
  if (['audio', 'video', 'iframe'].includes(kind)) {
    try {
      return mediaMarkup(node, kind)
    } catch {
      return ''
    }
  }
  if (kind === 'details') {
    const parts = /^<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>\s*$/i.exec(
      raw,
    )
    if (parts) {
      return (
        '<details' +
        (node.hasAttribute('open') ? ' open' : '') +
        '><summary>' +
        esc(node.querySelector('summary')?.textContent?.trim() || '详细信息') +
        '</summary>' +
        renderBody(parts[2].trim()) +
        '</details>'
      )
    }
  }
  let count = 0
  function rebuild(n: Node, level: number): string {
    if (level > 38 || ++count > 8000) throw Error('HTML 区块过于复杂')
    if (n.nodeType === Node.TEXT_NODE) return esc(n.textContent || '')
    if (n.nodeType !== Node.ELEMENT_NODE) return ''
    const el = n as HTMLElement
    const name = el.localName
    if (['script', 'style', 'iframe', 'object', 'embed', 'form', 'template', 'svg'].includes(name)) return ''
    if (!known.has(name)) return esc(el.textContent || '')
    const get = (k: string) => el.getAttribute(k) || ''
    if (name === 'img') {
      const src = get('src')
      return local(src)
        ? '<img data-image="' + esc(src) + '" alt="' + esc(get('alt')) + '">'
        : esc(get('alt'))
    }
    if (name === 'br' || name === 'hr' || name === 'wbr') return '<' + name + '>'
    let attrs = ''
    const align = get('align') || el.style?.textAlign
    if (align && /^(left|right|center|justify)$/.test(align)) attrs += ' style="text-align:' + align + '"'
    if (name === 'a') {
      const href = get('href')
      if (url(href) || local(href) || /^mailto:[^\s"<>]+$/i.test(href)) attrs += ' href="' + esc(href) + '"'
    }
    if (name === 'th' || name === 'td')
      for (const k of ['colspan', 'rowspan'])
        if (/^[1-9]\d?$/.test(get(k))) attrs += ' ' + k + '="' + get(k) + '"'
    if (name === 'details' && el.hasAttribute('open')) attrs += ' open'
    return (
      '<' +
      name +
      attrs +
      '>' +
      Array.from(el.childNodes, (child) => rebuild(child, level + 1)).join('') +
      '</' +
      name +
      '>'
    )
  }
  try {
    return rebuild(node, 0)
  } catch {
    return ''
  }
}

export type MediaMode = 'interactive' | 'embed' | 'label'
export async function localMedia(root: HTMLElement, path: string | null, mode: MediaMode) {
  let budget = 64 * 1024 * 1024
  for (const item of root.querySelectorAll<HTMLElement>('figure.ink-media[data-media]')) {
    const kind = item.dataset.kind === 'video' ? 'video' : 'audio'
    const label = kind === 'video' ? '视频' : '音频'
    const src = item.dataset.media || ''
    const title = item.querySelector('figcaption')
    if (!title) continue
    const insert = async () => {
      if (!path || !local(src)) throw Error('请保存文档并使用本地相对路径。')
      const data = await invoke<string>('read_media', { src, path })
      if (!data.startsWith('data:' + kind + '/')) throw Error('音视频类型与标签不一致。')
      if (mode === 'embed' && (budget -= data.length) < 0) throw Error('文档内嵌音视频合计超过 48 MiB。')
      const player = document.createElement(kind)
      player.controls = true
      player.preload = 'metadata'
      if (player instanceof HTMLVideoElement && item.dataset.width) player.width = Number(item.dataset.width)
      player.src = data
      player.addEventListener(
        'error',
        () => {
          title.textContent = label + '无法解码 · ' + caption(src)
        },
        { once: true },
      )
      item.replaceChildren(player, title)
    }
    if (mode === 'embed') {
      await insert()
      continue
    }
    title.textContent = label + ' · ' + title.textContent
    if (mode === 'label') continue
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = '载入' + label
    btn.onclick = async (e) => {
      e.preventDefault()
      e.stopPropagation()
      btn.disabled = true
      try {
        await insert()
      } catch (err) {
        title.textContent = String(err)
        btn.textContent = '重试'
        btn.disabled = false
      }
    }
    item.append(btn)
  }
}
