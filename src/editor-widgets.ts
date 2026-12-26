import { tableOptions } from './table-options'
import { commitGrid, tableGestures } from './table-gestures'
import { esc, panel, dialog, error, icon, showPopup, popup, hidePopup, toast } from './ui'
import { codeCommand, fenceAt } from './code-tools'
import { EditorView, WidgetType } from '@codemirror/view'
import { render, renderInline, enhance, renderEpoch, type Definitions } from './render'
import type { EquationContext } from './equations'
import { editCell, parseTable, formatTable, reshape, type Operation } from './editor-table'

function reveal(view: EditorView, anchor: number) {
  view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: 'select.pointer' })
  view.focus()
}

function hydrate(dom: HTMLElement, view: EditorView, path: string | null) {
  void enhance(dom, path)
    .catch((error) => {
      dom.title = String(error)
    })
    .finally(() => {
      if (dom.isConnected) view.requestMeasure()
    })
}

export class NoteMark extends WidgetType {
  constructor(
    readonly label: string,
    readonly hint: string,
    readonly destination: number,
    readonly definition: boolean,
  ) {
    super()
  }
  eq(other: NoteMark) {
    return (
      this.label === other.label &&
      this.hint === other.hint &&
      this.destination === other.destination &&
      this.definition === other.definition
    )
  }
  toDOM(view: EditorView) {
    const mark = document.createElement(this.definition ? 'span' : 'sup')
    mark.className = 'if-note'
    mark.textContent = this.label
    mark.title = this.hint
    mark.onmousedown = (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      const start = view.posAtDOM(mark)
      const at = e.ctrlKey ? start + 2 : this.destination
      if (at >= 0 && at <= view.state.doc.length) reveal(view, at)
    }
    return mark
  }
}

export class TaskBox extends WidgetType {
  constructor(
    readonly done: boolean,
    readonly from: number,
  ) {
    super()
  }
  eq(other: TaskBox) {
    return this.done === other.done && this.from === other.from
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.tabIndex = -1
    box.className = 'if-task'
    box.checked = this.done
    box.setAttribute('aria-label', this.done ? '标记为未完成' : '标记为完成')
    box.onmousedown = (event) => event.preventDefault()
    box.onclick = () => {
      if (view.state.readOnly) {
        box.checked = this.done
        return
      }
      const at = this.from + 1
      if (/^\[[ xX]\]$/.test(view.state.sliceDoc(at - 1, at + 2))) {
        view.dispatch({
          changes: { from: at, to: at + 1, insert: box.checked ? 'x' : ' ' },
          userEvent: 'input.toggle',
        })
      }
    }
    return box
  }
}

export function enlarge(img: HTMLImageElement) {
  if (!img.naturalWidth || !img.src.startsWith('data:image/')) return
  const done = panel(img.alt || '查看原图', '<div id="largeImage"><img></div>', [], true)
  const copy = dialog.querySelector<HTMLImageElement>('#largeImage img')!
  copy.src = img.src
  copy.alt = img.alt
  copy.onclick = () => copy.classList.toggle('actual')
  void done
}

function pictureControls(view: EditorView, root: HTMLElement, img: HTMLImageElement, source: string) {
  const frame = document.createElement('span')
  frame.className = 'if-picture'
  img.replaceWith(frame)
  frame.append(img)
  const originalTitle = img.title
  img.title = '单击编辑 · Ctrl+单击查看原图 · 拖动右下角调整宽度'
  const grip = document.createElement('span')
  grip.className = 'if-grip'
  grip.title = '拖动缩放，保存为带宽度的 img 标签'
  frame.append(grip)
  grip.onpointerdown = (e) => {
    if (view.state.readOnly || e.button !== 0 || !img.naturalWidth) return
    e.stopPropagation()
    e.preventDefault()
    const pos = view.posAtDOM(root)
    const from = view.state.sliceDoc(pos, pos + source.length) === source ? pos : pos - source.length
    if (from < 0 || view.state.sliceDoc(from, from + source.length) !== source) return
    const before = img.style.width
    const start = img.width
    const original = view.state.doc
    const src = img.dataset.image
    if (!src) return
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove = (ev) => {
      img.style.width =
        Math.min(
          4096,
          Math.max(
            16,
            start + Math.round((ev.clientX - e.clientX) * (root.classList.contains('if-block') ? 2 : 1)),
          ),
        ) + 'px'
      view.requestMeasure()
    }
    const finish = () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null
      img.style.width = before
    }
    grip.onpointercancel = finish
    grip.onpointerup = () => {
      const width = img.width
      finish()
      if (view.state.readOnly || width === start || !root.isConnected || original !== view.state.doc) return
      const title = img.title && originalTitle ? ' title="' + esc(originalTitle) + '"' : ''
      const insert =
        '<img src="' + esc(src) + '" alt="' + esc(img.alt) + '"' + title + ' width="' + width + '">'
      view.dispatch({ changes: { from, to: from + source.length, insert }, userEvent: 'input.resize' })
      view.focus()
    }
  }
}

