import { $, panel, ask, toast, error } from './ui'
import { prefs } from './config'
import type { Tab } from './documents'

type Revision = { time: number; text: string }
async function versions(path: string, update?: (entries: Revision[]) => Revision[]) {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const request = indexedDB.open('inkfold-local-versions', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('documents')
    request.onsuccess = () => ok(request.result)
    request.onerror = () => fail(request.error)
  })
  try {
    return await new Promise<Revision[]>((ok, fail) => {
      const tx = db.transaction('documents', update ? 'readwrite' : 'readonly')
      const store = tx.objectStore('documents')
      const request = store.get(path)
      let records: Revision[] = []
      request.onsuccess = () => {
        records = request.result || []
        if (update) {
          records = update(records)
          if (records.length) store.put(records, path)
          else store.delete(path)
        }
      }
      tx.oncomplete = () => ok(records)
      tx.onabort = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
}

export async function retain(path: string, text: string) {
  if (!prefs.revisions || text.length > 1000000) return
  try {
    await versions(path, (entries) => {
      if (entries[0]?.text === text) return entries
      const now = Date.now()
      // Collapse autosaves within one minute, keeping the earliest base.
      if (entries.length && now - entries[0].time < 60000) return entries
      return [{ text, time: now }, ...entries].slice(0, 10)
    })
  } catch {
    error('正文已保存，但本地历史空间不可用')
  }
}

export async function showVersions(tab: Tab) {
  const path = tab.path
  if (!path) return toast('请先保存文档')
  const entries = await versions(path)
  if (!entries.length)
    return toast(
      prefs.revisions ? '暂无历史。下次保存更改时将保留旧正文。' : '请在偏好设置中启用本地版本历史',
    )
  const done = panel(
    '本地版本 · ' + tab.name,
    '<select id="revision">' +
      entries
        .map(
          (v, i) =>
            '<option value="' +
            i +
            '">' +
            new Date(v.time).toLocaleString() +
            ' · ' +
            v.text.length +
            ' 字符</option>',
        )
        .join('') +
      '</select><pre id="revisionText"></pre>',
    [
      ['restore', '载入编辑器', 'primary'],
      ['clear', '清除此文档历史'],
      ['', '取消'],
    ],
    true,
  )
  const list = $<HTMLSelectElement>('#revision')
  const paint = () => ($('#revisionText').textContent = entries[list.selectedIndex].text)
  list.onchange = paint
  paint()
  const result = await done
  if (
    result === 'clear' &&
    (await ask('清除历史？', '仅清除此文件的本地历史，不能撤销。', [
      ['yes', '清除'],
      ['', '取消'],
    ]))
  ) {
    await versions(path, () => [])
    toast('历史已清除')
  } else if (result === 'restore' && tab.path === path) {
    const view = tab.writer.view
    if (
      tab.text !== tab.base &&
      !(await ask('替换编辑内容？', '当前有未保存的修改。载入后可以撤销。', [
        ['yes', '载入'],
        ['', '取消'],
      ]))
    )
      return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: entries[list.selectedIndex].text },
      selection: { anchor: 0 },
      userEvent: 'input.restore',
    })
    view.focus()
    toast('已载入历史版本，可用 Ctrl+Z 撤销')
  }
}
