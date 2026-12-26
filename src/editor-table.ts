import { syntaxTree } from '@codemirror/language'
import { records, spreadsheetText } from './tabular'
import { toast } from './ui'
import type { EditorView } from '@codemirror/view'
import './table.css'

// Cell editing keeps the source of other cells intact, including padding.
// Structural operations (insert, remove and align) rebuild the rectangular grid.
export type Grid = {
  rows: string[][]
  align: string[]
}

type Span = { start: number; end: number }

export function spans(line: string): Span[] {
  const cells: Span[] = []
  let start = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++
    } else if (line[i] === '|') {
      if (start || line.slice(0, i).trim()) cells.push({ start, end: i })
      start = i + 1
    }
  }
  if (line.slice(start).trim() || !cells.length) cells.push({ start, end: line.length })
  return cells
}

// A sparse table with a single long row can have a small source but an
// enormous padded rectangle. Bound the grid before constructing any cells.
export function fitsTable(source: string): boolean {
  const lines = source.split('\n')
  if (lines.length < 2 || lines.length - 1 > 18000) return false
  const width = Math.floor(18000 / (lines.length - 1))
  return lines.every((line) => line.length <= width || spans(line).length <= width)
}
export function parseTable(source: string): Grid {
  const lines = source.split('\n')
  const rows = lines.map((line) => spans(line).map((cell) => line.slice(cell.start, cell.end).trim()))
  const [align] = rows.splice(1, 1)
  const width = Math.max(1, ...rows.map((row) => row.length), align.length)
  while (align.length < width) align.push('---')
  for (const row of rows) while (row.length < width) row.push('')
  return { rows, align }
}

function protectPipes(input: string) {
  return input.replace(/(\\*)\|/g, (whole, slashes: string) => (slashes.length % 2 ? whole : '\\' + whole))
}

export function formatTable({ rows, align }: Grid): string {
  return [rows[0], align, ...rows.slice(1)]
    .map((row) => '| ' + row.map(protectPipes).join(' | ') + ' |')
    .join('\n')
}

export function tableFromSelection(text: string, rectangular = false) {
  const rows = text.includes('\t')
    ? records(text, '\t', 200000)
    : text
        .replace(/\n$/, '')
        .split('\n', 200001)
        .map((line) => [line])
  if (rows.length > 200000) throw Error('表格过大，请分批处理。')
  const width = rows.reduce((max, row) => Math.max(max, row.length), 1)
  if (
    !rows.length ||
    (rectangular && (rows.length < 2 || width < 2 || rows.some((row) => row.length !== width)))
  )
    return ''
  if (rows.length === 1) rows.push([])
  for (const row of rows) while (row.length < width) row.push('')
  return formatTable({ rows, align: Array<string>(width).fill('---') })
}

export function changeCell(source: string, row: number, col: number, text: string): string {
  const lines = source.split('\n')
  const index = row ? row + 1 : 0
  const line = lines[index]
  const slot = spans(line)[col]
  const value = protectPipes(text)
  if (!slot) {
    const grid = parseTable(source)
    grid.rows[row][col] = value
    return formatTable(grid)
  }
  const prev = line.slice(slot.start, slot.end)
  const lead = !prev.trim() ? prev.slice(0, Math.ceil(prev.length / 2)) : prev.match(/^\s*/)?.[0] || ''
  const tail = prev.slice(lead.length).match(/\s*$/)?.[0] || ''
  const padding = /(?:^|[^\\])(?:\\\\)*\\$/.test(value) && !tail ? ' ' : tail
  lines[index] = line.slice(0, slot.start) + lead + value + padding + line.slice(slot.end)
  // Pipe-less edge cells should stay addressable even when cleared.
  if (!value.trim() && (slot.start === 0 || slot.end === line.length)) {
    const grid = parseTable(source)
    grid.rows[row][col] = ''
    return formatTable(grid)
  }
  return lines.join('\n')
}

export type Operation =
  | 'add-row'
  | 'add-col'
  | 'drop-row'
  | 'drop-col'
  | 'align'
  | 'move-up'
  | 'move-down'
  | 'move-left'
  | 'move-right'

