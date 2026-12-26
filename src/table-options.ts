import type { EditorView } from '@codemirror/view'
import { formatTable, parseTable, editCell, type Grid } from './editor-table'
import { panel, esc, toast, $, $$ } from './ui'
import { spreadsheetText } from './tabular'

export function resizeTable(grid: Grid, rows: number, cols: number) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 2 || cols < 1 || rows * cols > 18000)
    throw Error('表格大小超出范围')
  return {
    align: Array.from({ length: cols }, (_, c) => grid.align[c] ?? '---'),
    rows: Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => grid.rows[r]?.[c] ?? ''),
    ),
  }
}
export function transpose(grid: Grid) {
  return {
    align: grid.rows.map(() => '---'),
    rows: grid.align.map((_, c) => grid.rows.map((row) => row[c] ?? '')),
  }
}
export async function tableOptions(
  view: EditorView,
  from: number,
  source: string,
  row: number,
  col: number,
  selected: ReadonlySet<number> = new Set(),
) {
  const grid = parseTable(source)
  const height = grid.rows.length,
    width = grid.align.length
  const chosen = selected.size ? selected : new Set([col])
  const pending = panel(
    '调整表格',
    '<div class="tableSize"><label>行数（含表头）<input type="number" min="2" max="' +
      Math.max(500, height) +
      '" id="newRows" value="' +
      Math.max(2, height) +
      '" required autofocus></label><label>列数<input type="number" min="1" max="' +
      Math.max(100, width) +
      '" id="newColumns" value="' +
      width +
      '" required></label></div>' +
      '<p>缩小表格时会先检查是否丢失文字。转置会交换行和列，并将首列作为表头。</p>' +
      '<div class="column-settings"><label><input type="checkbox" id="allColumns"> 全选列</label>' +
      '<label>对齐方式　<select id="columnAlign">' +
      [
        ['', '保持各列原样'],
        ['---', '默认'],
        [':---', '左对齐'],
        [':---:', '居中'],
        ['---:', '右对齐'],
      ]
        .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
        .join('') +
      '</select></label></div>' +
      '<div id="alignColumns" role="group" aria-label="要调整的列">' +
      grid.rows[0]
        .map(
          (header, i) =>
            '<label title="' +
            esc(header) +
            '"><input type="checkbox" value="' +
            i +
            '"' +
            (chosen.has(i) ? ' checked' : '') +
            '><span>' +
            (i + 1) +
            (header ? ' · ' + esc(header) : ' 列') +
            '</span></label>',
        )
        .join('') +
      '</div>',
    [
      ['resize', '应用', 'primary'],
      ['transpose', '转置'],
      ['md', '复制 Markdown'],
      ['tsv', '复制到表格软件'],
      ['', '关闭'],
    ],
  )
  const all = $<HTMLInputElement>('#allColumns')
  const columns = $$<HTMLInputElement>('#alignColumns input')
  const align = $<HTMLSelectElement>('#columnAlign')
  const rowsInput = $<HTMLInputElement>('#newRows')
  const colsInput = $<HTMLInputElement>('#newColumns')
  let explicit = false
  const refresh = () => {
    const checked = columns.filter((input) => input.checked)
    all.checked = checked.length === width
    all.indeterminate = !all.checked && !!checked.length
    align.disabled = !checked.length || view.state.readOnly
    if (!explicit) {
      const styles = new Set(checked.map((input) => grid.align[Number(input.value)].replace(/-+/, '---')))
      align.value = styles.size === 1 ? [...styles][0] : ''
    }
  }
  all.onchange = () => {
    for (const input of columns) input.checked = all.checked
    refresh()
  }
  $('#alignColumns').onchange = refresh
  align.onchange = () => {
    explicit = true
  }
  refresh()
  if (view.state.readOnly) {
    for (const input of [rowsInput, colsInput, all, ...columns]) input.disabled = true
    for (const button of $$<HTMLButtonElement>('#modal button[value=resize],#modal button[value=transpose]'))
      button.disabled = true
  }
  const choice = await pending
  if (!choice || !view.dom.isConnected || view.state.sliceDoc(from, from + source.length) !== source) return
  if (choice === 'md' || choice === 'tsv') {
    const text = choice === 'md' ? source : spreadsheetText(grid.rows)
    await navigator.clipboard.writeText(text)
    toast('表格已复制')
    return
  }
  if (view.state.readOnly) return
  let result: Grid
  if (choice === 'transpose') {
    result = transpose(grid)
    if (result.rows.length === 1) result.rows.push(result.align.map(() => ''))
    ;[row, col] = [col, row]
  } else {
    const rows = rowsInput.valueAsNumber
    const cols = colsInput.valueAsNumber
    if (align.value)
      for (const input of columns) {
        if (input.checked) grid.align[Number(input.value)] = align.value
      }
    if (grid.rows.some((r, i) => r.some((cell, j) => (i >= rows || j >= cols) && cell.trim()))) {
      if (
        !(await panel(
          '缩小表格？',
          '<p>超出新尺寸的单元格中有文字。缩小会移除这些内容，可以使用撤销恢复。</p>',
          [
            ['', '取消', 'primary'],
            ['shrink', '确认缩小'],
          ],
        ))
      )
        return
    }
    result = resizeTable(grid, rows, cols)
  }
  if (
    !view.dom.isConnected ||
    view.state.readOnly ||
    view.state.sliceDoc(from, from + source.length) !== source
  )
    return
  const next = formatTable(result)
  if (next.length >= 120000) throw Error('表格过大，无法使用可视化表格编辑。')
  view.dispatch({ changes: { from, to: from + source.length, insert: next }, userEvent: 'input.table' })
  editCell(view, from, next, Math.min(row, result.rows.length - 1), Math.min(col, result.align.length - 1))
}