import { prefs } from './config'
const pendingFences = new WeakMap<HTMLElement, number>()
export class FencePreview extends WidgetType {
  readonly theme = [
    prefs.diagramTheme,
    prefs.mathEngine,
    prefs.equationNumbers,
    prefs.mathBreaks,
    renderEpoch,
  ].join('|')
  constructor(
    readonly source: string,
    readonly equations?: EquationContext,
  ) {
    super()
  }
  eq(other: FencePreview) {
    return (
      this.source === other.source &&
      this.theme === other.theme &&
      this.equations?.index === other.equations?.index &&
      this.equations?.line === other.equations?.line
    )
  }
  toDOM(view: EditorView) {
    const node = document.createElement('div')
    node.className = 'if-fence-preview prose'
    node.setAttribute('aria-label', '代码围栏实时预览')
    this.updateDOM(node, view)
    return node
  }
  updateDOM(node: HTMLElement, view: EditorView) {
    window.clearTimeout(pendingFences.get(node))
    const timer = window.setTimeout(async () => {
      if (!node.isConnected) return
      const buffer = document.createElement('div')
      try {
        buffer.innerHTML = render(this.source, undefined, undefined, this.equations)
        await enhance(buffer, null)
        if (node.isConnected && pendingFences.get(node) === timer) {
          node.replaceChildren(...buffer.childNodes)
          view.requestMeasure()
        }
      } catch (e) {
        if (node.isConnected && pendingFences.get(node) === timer) node.textContent = String(e).slice(0, 180)
      }
    }, 230)
    pendingFences.set(node, timer)
    return true
  }
  destroy(node: HTMLElement) {
    window.clearTimeout(pendingFences.get(node))
    pendingFences.delete(node)
  }
}
// Only widgets backed by one complete formula or diagram expose an edit
// range. Content inside tables and collapsed HTML has its own editing model.
export const visualRanges = new WeakMap<
  Element,
  () => { from: number; to: number; anchor: number } | undefined
