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
  const lead = prev.match(/^\s*/)?.[0] || ''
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

export type Operation = 'add-row' | 'add-col' | 'drop-row' | 'drop-col' | 'align'

export function reshape(grid: Grid, row: number, col: number, action: Operation) {
  const { rows, align } = grid
  switch (action) {
    case 'add-row':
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
      if (rows.length > 1) rows.splice(row, 1)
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
  }
  return { source: formatTable(grid), row, col }
}
