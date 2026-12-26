import type { EditorView } from '@codemirror/view'
import { editCell, fitsTable, formatTable, parseTable, reshape, type Operation } from './editor-table'
import { tableOptions } from './table-options'
import { error, hidePopup, popup, showPopup, toast } from './ui'
import { spreadsheetText } from './tabular'

type GridMenu = (event: MouseEvent, row: number, col: number) => void
const menus = new WeakMap<HTMLElement, GridMenu>()

// The actual cell input lives outside the Markdown DOM to preserve composition.
// Resolve the freshly drawn grid, even if typing has just replaced the widget.
export function tableMenu(view: EditorView, event: MouseEvent) {
  const target = event.target as HTMLElement
  if (target.closest('a,img,.math,video,audio')) return false
  const field = target.matches('input.if-cell')
  const cell = field ? target : target.closest<HTMLElement>('.if-grid [data-pos]')
  if (!cell || !view.dom.contains(cell)) return false
  const root = field
    ? view.dom.querySelector<HTMLElement>('.if-grid[data-from="' + Number(cell.dataset.from) + '"]')
    : cell.closest<HTMLElement>('.if-grid')
  const show = root && menus.get(root)
  if (!show || !cell.dataset.pos) return false
  const [row, col] = cell.dataset.pos.split('-').map(Number)
  show(event, row, col)
  return true
}

export function commitGrid(
  view: EditorView,
  from: number,
  source: string,
  next: string,
  row: number,
  col: number,
) {
  if (
    view.state.readOnly ||
    !view.dom.isConnected ||
    view.state.sliceDoc(from, from + source.length) !== source
  )
    return
  if (next.length >= 120000 || !fitsTable(next)) return toast('表格过大，请在源码视图调整。')
  if (next !== source)
    view.dispatch({
      changes: { from, to: from + source.length, insert: next },
      userEvent: 'input.table',
    })
  editCell(view, from, next, row, col)
}

function move<T>(items: T[], from: number, to: number) {
  items.splice(to, 0, items.splice(from, 1)[0])
}

export function tableGestures(
  view: EditorView,
  root: HTMLElement,
  table: HTMLTableElement,
  from: number,
  source: string,
  widths: Map<number, number[]> | undefined,
) {
  const valid = () => root.isConnected && view.state.sliceDoc(from, from + source.length) === source
  const blur = () => view.dom.querySelector<HTMLInputElement>('.if-cell')?.blur()

  menus.set(root, (event, row, col) => {
    event.preventDefault()
    if (!valid()) return
    const grid = parseTable(source)
    if (!grid.rows[row] || col < 0 || col >= grid.align.length) return
    const actions: [string, string, boolean?][] = [
      ['copy-cell', '复制单元格'],
      ['copy-row', '复制这一行'],
      ['copy-table', '复制表格 Markdown'],
    ]
    if (!view.state.readOnly)
      actions.push(
        ['above', '在上方插入行', row === 0],
        ['add-row', '在下方插入行'],
        ['left', '在左侧插入列'],
        ['add-col', '在右侧插入列'],
        ['drop-row', '删除当前行', grid.rows.length < 2],
        ['drop-col', '删除当前列', grid.align.length < 2],
        ['resize', '调整表格与对齐…'],
      )
    showPopup(
      root,
      actions
        .map(
          ([action, label, disabled]) =>
            (action === 'above' || action === 'drop-row' ? '<hr>' : '') +
            '<button data-table-op="' +
            action +
            '"' +
            (disabled ? ' disabled' : '') +
            '>' +
            label +
            '</button>',
        )
        .join(''),
    )
    root.classList.remove('open')
    popup.style.left = Math.max(5, Math.min(event.clientX, innerWidth - popup.offsetWidth - 6)) + 'px'
    popup.style.top = Math.max(5, Math.min(event.clientY, innerHeight - popup.offsetHeight - 6)) + 'px'
    for (const button of popup.querySelectorAll<HTMLButtonElement>('[data-table-op]')) {
      button.onmousedown = (e) => e.preventDefault()
      button.onclick = () => {
        const action = button.dataset.tableOp!
        hidePopup()
        if (!valid()) return
        if (action.startsWith('copy-')) {
          const text =
            action === 'copy-table'
              ? source
              : action === 'copy-row'
                ? spreadsheetText([grid.rows[row]])
                : grid.rows[row][col].replace(/\\\|/g, '|')
          void navigator.clipboard
            .writeText(text)
            .then(() => toast('已复制'))
            .catch(error)
          return
        }
        blur()
        if (!valid() || view.state.readOnly) return
        if (action === 'resize') {
          void tableOptions(view, from, source, row, col).catch(error)
          return
        }
        const changed =
          action === 'above'
            ? reshape(grid, row - 1, col, 'add-row')
            : action === 'left'
              ? reshape(grid, row, col - 1, 'add-col')
              : reshape(grid, row, col, action as Operation)
        commitGrid(view, from, source, changed.source, changed.row, changed.col)
      }
    }
  })

  const handle = (cell: HTMLTableCellElement, index: number, horizontal: boolean) => {
    const grip = document.createElement('span')
    grip.className = horizontal ? 'if-drag-column' : 'if-drag-row'
    grip.title = horizontal ? '拖动调整列顺序' : '拖动调整正文行顺序'
    cell.appendChild(grip)
    grip.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || view.state.readOnly || !valid()) return
      e.preventDefault()
      e.stopPropagation()
      blur()
      if (!valid()) return
      const id = e.pointerId
      grip.setPointerCapture(id)
      table.classList.add('if-sorting')
      let destination = index
      const clear = () =>
        table.querySelectorAll('.if-drag-target').forEach((el) => el.classList.remove('if-drag-target'))
      const point = (ev: PointerEvent) => {
        const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLTableCellElement>('td,th')
        const line = hit?.closest('tr')
        if (!hit || !line || hit.closest('table') !== table) return index
        return horizontal ? hit.cellIndex : line.rowIndex || index
      }
      const cancel = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return
        ev.preventDefault()
        ev.stopPropagation()
        stop()
      }
      const stop = () => {
        clear()
        table.classList.remove('if-sorting')
        window.removeEventListener('keydown', cancel, true)
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null
        if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id)
      }
      window.addEventListener('keydown', cancel, true)
      grip.onpointercancel = grip.onlostpointercapture = stop
      grip.onpointermove = (ev) => {
        const target = point(ev)
        if (destination === target) return
        destination = target
        clear()
        if (target === index) return
        if (horizontal) for (const tr of table.rows) tr.cells[target].classList.add('if-drag-target')
        else table.rows[target].classList.add('if-drag-target')
      }
      grip.onpointerup = (ev) => {
        const target = point(ev)
        stop()
        if (!valid() || view.state.readOnly || target === index) return
        const grid = parseTable(source)
        if (horizontal) {
          move(grid.align, index, target)
          for (const row of grid.rows) move(row, index, target)
          const saved = widths?.get(from)
          if (saved?.length === grid.align.length) move(saved, index, target)
        } else move(grid.rows, index, target)
        commitGrid(view, from, source, formatTable(grid), horizontal ? 0 : target, horizontal ? target : 0)
      }
    }
  }
  if (table.rows[0].cells.length > 1)
    for (const cell of table.rows[0].cells) handle(cell, cell.cellIndex, true)
  if (table.rows.length > 2)
    for (const row of table.tBodies[0].rows) handle(row.cells[0], row.rowIndex, false)
}
