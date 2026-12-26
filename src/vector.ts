import fields from './vector-fields.json'
import { completeFormula } from './math-compat'

const namespace = 'http://www.w3.org/2000/svg'
const prefix = 'data:image/svg+xml;charset=utf-8,'
const elements = new Set(fields.elements.split(' '))
const geometry = new Set(fields.attributes.split(' '))
const presentation = new Set(fields.presentation.split(' '))
const limit = 8 * 1024 * 1024
const unsupported = '这幅图无法安全转换为独立 SVG，请改用 PNG 或 JPEG。'
const localPaint = /^url\(#[\w.:-]+\)$/
function checked(value: string) {
  if (
    /[\\@{};<>]|\/\*|:\/\/|(?:data|javascript):/i.test(value) ||
    (/url\s*\(/i.test(value) && !localPaint.test(value))
  )
    throw Error(unsupported)
  return value
}

// Only custom properties enter the probe. No SVG node, stylesheet or
// selector from a document is ever attached to the editor.
function styleResolver() {
  const host = document.createElement('span')
  host.hidden = true
  const probe = document.createElement('span')
  host.attachShadow({ mode: 'closed' }).append(probe)
  document.body.append(host)
  const palette = new Map<string, string>()
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  function resolve(value: string, key: string) {
    value = checked(value).trim()
    if (/var\s*\(/i.test(value)) {
      probe.style.setProperty('--ink-value', value)
      value = checked(getComputedStyle(probe).getPropertyValue('--ink-value')).trim()
      probe.style.removeProperty('--ink-value')
      if (!value || /var\s*\(/i.test(value)) throw Error(unsupported)
    }
    // Turn Mermaid's relative CSS colors into portable sRGB paints.
    if (
      ctx &&
      ['fill', 'stroke', 'color', 'stop-color'].includes(key) &&
      value.includes('(') &&
      !localPaint.test(value)
    ) {
      const known = palette.get(value)
      if (known) return known
      if (!CSS.supports('color', value)) throw Error(unsupported)
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      const paint =
        a === 255 ? 'rgb(' + [r, g, b].join(',') + ')' : 'rgba(' + [r, g, b, a / 255].join(',') + ')'
      palette.set(value, paint)
      return paint
    }
    return value
  }
  function enter(el: SVGElement) {
    const previous = new Map<string, string>()
    for (const key of el.style) {
      if (!/^--(?:_[\w-]+|mermaid-[\w-]+)$/.test(key)) continue
      const value = checked(el.style.getPropertyValue(key))
      if (/url\s*\(/i.test(value)) throw Error(unsupported)
      previous.set(key, probe.style.getPropertyValue(key))
      probe.style.setProperty(key, value)
    }
    return () => {
      for (const [key, value] of previous) probe.style.setProperty(key, value)
    }
  }
  return { resolve, enter, remove: () => host.remove() }
}

function rebuild(raw: string) {
  if (raw.length > limit || /<!DOCTYPE|<\?/i.test(raw)) throw Error(unsupported)
  const input = new DOMParser().parseFromString(raw, 'image/svg+xml')
  const root = input.documentElement as unknown as SVGSVGElement
  if (root.localName !== 'svg' || input.querySelector('parsererror')) throw Error(unsupported)
  const box = (root.getAttribute('viewBox') || '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) throw Error(unsupported)
  const resolver = styleResolver()
  let count = 0
  function copy(node: SVGElement, depth: number): SVGElement {
    const tag = node.localName === 'a' ? 'g' : node.localName
    if (node.namespaceURI !== namespace || !elements.has(tag) || depth >= 128 || ++count > 100_000)
      throw Error(unsupported)
    const out = document.createElementNS(namespace, tag) as SVGElement
    const leave = resolver.enter(node)
    for (const { name, value } of node.attributes) {
      if (name === 'xmlns') continue
      if (geometry.has(name) || presentation.has(name)) out.setAttribute(name, resolver.resolve(value, name))
    }
    for (const name of node.style) {
      if (presentation.has(name))
        out.setAttribute(name, resolver.resolve(node.style.getPropertyValue(name), name))
    }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) out.append(copy(child as SVGElement, depth + 1))
      else if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE)
        out.append(document.createTextNode(child.textContent ?? ''))
    }
    leave()
    return out
  }
  try {
    const svg = copy(root, 0)
    // SVG percentages depend on a parent document. Give a standalone
    // diagram its intrinsic size, leaving nested equation viewports intact.
    for (const [attr, size] of [
      ['width', box[2]],
      ['height', box[3]],
    ] as const) {
      const value = svg.getAttribute(attr) || ''
      const n = /^[\d.]+(?:px)?$/.test(value) ? parseFloat(value) : size
      if (!(n > 0 && n <= 50000)) throw Error(unsupported)
      svg.setAttribute(attr, String(n))
    }
    return new XMLSerializer().serializeToString(svg)
  } finally {
    resolver.remove()
  }
}

async function visible(svg: string) {
  const img = new Image()
  img.src = prefix + encodeURIComponent(svg)
  await img.decode()
  const scale = Math.min(2, 1024 / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return false
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true
  return false
}

export async function vectorBytes(element: HTMLElement) {
  let img = element.querySelector('img')
  if (element.matches('.math') && !img) {
    // Use the processed TeX (including resolved numbers) without changing
    // the rendered KaTeX or the user's original source annotation.
    const proxy = element.cloneNode(false) as HTMLElement
    await completeFormula(proxy)
    img = proxy.querySelector('img')
  }
  if (!img?.src.startsWith(prefix)) throw Error(unsupported)
  const svg = rebuild(decodeURIComponent(img.src.slice(prefix.length)))
  const bytes = new TextEncoder().encode(svg)
  if (bytes.length > limit) throw Error('矢量图超过 8 MiB，请改用 PNG 或 JPEG。')
  if (!(await visible(svg).catch(() => false))) throw Error(unsupported)
  return bytes
}