function swap<T>(items: T[], a: number, b: number) {
  const first = items[a]
  items[a] = items[b]
  items[b] = first
}

export function reshape(grid: Grid, row: number, col: number, action: Operation) {
  const { rows, align } = grid
  switch (action) {
    case 'add-row':
      col = 0
      rows.splice(
        ++row,
        0,
        align.map(() => ''),
      )
      break
    case 'add-col':
      align.splice(++col, 0, '---')
      rows.forEach((line) => line.splice(col, 0, ''))
      break
    case 'drop-row':
      if (rows.length > 1) {
        rows.splice(row, 1)
        if (rows.length === 1) rows.push(align.map(() => ''))
      }
      row = Math.min(row, rows.length - 1)
      break
    case 'drop-col':
      if (align.length > 1) {
        align.splice(col, 1)
        rows.forEach((line) => line.splice(col, 1))
      }
      col = Math.min(col, align.length - 1)
      break
    case 'align':
      align[col] = align[col].endsWith(':') ? (align[col].startsWith(':') ? '---:' : ':---') : ':---:'
      break
    case 'move-up':
    case 'move-down': {
      const next = row + (action === 'move-up' ? -1 : 1)
      if (row > 0 && next > 0 && next < rows.length) {
        swap(rows, row, next)
        row = next
      }
      break
    }
    case 'move-left':
    case 'move-right': {
      const next = col + (action === 'move-left' ? -1 : 1)
      if (next >= 0 && next < align.length) {
        swap(align, col, next)
        for (const line of rows) swap(line, col, next)
        col = next
      }
      break
    }
  }
  return { source: formatTable(grid), row, col }
}

// Start a new block, even when inserted between two existing lines. The editor
// selection stays outside the table so that live mode can show the grid.
function place(view: EditorView, from: number, to: number, grid: Grid, row: number) {
  const { state } = view
  const before = state.sliceDoc(Math.max(0, from - 2), from)
  const after = state.sliceDoc(to, Math.min(state.doc.length, to + 2))
  const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const source = formatTable(grid)
  const start = from + prefix.length
  const live = view.dom.classList.contains('if-live')
  view.dispatch({
    changes: { from, to, insert: prefix + source + suffix },
    selection: { anchor: live ? start + source.length + 2 : start + 2 },
    userEvent: 'input.table',
    scrollIntoView: true,
  })
  view.focus()
  if (!live) return
  // Replacing a viewport boundary may require one CodeMirror layout frame.
  let remaining = 3
  const focus = () => {
    if (!view.dom.isConnected || view.state.sliceDoc(start, start + source.length) !== source) return
    if (!view.dom.querySelector('.if-grid[data-from="' + start + '"]') && remaining-- > 0) {
      requestAnimationFrame(focus)
      return
    }
    editCell(view, start, source, row, 0)
  }
  focus()
}

export function insertTable(view: EditorView, rows: number, columns: number) {
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(columns) ||
    rows < 2 ||
    columns < 1 ||
    rows * columns > 10000
  )
    throw Error('表格至少需要表头和一行正文，初始大小不超过 10,000 格。')
  const { from, to } = view.state.selection.main
  const cells = Array.from({ length: rows }, () => Array<string>(columns).fill(''))
  cells[0][0] = view.state.sliceDoc(from, to).replace(/\n/g, '<br>')
  place(view, from, to, { rows: cells, align: Array<string>(columns).fill('---') }, 0)
}

export function tableEnter(view: EditorView): boolean {
  if (!view.dom.classList.contains('if-live') || view.compositionStarted) return false
  const { state } = view
  const { head, empty } = state.selection.main
  const line = state.doc.lineAt(head)
  if (!empty || head !== line.to || state.selection.ranges.length !== 1 || line.length > 4000) return false
  const text = line.text.trimEnd()
  if (!text.startsWith('|') || !text.endsWith('|') || text.length < 2) return false
  const parts = spans(text)
  if (parts.at(-1)?.end !== text.length - 1) return false
  const header = parts.map((s) => text.slice(s.start, s.end).trim())
  if (header.every((value) => /^:?-+:?$/.test(value))) return false
  // Never convert rows in an existing table, code sample, quote or math block.
  for (let node = syntaxTree(state).resolve(head, -1); node;) {
    if (
      /^(?:Table|FencedCode|CodeBlock|Blockquote|ListItem|BlockMath|InlineFormula|HTMLBlock)$/.test(node.name)
    )
      return false
    if (!node.parent) break
    node = node.parent
  }
  place(view, line.from, line.to, { rows: [header, header.map(() => '')], align: header.map(() => '---') }, 1)
  return true
}

