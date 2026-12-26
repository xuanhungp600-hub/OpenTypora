import DOMPurify from 'dompurify'

type Formula = { vector: string; mml: string }
let worker: Worker | undefined
let idle: number | undefined
let previous = Promise.resolve()
const results = new Map<string, Promise<Formula>>()
export function clearFormulaCache() {
  results.clear()
}

const mathNamespace = 'http://www.w3.org/1998/Math/MathML'

// In multi-line AMS output, KaTeX puts the visible tag in its HTML layout
// and leaves an empty MathML cell for a CSS counter. Readers of standalone
// MathML, including unstyled HTML and clipboard clients, have no such CSS.
export function restoreMathLabels(root: HTMLElement) {
  for (const block of root.querySelectorAll('.math-display[data-equation]')) {
    const slots = block.querySelectorAll('math mtd.mml-eqn-num:empty')
    if (!slots.length) continue
    const rows = block.querySelectorAll('.katex-tag > .vlist-t > .vlist-r:first-child > .vlist > span')
    const values = Array.from(rows, (r) => r.textContent?.replaceAll('\u200b', '').trim()).filter(Boolean)
    if (values.length !== slots.length) continue
    slots.forEach((slot, i) => {
      const label = document.createElementNS(mathNamespace, 'mtext')
      label.textContent = values[i]!
      slot.removeAttribute('class')
      slot.append(label)
    })
  }
}

function stop() {
  worker?.terminate()
  worker = undefined
}
function typeset(tex: string, display: boolean) {
  const key = Number(display) + tex
  const cached = results.get(key)
  if (cached) return cached
  const job = previous.then(
    () =>
      new Promise<Formula>((resolve, reject) => {
        clearTimeout(idle)
        worker ??= new Worker(new URL('./math-worker.ts', import.meta.url), {
          type: 'module',
          name: 'InkFold Math',
        })
        const fail = (message: string) => {
          window.clearTimeout(limit)
          stop()
          reject(Error(message))
        }
        const limit = window.setTimeout(() => fail('公式排版超时'), 5500)
        worker.onerror = (e) => {
          e.preventDefault()
          fail(e.message || '本地公式引擎加载失败')
        }
        worker.onmessage = ({ data }) => {
          window.clearTimeout(limit)
          idle = window.setTimeout(stop, 120000)
          if (data.error) reject(Error(data.error))
          else resolve(data)
        }
        worker.postMessage({ tex, display })
      }),
  )
  previous = job.then(
    () => {},
    () => {
      results.delete(key)
    },
  )
  if (results.size >= 24) results.delete(results.keys().next().value!)
  results.set(key, job)
  return job
}

