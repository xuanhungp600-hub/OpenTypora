import { esc, panel, dialog } from './ui'
import { EditorView, WidgetType } from '@codemirror/view'
import { render, renderInline, enhance } from './render'
import { editCell, parseTable, reshape, type Operation } from './editor-table'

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
    if (e.button !== 0 || !img.naturalWidth) return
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
      if (width === start || !root.isConnected || original !== view.state.doc) return
      const title = img.title && originalTitle ? ' title="' + esc(originalTitle) + '"' : ''
      const insert =
        '<img src="' + esc(src) + '" alt="' + esc(img.alt) + '"' + title + ' width="' + width + '">'
      view.dispatch({ changes: { from, to: from + source.length, insert }, userEvent: 'input.resize' })
      view.focus()
    }
  }
}

export class Fragment extends WidgetType {
  constructor(
    readonly text: string,
    readonly block: boolean,
    readonly path: string | null,
    readonly context?: string,
  ) {
    super()
  }
  eq(other: Fragment) {
    return (
      this.text === other.text &&
      this.block === other.block &&
      this.path === other.path &&
      this.context === other.context
    )
  }
  toDOM(view: EditorView) {
    const root = document.createElement(this.block ? 'div' : 'span')
    root.className = 'prose ' + (this.block ? 'if-block' : 'if-inline')
    root.innerHTML = this.block ? render(this.text, this.context) : renderInline(this.text)
    root.title = root.querySelector('a') ? '单击编辑，Ctrl + 单击打开链接' : '单击编辑'
    const image = root.querySelector<HTMLImageElement>('img[data-image]')
    if (image && /^(?:!\[|<img\s)/i.test(this.text)) pictureControls(view, root, image, this.text)
    root.onmousedown = (event) => {
      if (event.button !== 0) return
      const target = event.target as HTMLElement
      if (target.closest('.if-grip')) return
      if (event.ctrlKey && target === image && image) {
        event.preventDefault()
        enlarge(image)
        return
      }
      if ((event.ctrlKey || event.metaKey) && target.closest('a')) return
      event.preventDefault()
      const position = view.posAtDOM(root)
      const start =
        view.state.sliceDoc(position, position + this.text.length) === this.text
          ? position
          : position - this.text.length
      if (start < 0 || view.state.sliceDoc(start, start + this.text.length) !== this.text) return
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
  ['move-up', '↑', '上移正文行 · Ctrl + Shift + ↑'],
  ['move-down', '↓', '下移正文行 · Ctrl + Shift + ↓'],
  ['move-left', '←', '左移当前列 · Ctrl + Shift + ←'],
  ['move-right', '→', '右移当前列 · Ctrl + Shift + →'],
  ['align', '对齐', '切换当前列的左对齐、居中、右对齐'],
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
  constructor(
    readonly text: string,
    readonly from: number,
    readonly path: string | null,
  ) {
    super()
  }
  eq(other: TableGrid) {
    return this.text === other.text && this.from === other.from && this.path === other.path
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
    rows.forEach((cells, r) => {
      const tr = (r === 0 ? head : body).insertRow()
      cells.forEach((markdown, c) => {
        const cell = document.createElement(r ? 'td' : 'th')
        cell.innerHTML = renderInline(markdown)
        cell.dataset.pos = r + '-' + c
        cell.title = '单击编辑 · Tab 下一格 · Enter 下一行 · Ctrl + Enter 插入行'
        const style = align[c]
        cell.style.textAlign = style.endsWith(':') ? (style.startsWith(':') ? 'center' : 'right') : 'left'
        cell.onmousedown = (event) => {
          if (event.button !== 0 || (event.ctrlKey && (event.target as HTMLElement).closest('a'))) return
          event.preventDefault()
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
        event.preventDefault()
        const selected = root.querySelector<HTMLElement>('.if-chosen')?.dataset.pos
        if (selected) [row, col] = selected.split('-').map(Number)
        view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()
        if (action === 'edit') return reveal(view, this.from + 1)
        const changed = reshape({ rows, align }, row, col, action as Operation)
        view.dispatch({
          changes: { from: this.from, to: this.from + this.text.length, insert: changed.source },
          userEvent: 'input.table',
        })
        editCell(view, this.from, changed.source, changed.row, changed.col)
      }
      tools.appendChild(button)
    }
    const scroller = document.createElement('div')
    scroller.className = 'if-grid-scroll'
    table.style.minWidth = align.length * 6 + 'em'
    resizeColumns(view, table, this.from)
    scroller.appendChild(table)
    root.append(tools, scroller)
    hydrate(root, view, this.path)
    return root
  }
}
