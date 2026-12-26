// This worker never accepts a URL or evaluates document scripts. Only the
// compile-time list of local NewCM glyph modules may be loaded by MathJax.
import { mathjax } from '@mathjax/src/js/mathjax.js'
import { TeX } from '@mathjax/src/js/input/tex.js'
import { SVG } from '@mathjax/src/js/output/svg.js'
import { MathJaxBboldxFontExtension } from '@mathjax/mathjax-bboldx-font-extension/js/svg.js'
import { MathJaxMhchemFontExtension } from '@mathjax/mathjax-mhchem-font-extension/js/svg.js'
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js'
import { SerializedMmlVisitor } from '@mathjax/src/js/core/MmlTree/SerializedMmlVisitor.js'
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js'
import '@mathjax/src/js/input/tex/amscd/AmsCdConfiguration.js'
import '@mathjax/src/js/input/tex/bbox/BboxConfiguration.js'
import '@mathjax/src/js/input/tex/bboldx/BboldxConfiguration.js'
import '@mathjax/src/js/input/tex/begingroup/BegingroupConfiguration.js'
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import '@mathjax/src/js/input/tex/braket/BraketConfiguration.js'
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js'
import '@mathjax/src/js/input/tex/cases/CasesConfiguration.js'
import '@mathjax/src/js/input/tex/centernot/CenternotConfiguration.js'
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js'
import '@mathjax/src/js/input/tex/colortbl/ColortblConfiguration.js'
import '@mathjax/src/js/input/tex/empheq/EmpheqConfiguration.js'
import '@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js'
import '@mathjax/src/js/input/tex/extpfeil/ExtpfeilConfiguration.js'
import '@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js'
import '@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js'
import '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js'
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js'
import '@mathjax/src/js/input/tex/physics/PhysicsConfiguration.js'
import '@mathjax/src/js/input/tex/textcomp/TextcompConfiguration.js'
import '@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js'
import '@mathjax/src/js/input/tex/unicode/UnicodeConfiguration.js'
import '@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js'
import '@mathjax/src/js/input/tex/verb/VerbConfiguration.js'

const fonts = import.meta.glob('/node_modules/@mathjax/mathjax-newcm-font/mjs/svg/dynamic/*.js')
mathjax.asyncLoad = (file: string) => {
  const match = /^@mathjax\/mathjax-newcm-font\/svg\/dynamic\/([\w-]+\.js)$/.exec(file)
  const load = match && fonts['/node_modules/@mathjax/mathjax-newcm-font/mjs/svg/dynamic/' + match[1]]
  if (!load) throw Error('公式字形不在本地资源中')
  return load()
}
const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const visitor = new SerializedMmlVisitor()
const packages = [
  'base',
  'ams',
  'amscd',
  'bbox',
  'bboldx',
  'begingroup',
  'boldsymbol',
  'braket',
  'cancel',
  'cases',
  'centernot',
  'color',
  'colortbl',
  'empheq',
  'enclose',
  'extpfeil',
  'gensymb',
  'mathtools',
  'mhchem',
  'newcommand',
  'physics',
  'textcomp',
  'textmacros',
  'unicode',
  'upgreek',
  'verb',
]
self.onmessage = async ({ data }) => {
  try {
    const { tex, display } = data
    // Each job gets its own command, counter and label scope.
    const input = new TeX({ packages, maxBuffer: 16384, maxMacros: 1000 })
    // A standalone image cannot use MathJax's inline HTML break nodes.
    // Keep the whole expression in a single viewport, including every
    // operand after +, =, arrows and similar line-breaking operators.
    const output = new SVG({ fontCache: 'none', linebreaks: { inline: false } })
    output.addExtension(MathJaxBboldxFontExtension)
    output.addExtension(MathJaxMhchemFontExtension)
    const engine = mathjax.document('', {
      InputJax: input,
      OutputJax: output,
    })
    const ex = 8
    const rendered = await engine.convertPromise(tex, { display, ex })
    const roots = adaptor.tags(rendered, 'svg').filter((node) => adaptor.parent(node) === rendered)
    if (roots.length !== 1) throw Error('公式图形需要多个画布，已保留源码。')
    const svg = roots[0]
    const mml = visitor.visitTree(input.parseOptions.root)
    if (!svg || /<merror\b/.test(mml)) throw Error('公式语法未完成或不支持')
    // Labelled rows normally rely on a full-width HTML host and MathJax's
    // global stylesheet. An isolated image has neither. Give it an intrinsic
    // viewport using the engine's measured width and the same ex scale.
    if (adaptor.getAttribute(svg, 'width') === '100%') {
      const width = adaptor.getStyle(svg, 'min-width')
      const height = adaptor.getAttribute(svg, 'height')
      if (!/^[\d.]+ex$/.test(width) || !/^[\d.]+ex$/.test(height)) throw Error('公式宽度无效')
      const w = parseFloat(width) + 1
      const h = parseFloat(height)
      if (!(w > 1 && w <= 1200 && h > 0 && h <= 500)) throw Error('公式尺寸过大')
      adaptor.setAttribute(svg, 'width', w + 'ex')
      adaptor.setAttribute(svg, 'viewBox', '0 0 ' + w * ex + ' ' + h * ex)
    }
    const vector = adaptor.outerHTML(svg)
    if (vector.length > 2_000_000 || mml.length > 500000) throw Error('公式过大')
    self.postMessage({ vector, mml })
  } catch (error) {
    self.postMessage({ error: String(error).slice(0, 200) })
  }
}