// SVG is displayed as an isolated image. An inert MathML tree preserves
// accessibility, clipboard interchange and the original TeX annotation.
export async function completeFormula(node: HTMLElement) {
  const tex = node.dataset.tex || ''
  const typesetting = node.dataset.typeset || tex
  delete node.dataset.typeset
  try {
    if (
      !tex ||
      tex.length > 8192 ||
      typesetting.length > 16384 ||
      /\\(?:require|href|url|includegraphics|html\w*|style|class|cssId|setOptions)\b/i.test(typesetting)
    )
      throw Error('不支持该公式指令或长度')
    const display = node.classList.contains('math-display')
    const { vector, mml } = await typeset(typesetting, display)
    const clean = DOMPurify.sanitize(vector, {
      ALLOWED_TAGS: [
        'svg',
        'g',
        'path',
        'rect',
        'text',
        'tspan',
        'line',
        'polygon',
        'polyline',
        'circle',
        'ellipse',
        'defs',
        'clippath',
      ],
      ALLOWED_ATTR: [
        'xmlns',
        'viewBox',
        'width',
        'height',
        'd',
        'x',
        'y',
        'x1',
        'x2',
        'y1',
        'y2',
        'cx',
        'cy',
        'r',
        'rx',
        'ry',
        'points',
        'transform',
        'stroke',
        'stroke-width',
        'stroke-dasharray',
        'fill',
        'color',
        'font-size',
        'font-family',
        'font-style',
        'font-weight',
        'text-anchor',
        'preserveAspectRatio',
      ],
      ALLOW_DATA_ATTR: false,
    })
    const svg = new DOMParser().parseFromString(clean, 'image/svg+xml').documentElement
    if (svg.localName !== 'svg' || !svg.querySelector('path,rect,text,line')) throw Error('无法生成公式图形')
    // MathJax aligns the expression and its number via nested SVG viewports
    // only one unit wide. Keep the glyphs visible inside the outer image.
    for (const part of svg.querySelectorAll('svg')) part.setAttribute('overflow', 'visible')
    for (const n of [svg, ...svg.querySelectorAll('*')]) {
      for (const a of [...n.attributes]) if (/url\s*\(/i.test(a.value)) n.removeAttribute(a.name)
    }
    const img = new Image()
    img.className = 'ink-math-image'
    img.alt = tex
    const w = svg.getAttribute('width') || '',
      h = svg.getAttribute('height') || ''
    if (/^[\d.]+ex$/.test(w) && /^[\d.]+ex$/.test(h)) {
      const width = parseFloat(w),
        height = parseFloat(h)
      if (!(width > 0 && height > 0 && width <= 1200 && height <= 500)) throw Error('公式尺寸过大')
      svg.setAttribute('width', String(Math.ceil(width * 8)))
      svg.setAttribute('height', String(Math.ceil(height * 8)))
      img.style.width = w
      img.style.height = h
      const align = vector.match(/vertical-align:\s*(-?[\d.]+ex)/)
      if (align) img.style.verticalAlign = align[1]
    }
    img.src =
      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await img.decode()
    const holder = document.createElement('span')
    holder.className = 'ink-mathml'
    holder.innerHTML = DOMPurify.sanitize(mml, {
      USE_PROFILES: { mathMl: true },
      ADD_TAGS: ['menclose', 'mpadded', 'mspace', 'semantics', 'mlabeledtr', 'mstyle'],
      ADD_ATTR: ['display', 'mathvariant', 'stretchy', 'xmlns'],
      FORBID_ATTR: ['href', 'style', 'src', 'id'],
      ALLOW_DATA_ATTR: false,
    })
    const math = holder.querySelector('math')
    if (!math) throw Error('MathML 不可用')
    for (const letter of math.querySelectorAll('[mathvariant^="-bboldx"]'))
      letter.setAttribute('mathvariant', 'double-struck')
    // The SVG extension supplies its own private glyphs. Other MathML readers
    // need ordinary Unicode arrows, while the annotation keeps the full TeX.
    const arrows: Record<string, string> = {
      '\ue408': '⇌',
      '\ue409': '⇌',
      '\ue40a': '⇌',
      '\ue428': '⟵',
      '\ue429': '⟶',
      '\ue42a': '⟷',
      '\ue42b': '⇆',
      '\ue42c': '←',
      '\ue42d': '→',
      '\ue42e': '↔',
    }
    for (const operator of math.querySelectorAll('mo')) {
      const value = operator.textContent || ''
      if (Object.hasOwn(arrows, value)) {
        operator.textContent = arrows[value]
        operator.removeAttribute('mathvariant')
      }
    }
    const el = (name: string) => document.createElementNS(mathNamespace, name)
    // MathML Core browsers do not lay out legacy labelled rows. Put the
    // label in an ordinary final cell and leave the original TeX intact.
    for (const labelled of math.querySelectorAll('mlabeledtr')) {
      const label = labelled.firstElementChild
      if (!label) continue
      const row = el('mtr')
      row.append(...labelled.children, label)
      labelled.replaceWith(row)
    }
    const semantic = el('semantics'),
      row = el('mrow'),
      annotation = el('annotation')
    row.append(...math.childNodes)
    annotation.setAttribute('encoding', 'application/x-tex')
    annotation.textContent = tex
    semantic.append(row, annotation)
    math.append(semantic)
    if (display) math.setAttribute('display', 'block')
    node.replaceChildren(holder, img)
    node.dataset.engine = 'mathjax'
    if (!node.classList.contains('math-unresolved')) node.removeAttribute('title')
  } catch (error) {
    node.classList.add('math-error')
    node.title = String(error).slice(0, 240)
    node.textContent = tex
  } finally {
    node.classList.remove('math-pending')
  }
}
