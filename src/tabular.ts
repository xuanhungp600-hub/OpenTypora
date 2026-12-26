// The same record boundaries are used for file import and clipboard data.
// Embedded line breaks have to stay inside a single Markdown table cell.
export function records(text: string, separator: '\t' | ',', limit = 150000) {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  let closed = false
  let width = 0
  const field = () => {
    row.push(value.replace(/\r\n?|\n/g, '<br>'))
    value = ''
    closed = false
    width = Math.max(width, row.length)
    if (width > 500 || rows.length >= 30000 || width * (rows.length + 1) > limit)
      throw Error('表格过大，请分批导入或粘贴。')
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') value += ch
      else if (text[i + 1] === '"') {
        i++
        value += '"'
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === separator) field()
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      field()
      rows.push(row)
      row = []
    } else if (closed) {
      if (ch !== ' ') throw Error('字段结束引号后缺少分隔符，原文已保留。')
    } else if (!value && ch === '"') quoted = true
    else value += ch
  }
  if (quoted) throw Error('表格字段的引号未闭合，原文已保留。')
  if (closed || value || row.length) {
    field()
    rows.push(row)
  }
  return rows
}

export function spreadsheetText(rows: string[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = cell.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n')
          return /["\r\n\t]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
        })
        .join('\t'),
    )
    .join('\r\n')
}