>()
export class Fragment extends WidgetType {
  readonly presentation = [
    renderEpoch,
    prefs.codeNumbers,
    prefs.codeWrap,
    prefs.codeIndent,
    prefs.diagramTheme,
    prefs.autoLinks,
    prefs.exportBreaks,
    prefs.codeScheme,
    prefs.mathEngine,
    prefs.equationNumbers,
    prefs.mathBreaks,
    prefs.inlineMath,
    prefs.legacyMath,
  ].join('|')
  constructor(
    readonly text: string,
    readonly block: boolean,
    readonly path: string | null,
    readonly context?: string,
    readonly refs?: Definitions,
    readonly equations?: EquationContext,
  ) {
    super()
  }
  eq(other: Fragment) {
    return (
      this.presentation === other.presentation &&
      this.text === other.text &&
      this.block === other.block &&
      this.path === other.path &&
      this.context === other.context &&
      this.refs === other.refs &&
      this.equations?.index === other.equations?.index &&
      this.equations?.line === other.equations?.line
    )
  }
  toDOM(view: EditorView) {
    const root = document.createElement(this.block ? 'div' : 'span')
    root.className = 'prose ' + (this.block ? 'if-block' : 'if-inline')
    root.innerHTML =
      this.block && !(this.refs && this.text.startsWith('!['))
        ? render(this.text, this.context, this.refs, this.equations)
        : renderInline(this.text, this.refs, this.equations)
    root.querySelectorAll('details').forEach((d) => (d.ontoggle = () => view.requestMeasure()))
    root.addEventListener(
      'loadedmetadata',
      () => {
        if (root.isConnected) view.requestMeasure()
      },
      true,
    )
    root.title = root.querySelector('a') ? '单击编辑，Ctrl + 单击打开链接' : '单击编辑'
    // CodeMirror can reuse a widget after text before it has changed. Always
    // resolve its live position and check the source before acting on it.
    const startOfFragment = () => {
      if (!root.isConnected) return -1
      const position = view.posAtDOM(root)
      for (const at of [position, position - this.text.length])
        if (
          at >= 0 &&
          at + this.text.length <= view.state.doc.length &&
          view.state.sliceDoc(at, at + this.text.length) === this.text
        )
          return at
      return -1
    }
    const visual = root.querySelector(':scope > :is(.math, figure.diagram):only-child')
    if (visual)
      visualRanges.set(visual, () => {
        const from = startOfFragment()
        if (from < 0) return
        const offset =
          this.block && this.text.includes('\n')
            ? this.text.indexOf('\n') + 1
            : /^(?:\$\$|\\\(|\\\[)/.test(this.text)
              ? 2
              : 1
        return { from, to: from + this.text.length, anchor: from + offset }
      })
    const opener = this.block && /^ {0,3}(?:`{3,}|~{3,})[ \t]*([^\s]*)/.exec(this.text)
    const pre = opener && root.querySelector<HTMLElement>(':scope > pre.code-block:only-child')
    if (opener && pre) {
      root.classList.add('if-code-card')
      const tools = document.createElement('span')
      tools.className = 'if-code-quick'
      tools.setAttribute('role', 'group')
      tools.setAttribute('aria-label', '代码块工具')
      tools.innerHTML =
        '<button type="button" data-action="copyCode" title="复制代码块内容">复制</button>' +
        '<button type="button" data-action="codeLanguage" title="选择代码语言" aria-label="选择代码语言">' +
        esc(opener[1].slice(0, 50) || '代码语言') +
        icon('down', 13) +
        '</button>'
      tools.onmousedown = (e) => e.preventDefault()
      tools.onclick = (e) => {
        e.stopPropagation()
        const button = (e.target as Element).closest('button')
        const at = startOfFragment()
        if (button && at >= 0) codeCommand(view, button.dataset.action!, at + opener[0].length, button)
      }
      root.append(tools)
    }
    const image = root.querySelector<HTMLImageElement>('img[data-image]')
    if (image && /^(?:!\[|<img\s)/i.test(this.text)) pictureControls(view, root, image, this.text)
    root.onmousedown = (event) => {
      if (event.button !== 0) return
      const target = event.target as HTMLElement
      if (target.closest('.if-grip,button,audio,video,summary')) return
      if (event.ctrlKey && target === image && image) {
        event.preventDefault()
        enlarge(image)
        return
      }
      if ((event.ctrlKey || event.metaKey) && target.closest('a')) return
      event.preventDefault()
      const start = startOfFragment()
      if (start < 0) return
      const code = target.closest('pre > code')
      let offset = this.block && this.text.includes('\n') ? this.text.indexOf('\n') + 1 : 1
      if (code) {
        const hit = document.caretRangeFromPoint(event.clientX, event.clientY)
        if (hit && code.contains(hit.startContainer)) {
          const range = document.createRange()
          range.selectNodeContents(code)
          range.setEnd(hit.startContainer, hit.startOffset)
          offset += range.toString().length
        }
      }
      if (pre && opener) {
        const b = fenceAt(view.state, start + opener[0].length)
        if (b) {
          // Markdown removes up to the opener's indentation on each line.
          const pad = b.open.text.indexOf(b.mark)
          let pos = start + offset
          if (pad && b.close.number > b.open.number + 1) {
            let left = Math.max(0, pos - b.from)
            for (let n = b.open.number + 1; n < b.close.number; n++) {
              const line = view.state.doc.line(n)
              const skip = Math.min(pad, line.text.match(/^ */)![0].length)
              pos = line.from + skip + left
              if (pos <= line.to) break
              left -= line.length - skip + 1
            }
          }
          reveal(view, Math.max(b.from, Math.min(b.to, pos)))
          return
        }
      }
      reveal(view, start + Math.max(1, Math.min(offset, this.text.length - 1)))
    }
    hydrate(root, view, this.path)
    return root
  }
}

const operations = [
  ['add-row', '＋行', '在下方插入一行'],
  ['add-col', '＋列', '在右侧插入一列'],
  ['drop-row', '−行', '删除当前行'],
  ['drop-col', '−列', '删除当前列'],
  ['move-up', '↑', '上移正文行 · Alt + ↑'],
  ['move-down', '↓', '下移正文行 · Alt + ↓'],
  ['move-left', '←', '左移当前列 · Alt + ←'],
  ['move-right', '→', '右移当前列 · Alt + →'],
  ['align', '对齐', '切换当前列的对齐方式 · Ctrl 或 Shift 单击表头可多选列'],
  ['resize', '调整', '调整行列数量、对齐、转置或复制表格'],
  ['edit', '‹/›', '编辑表格源码'],
] as const

// Widths are view preferences. Markdown table syntax has no column widths.
const layouts = new WeakMap<EditorView, Map<number, number[]>>()
function resizeColumns(view: EditorView, table: HTMLTableElement, at: number) {
  const cells = Array.from(table.rows[0].cells)
  if (cells.length < 2) return
  let cache = layouts.get(view)
  if (!cache) layouts.set(view, (cache = new Map()))
  const saved = cache.get(at)
  if (saved?.length === cells.length) cells.forEach((c, i) => (c.style.width = saved[i] + '%'))
  cells.slice(0, -1).forEach((cell, i) => {
    const grip = document.createElement('span')
    grip.title = '拖动调整列宽 · 双击等分'
    grip.className = 'if-col-grip'
    cell.append(grip)
    grip.onmousedown = (e) => {
      e.stopPropagation()
      e.preventDefault()
    }
    grip.ondblclick = () => {
      cache!.delete(at)
      cells.forEach((c) => (c.style.width = ''))
      view.requestMeasure()
    }
    grip.onpointerdown = (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
      const sizes = cells.map((c) => c.getBoundingClientRect().width)
      const total = sizes.reduce((a, b) => a + b, 0)
      const pair = sizes[i] + sizes[i + 1]
      const base = sizes[i]
      grip.setPointerCapture(e.pointerId)
      grip.onpointermove = (ev) => {
        sizes[i] = Math.max(48, Math.min(pair - 48, base + ev.clientX - e.clientX))
        sizes[i + 1] = pair - sizes[i]
        const widths = sizes.map((s) => (s * 100) / total)
        cache!.set(at, widths)
        cells.forEach((c, k) => (c.style.width = widths[k] + '%'))
        view.requestMeasure()
      }
      grip.onlostpointercapture = () => (grip.onpointermove = null)
    }
  })
}
export class TableGrid extends WidgetType {
  readonly presentation = [
    renderEpoch,
    prefs.autoLinks,
    prefs.mathEngine,
    prefs.inlineMath,
    prefs.legacyMath,
  ].join('|')
  constructor(
    readonly text: string,
    readonly from: number,
    readonly path: string | null,
    readonly equations?: EquationContext,
    readonly refs?: Definitions,
  ) {
    super()
  }
  eq(other: TableGrid) {
    return (
      this.text === other.text &&
      this.from === other.from &&
      this.path === other.path &&
      this.presentation === other.presentation &&
      this.equations?.index === other.equations?.index &&
      this.refs === other.refs
    )
  }
  toDOM(view: EditorView) {
    const { rows, align } = parseTable(this.text)
    const root = document.createElement('div')
    root.className = 'if-grid prose'
    root.dataset.from = String(this.from)
    const tools = document.createElement('div')
    tools.className = 'if-grid-tools'
    const address = document.createElement('span')
    address.className = 'if-address'
    tools.append(address)
    const table = document.createElement('table')
    const head = table.createTHead()
    const body = table.createTBody()
    let row = 0,
      col = 0
    const columns = new Set<number>()
    let anchor = 0
    const selectColumns = (c: number, extend: boolean, add: boolean) => {
      const previous = root.querySelector<HTMLElement>('.if-chosen')
      if (!columns.size && previous) {
        anchor = Number(previous.dataset.pos!.split('-')[1])
        columns.add(anchor)
      }
      view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
      previous?.classList.remove('if-chosen')
      if (extend) {
        if (!add) columns.clear()
        for (let i = Math.min(anchor, c); i <= Math.max(anchor, c); i++) columns.add(i)
      } else {
        if (columns.has(c)) columns.delete(c)
        else columns.add(c)
        anchor = c
      }
      row = 0
      col = columns.has(c) ? c : (columns.values().next().value ?? c)
      for (const tr of table.rows)
        for (const cell of tr.cells) cell.classList.toggle('if-col-range', columns.has(cell.cellIndex))
      address.textContent = columns.size ? '已选 ' + columns.size + ' 列' : ''
    }
    const alignColumns = (button: HTMLElement) => {
      const choices = [
        [':---', '左对齐'],
        [':---:', '居中'],
        ['---:', '右对齐'],
        ['---', '默认对齐'],
      ]
      showPopup(
        button,
        choices.map(([style, label]) => '<button data-align="' + style + '">' + label + '</button>').join(''),
      )
      for (const item of popup.querySelectorAll<HTMLButtonElement>('button[data-align]')) {
        item.onclick = () => {
          hidePopup()
          if (
            !root.isConnected ||
            view.state.readOnly ||
            view.state.sliceDoc(this.from, this.from + this.text.length) !== this.text
          )
            return
          const next = formatTable({
            rows,
            align: align.map((v, i) => (columns.has(i) ? item.dataset.align! : v)),
          })
          commitGrid(view, this.from, this.text, next, row, col)
        }
      }
      popup.querySelector('button')?.focus()
    }
    rows.forEach((cells, r) => {
      const tr = (r === 0 ? head : body).insertRow()
      cells.forEach((markdown, c) => {
        const cell = document.createElement(r ? 'td' : 'th')
        cell.innerHTML = renderInline(markdown, this.refs, this.equations)
        if (!cell.childNodes.length) cell.classList.add('if-empty')
        cell.dataset.pos = r + '-' + c
        cell.title = r
          ? '单击编辑 · Tab 下一格 · Enter 下一行 · Ctrl + Enter 插入行'
          : '单击编辑 · Ctrl 单击多选列 · Shift 单击选择连续列'
        const style = align[c]
        cell.style.textAlign = style.endsWith(':') ? (style.startsWith(':') ? 'center' : 'right') : 'left'
        cell.onmousedown = (event) => {
          if (event.button !== 0 || (event.ctrlKey && (event.target as HTMLElement).closest('a'))) return
          event.preventDefault()
          if (r === 0 && !view.state.readOnly && (event.ctrlKey || event.shiftKey)) {
            selectColumns(c, event.shiftKey, event.ctrlKey)
            return
          }
          columns.clear()
          root.querySelectorAll('.if-col-range').forEach((cell) => cell.classList.remove('if-col-range'))
          root.querySelector('.if-chosen')?.classList.remove('if-chosen')
          editCell(view, this.from, this.text, r, c)
        }
        tr.appendChild(cell)
      })
    })
    for (const [action, label, title] of operations) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.action = action
      button.textContent = label
      button.title = title
      button.setAttribute('aria-label', title)
      button.disabled =
        (action === 'drop-row' && rows.length < 2) || (action === 'drop-col' && align.length < 2)
      button.onmousedown = (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        const selected = root.querySelector<HTMLElement>('.if-chosen')?.dataset.pos
        if (selected) [row, col] = selected.split('-').map(Number)
        view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
        if (!root.isConnected || view.state.sliceDoc(this.from, this.from + this.text.length) !== this.text)
          return
        if (action === 'resize') {
          void tableOptions(view, this.from, this.text, row, col, columns).catch(error)
          return
        }
        if (view.state.readOnly) return
        if (action === 'edit') return reveal(view, this.from + 1)
        if (columns.size && action === 'align') return alignColumns(button)
        if (columns.size > 1) return toast('批量选择用于对齐。其他操作请先单击一个单元格。')
        const changed = reshape(parseTable(this.text), row, col, action as Operation)
        commitGrid(view, this.from, this.text, changed.source, changed.row, changed.col)
      }
      tools.appendChild(button)
    }
    const scroller = document.createElement('div')
    scroller.className = 'if-grid-scroll'
    table.style.minWidth = align.length * 6 + 'em'
    resizeColumns(view, table, this.from)
    tableGestures(view, root, table, this.from, this.text, layouts.get(view))
    scroller.appendChild(table)
    root.append(tools, scroller)
    hydrate(root, view, this.path)
    return root
  }
}