const inlinePairs: Record<string, [string, string]> = {
  'Ctrl+KeyB': ['**', '**'],
  'Ctrl+KeyI': ['*', '*'],
  'Ctrl+KeyU': ['<u>', '</u>'],
  'Ctrl+Shift+Backquote': ['`', '`'],
  'Alt+Shift+Digit5': ['~~', '~~'],
  'Ctrl+Shift+KeyH': ['==', '=='],
}

function pasteGrid(grid: Grid, row: number, col: number, text: string) {
  if (text.length >= 120000) return null
  const pasted = records(text, '\t', 18000)
  const width = pasted.reduce((w, line) => Math.max(w, col + line.length), grid.align.length)
  // Large paste operations must remain bounded even for sparse tab-separated input.
  if (width * Math.max(row + pasted.length, grid.rows.length) > 18000) return null
  while (grid.align.length < width) grid.align.push('---')
  while (grid.rows.length < row + pasted.length) grid.rows.push([])
  for (const line of grid.rows) while (line.length < width) line.push('')
  pasted.forEach((line, index) => line.forEach((value, i) => (grid.rows[row + index][col + i] = value)))
  return formatTable(grid)
}

// Keep the actual input outside the contenteditable so that re-rendering the
// table after each edit does not replace the input or interrupt a Chinese IME.
export function editCell(view: EditorView, from: number, initial: string, row: number, col: number) {
  const host = view.dom
  const selector = '.if-grid[data-from="' + from + '"] [data-pos="' + row + '-' + col + '"]'
  const locate = () => host.querySelector<HTMLElement>(selector)
  const cell = locate()
  if (!cell || view.state.sliceDoc(from, from + initial.length) !== initial) return
  if (view.state.readOnly) return
  host.querySelector<HTMLInputElement>('input.if-cell')?.blur()
  host.querySelector('.if-chosen')?.classList.remove('if-chosen')
  const field = document.createElement('input')
  field.className = 'if-cell'
  field.dataset.from = String(from)
  field.dataset.pos = row + '-' + col
  field.setAttribute('aria-label', `表格第 ${row + 1} 行第 ${col + 1} 列`)
  field.autocomplete = 'off'
  field.value = parseTable(initial).rows[row][col].replace(/\\\|/g, '|')
  let scroller: HTMLElement | null = null
  let scrollLeft = 0
  const horizontal = () => {
    if (!scroller || !scroller.isConnected) return
    scrollLeft = scroller.scrollLeft
    position()
  }
  const bounds = view.scrollDOM.getBoundingClientRect()
  const horizontalBounds = cell.closest('.if-grid-scroll')?.getBoundingClientRect() || bounds
  const box = cell.getBoundingClientRect()
  if (
    box.top < bounds.top + 34 ||
    box.bottom > bounds.bottom - 8 ||
    box.left < horizontalBounds.left ||
    box.right > horizontalBounds.right
  )
    cell.scrollIntoView({ block: 'center', inline: 'nearest' })
  host.append(field)
  let source = initial
  let rowSelected = false
  let composing = false
  const valid = () => view.state.sliceDoc(from, from + source.length) === source
  function position() {
    if (!field.isConnected) return
    const current = locate()
    if (!current || !valid()) return field.blur()
    const outer = current.closest<HTMLElement>('.if-grid-scroll')
    if (outer !== scroller) {
      if (scroller) {
        scroller.removeEventListener('scroll', horizontal)
        if (outer) outer.scrollLeft = scrollLeft
      }
      scroller = outer
      scrollLeft = scroller?.scrollLeft ?? 0
      scroller?.addEventListener('scroll', horizontal)
    }
    const rect = current.getBoundingClientRect()
    const boundary = view.scrollDOM.getBoundingClientRect()
    const clip = outer?.getBoundingClientRect() || boundary
    if (
      rect.bottom <= boundary.top ||
      rect.top >= boundary.bottom ||
      !rect.width ||
      rect.left >= clip.right ||
      rect.right <= clip.left
    )
      return field.blur()
    Object.assign(field.style, {
      top: rect.top + 'px',
      left: rect.left + 'px',
      height: rect.height + 'px',
      width: rect.width + 'px',
      clipPath: `inset(${Math.max(0, boundary.top - rect.top)}px ${Math.max(0, rect.right - clip.right)}px ${Math.max(0, rect.bottom - boundary.bottom)}px ${Math.max(0, clip.left - rect.left)}px)`,
      textAlign: getComputedStyle(current).textAlign,
    })
    current.classList.add('if-chosen')
    const address = current.closest('.if-grid')?.querySelector('.if-address')
    if (address) address.textContent = row + 1 + ' 行 · ' + (col + 1) + ' 列'
    current.closest('.if-grid')?.classList.add('if-editing')
    current.closest('tr')?.classList.toggle('if-row-range', rowSelected)
  }
  function commit(next: string, event: string) {
    if (!valid()) {
      field.blur()
      return
    }
    if (next === source) return
    const old = source
    source = next
    let start = 0,
      end = 0
    while (start < old.length && old[start] === next[start]) start++
    while (
      end < Math.min(old.length, next.length) - start &&
      old[old.length - 1 - end] === next[next.length - 1 - end]
    )
      end++
    view.dispatch({
      changes: {
        from: from + start,
        to: from + old.length - end,
        insert: next.slice(start, next.length - end),
      },
      userEvent: event,
    })
    position()
  }
  const sync = () => {
    rowSelected = false
    // Retain the original cell padding throughout this edit. Otherwise typing
    // a space and then a letter can repeatedly extend trailing whitespace.
    commit(changeCell(initial, row, col, field.value), 'input.type')
  }
  const move = (r: number, c: number) => {
    field.blur()
    editCell(view, from, source, r, c)
  }
  const apply = (action: Operation) => {
    const next = reshape(parseTable(source), row, col, action)
    if (next.source.length >= 120000 || !fitsTable(next.source)) return toast('表格过大，请在源码视图调整。')
    commit(next.source, 'input.table')
    move(next.row, next.col)
  }
  const exit = () => {
    field.blur()
    if (valid()) {
      const end = from + source.length
      const next = view.state.sliceDoc(end, end + 2)
      const anchor = end + (next === '\n\n' ? 2 : next.startsWith('\n') ? 1 : 0)
      view.dispatch({ selection: { anchor }, scrollIntoView: true })
    }
    view.focus()
  }
  field.addEventListener('compositionstart', () => {
    composing = true
  })
  field.addEventListener('compositionend', () => {
    composing = false
    if (field.isConnected) sync()
  })
  field.oninput = () => {
    if (!composing) sync()
  }
  field.onpaste = (e) => {
    const text = e.clipboardData?.getData('text/plain')
    if (!text || composing || !valid() || !/[\t\n\r]/.test(text)) return
    e.preventDefault()
    const left = rowSelected ? 0 : col
    let next: string | null
    try {
      next = pasteGrid(parseTable(source), row, left, text)
    } catch (error) {
      toast(error, true)
      return
    }
    if (!next || next.length >= 120000) {
      field.setCustomValidity('内容过大，请分批粘贴。')
      field.reportValidity()
      field.setCustomValidity('')
      return
    }
    commit(next, 'input.paste')
    move(row, left)
  }
  const copyRow = (e: ClipboardEvent) => {
    if (!rowSelected || !e.clipboardData || !valid()) return
    e.preventDefault()
    const grid = parseTable(source)
    e.clipboardData.setData('text/plain', spreadsheetText([grid.rows[row]]))
    if (e.type === 'cut') {
      grid.rows[row].fill('')
      commit(formatTable(grid), 'delete.cut')
      move(row, 0)
    }
  }
  field.oncopy = copyRow
  field.oncut = copyRow
  field.onpointerdown = () => {
    rowSelected = false
    position()
  }
  field.onkeydown = (e) => {
    if (e.isComposing || composing || e.keyCode === 229) return
    const code = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.code]
      .filter(Boolean)
      .join('+')
    const take = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (code === 'Escape') {
      take()
      exit()
      return
    }
    if (!valid()) {
      field.blur()
      return
    }
    const actions: Record<string, Operation> = {
      'Ctrl+Enter': 'add-row',
      'Ctrl+NumpadEnter': 'add-row',
      'Ctrl+Shift+Backspace': 'drop-row',
      'Ctrl+Alt+Shift+KeyL': 'drop-row',
      'Alt+ArrowUp': 'move-up',
      'Alt+ArrowDown': 'move-down',
      'Alt+ArrowLeft': 'move-left',
      'Alt+ArrowRight': 'move-right',
      'Ctrl+Shift+ArrowUp': 'move-up',
      'Ctrl+Shift+ArrowDown': 'move-down',
      'Ctrl+Shift+ArrowLeft': 'move-left',
      'Ctrl+Shift+ArrowRight': 'move-right',
    }
    if (actions[code]) {
      take()
      apply(actions[code])
      return
    }
    if (code === 'Ctrl+KeyL' || code === 'Ctrl+KeyE') {
      take()
      rowSelected = code === 'Ctrl+KeyL'
      position()
      field.select()
      return
    }
    if (rowSelected && (code === 'Backspace' || code === 'Delete')) {
      take()
      const grid = parseTable(source)
      grid.rows[row].fill('')
      commit(formatTable(grid), 'delete.selection')
      move(row, 0)
      return
    }
    if (rowSelected && !e.ctrlKey) {
      rowSelected = false
      position()
    }
    const start = field.selectionStart ?? 0,
      end = field.selectionEnd ?? start
    const pair = inlinePairs[code]
    if (pair) {
      take()
      const [a, b] = pair
      const selected = field.value.slice(start, end)
      const unwrap = field.value.slice(0, start).endsWith(a) && field.value.slice(end).startsWith(b)
      if (unwrap) field.setRangeText(selected, start - a.length, end + b.length, 'select')
      else {
        field.setRangeText(a + selected + b, start, end)
        field.setSelectionRange(start + a.length, end + a.length)
      }
      sync()
      return
    }
    const right = code === 'ArrowRight' && start === end && end === field.value.length
    const left = code === 'ArrowLeft' && start === end && start === 0
    const up = code === 'ArrowUp',
      down = code === 'ArrowDown'
    if (
      !left &&
      !right &&
      !up &&
      !down &&
      !['Tab', 'Enter', 'NumpadEnter', 'Shift+Tab', 'Shift+Enter', 'Shift+NumpadEnter'].includes(code)
    )
      return
    take()
    const grid = parseTable(source)
    const width = grid.align.length
    const step = left || up || e.shiftKey ? -1 : 1
    const index = row * width + col + step * (left || right || e.key === 'Tab' ? 1 : width)
    if (index < 0) return
    if (index >= width * grid.rows.length) {
      if (down || right) {
        exit()
        return
      }
      const next = reshape(grid, row, col, 'add-row').source
      if (next.length >= 120000 || !fitsTable(next)) return toast('表格过大，请在源码视图调整。')
      commit(next, 'input.table')
    }
    move(Math.floor(index / width), index % width)
  }
  field.onblur = () => {
    if (composing && valid()) {
      composing = false
      sync()
    }
    locate()?.closest('.if-grid')?.classList.remove('if-editing')
    locate()?.closest('tr')?.classList.remove('if-row-range')
    field.remove()
    window.removeEventListener('resize', position)
    view.scrollDOM.removeEventListener('scroll', position)
    scroller?.removeEventListener('scroll', horizontal)
  }
  position()
  field.focus({ preventScroll: true })
  field.select()
  window.addEventListener('resize', position)
  view.scrollDOM.addEventListener('scroll', position)
}
