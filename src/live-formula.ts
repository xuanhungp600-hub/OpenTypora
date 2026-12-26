import { syntaxTree } from '@codemirror/language'
import { showTooltip } from '@codemirror/view'
import { render, renderInline } from './render'

// An overlay keeps the TeX source and its caret in place while the result
// changes size. Reuse the exact rendering and input limits from the exporter.
export const formulaPreview = showTooltip.compute(['doc', 'selection'], (state) => {
  const { head, empty } = state.selection.main
  if (!empty || state.selection.ranges.length > 1) return null
  const node = syntaxTree(state).resolve(head)
  const block = node.name === 'BlockMath'
  if (!block && node.name !== 'InlineFormula') return null
  if (node.to - node.from > 8192) return null
  const source = state.sliceDoc(node.from, node.to).trimEnd()
  if (block && (source.length <= 4 || !source.endsWith(source[0] === '$' ? '$$' : '\\]'))) return null
  return {
    pos: head,
    above: true,
    create() {
      const dom = document.createElement('div')
      dom.className = 'if-math-preview prose'
      dom.setAttribute('aria-label', '公式预览')
      dom.innerHTML = block ? render(source) : renderInline(source)
      if (dom.querySelector('.math-error')) {
        dom.textContent = '公式尚未写完'
        dom.classList.add('if-pending')
      }
      return { dom, offset: { x: 0, y: 8 } }
    },
  }
})
