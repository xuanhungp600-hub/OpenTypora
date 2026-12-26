import type { EditorView } from '@codemirror/view'
import { insertTable } from './editor-table'
import { $, $$, esc, panel } from './ui'

export async function tablePicker(view: EditorView) {
  const done = panel(
    '插入表格',
    '<div class="tableSize"><label>行数（含表头）<input id="rowCount" type="number" min="2" max="100" required value="3" autofocus></label>' +
      '<label>列数<input id="colCount" type="number" min="1" max="100" required value="3"></label></div>' +
      '<div id="sizeGrid">' +
      Array.from(
        { length: 80 },
        (_, i) =>
          `<button type="button" tabindex="-1" aria-label="${2 + Math.floor(i / 10)} 行 ${1 + (i % 10)} 列"></button>`,
      ).join('') +
      '</div><output id="sizeLabel"></output>',
    [
      ['ok', '插入', 'primary'],
      ['', '取消'],
    ],
  )
  const rows = $<HTMLInputElement>('#rowCount'),
    cols = $<HTMLInputElement>('#colCount')
  const grid = $$('#sizeGrid button')
  function draw(r = rows.valueAsNumber, c = cols.valueAsNumber) {
    grid.forEach((b, i) => b.classList.toggle('chosen', Math.floor(i / 10) + 2 <= r && i % 10 < c))
    $('#sizeLabel').textContent = Number.isFinite(r + c) ? r + ' 行 × ' + c + ' 列' : '输入行数和列数'
  }
  rows.oninput = cols.oninput = () => draw()
  rows.select()
  draw()
  grid.forEach((b, i) => {
    const r = Math.floor(i / 10) + 2,
      c = (i % 10) + 1
    b.onpointerenter = () => draw(r, c)
    b.onclick = () => {
      rows.valueAsNumber = r
      cols.valueAsNumber = c
      $('.choices .primary').click()
    }
  })
  $('#sizeGrid').onpointerleave = () => draw()
  const before = view.state.doc
  if ((await done) === 'ok' && view.state.doc === before)
    insertTable(view, rows.valueAsNumber, cols.valueAsNumber)
  else view.focus()
}

export async function linkEditor(view: EditorView) {
  const { state } = view
  const { from, to } = state.selection.main
  const selected = state.sliceDoc(from, to)
  let start = from,
    end = to,
    title = selected,
    url = ''
  const line = state.doc.lineAt(from)
  for (const m of line.text.matchAll(/(?<!!)\[([^\]\n]*)\]\(([^()\n]*)\)/g)) {
    const a = line.from + m.index!,
      b = a + m[0].length
    if (from >= a && to <= b) {
      start = a
      end = b
      title = m[1]
      url = m[2]
      break
    }
  }
  if (!url && /^https?:\/\//i.test(selected)) url = selected
  const done = panel(
    url ? '编辑链接' : '插入链接',
    `<div class="linkFields"><label>显示文字<input id="linkName" value="${esc(title)}" placeholder="留空时显示链接"></label><label>链接地址<input id="linkURL" value="${esc(url)}" required autofocus placeholder="网址、相对路径或 #标题"></label></div>`,
    [
      ['ok', '确定', 'primary'],
      ...(end - start > selected.length ? [['remove', '移除链接']] : []),
      ['', '取消'],
    ],
  )
  $<HTMLInputElement>('#linkURL').select()
  const choice = await done
  if (choice && view.state.doc === state.doc) {
    const href = $<HTMLInputElement>('#linkURL')
      .value.trim()
      .replace(/ /g, '%20')
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29')
    const label = $<HTMLInputElement>('#linkName').value.trim() || href
    if (choice === 'remove' || href) {
      const insert =
        choice === 'remove' ? label : '[' + label.replace(/([\[\]])/g, '\\$1') + '](' + href + ')'
      view.dispatch({
        changes: { from: start, to: end, insert },
        selection: { anchor: start + insert.length },
        scrollIntoView: true,
        userEvent: 'input.format',
      })
    }
  }
  view.focus()
}
