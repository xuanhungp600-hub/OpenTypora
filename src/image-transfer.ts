import { filename, invoke, nativeOnly } from './bridge'
import { prefs } from './config'
import { type Tab, tabs } from './documents'
import { imageReferences, imageUrl } from './media'
import { $, $$, dialog, esc, panel, toast } from './ui'

function shortName(src: string) {
  try {
    return decodeURIComponent(src)
  } catch {
    return src
  }
}

async function saveDownloaded(path: string, url: string) {
  const data = await invoke<string>('fetch_picture', { url })
  const img = new Image()
  img.src = data
  await img.decode()
  const name = shortName(filename(new URL(url).pathname)).slice(0, 120)
  return imageUrl(
    await invoke<string>('import_image', {
      path,
      folder: prefs.imageFolder,
      name,
      data: data.slice(data.indexOf(',') + 1),
    }),
  )
}
let running = false
export async function transferPictures(tab: Tab, upload: boolean) {
  nativeOnly()
  if (!prefs.allowTransfers || running) throw Error('请检查手动传输设置，或等待当前任务完成。')
  const { path, writer } = tab
  if (!path || tab.locked || tab.moving) throw Error('请先保存文档并解除只读。')
  const doc = writer.view.state.doc
  const valid = () =>
    tabs.includes(tab) &&
    tab.path === path &&
    writer.view.state.doc === doc &&
    !tab.locked &&
    !tab.moving &&
    prefs.allowTransfers
  const refs = imageReferences(writer.view.state, !upload).filter(
    (item) =>
      !upload || (!/^data:/i.test(item.src) && /\.(?:png|jpe?g|bmp|avif|gif|webp)(?:[?#]|$)/i.test(item.src)),
  )
  const unique = [...new Set(refs.map((r) => r.src))]
  if (!unique.length) {
    toast(upload ? '没有可上传的本地相对路径位图。' : '没有 HTTPS 图片引用。')
    return
  }
  const action = upload ? '上传' : '下载'
  const choice = panel(
    action + '文档图片',
    '<p>' +
      (upload
        ? '将所选图片的完整本地路径交给本机 PicGo（127.0.0.1:36677），由其发送至配置的图床。上传后可能公开，撤销文本修改不会从图床删除图片。'
        : '所选网站会收到访问请求。只接收 HTTPS 直链位图，保存至文档的图片目录。') +
      '成功后统一更新引用，保留原文件。每次最多 50 张。</p>' +
      '<label class="allFormats"><input type="checkbox" id="allPictures"> 全选</label><div id="transfers">' +
      unique
        .map(
          (src, i) =>
            '<label><input type="checkbox" value="' +
            i +
            '"><span dir="ltr">' +
            esc(upload ? shortName(src) : src) +
            '</span></label>',
        )
        .join('') +
      '</div>',
    [
      ['send', '确认' + action, 'primary'],
      ['', '取消'],
    ],
    true,
  )
  const items = $$<HTMLInputElement>('#transfers input', dialog)
  const send = $<HTMLButtonElement>('button[value=send]', dialog)
  const all = $<HTMLInputElement>('#allPictures', dialog)
  const update = () => {
    const count = items.filter((item) => item.checked).length
    send.disabled = count === 0 || count > 50
    send.textContent = '确认' + action + '（' + count + '）'
    all.indeterminate = count > 0 && count !== items.length
    all.checked = count === items.length
  }
  items.forEach((item) => (item.onchange = update))
  all.onchange = () => {
    items.forEach((item) => (item.checked = all.checked))
    update()
  }
  update()
  if ((await choice) !== 'send' || send.disabled) return
  const urls = items.filter((item) => item.checked).map((item) => unique[Number(item.value)])
  if (!valid()) throw Error('正文或文件状态已改变，请重新选择。')
  running = true
  const changed = new Map<string, string>()
  const failures: string[] = []
  let stopped = false
  const progress = panel('正在' + action + '图片', '<p id="pictureProgress"></p>', [
    ['', '完成当前图片后停止'],
  ])
  void progress.then(() => {
    stopped = true
  })
  const indicator = $('#pictureProgress')
  try {
    for (const [i, src] of urls.entries()) {
      if (!valid() || stopped || !indicator.isConnected || !dialog.open) break
      indicator.textContent = i + 1 + ' / ' + urls.length + ' · ' + (upload ? shortName(src) : src)
      try {
        const link = upload
          ? (await invoke<string>('send_picture', { path, src })).replace(
              /[()'"]/g,
              (c) => '%' + c.charCodeAt(0).toString(16),
            )
          : await saveDownloaded(path, src)
        changed.set(src, link)
      } catch (e) {
        failures.push('第 ' + (i + 1) + ' 张 · ' + String(e))
      }
    }
    if (indicator.isConnected && dialog.open) dialog.close()
    await progress
    if (!valid()) throw Error('文档有变更，未改写正文。已完成的' + action + '不会回退。')
    const changes = refs
      .filter((r) => changed.has(r.src))
      .map((r) => ({ from: r.from, to: r.to, insert: changed.get(r.src)! }))
    if (changes.length) writer.view.dispatch({ changes, userEvent: 'input.transfer' })
    const report =
      '已' + action + ' ' + changed.size + ' / ' + urls.length + ' 张，更新 ' + changes.length + ' 处引用。'
    if (failures.length && !dialog.open)
      await panel(report, '<p>' + failures.map(esc).join('<br>') + '</p>', [['', '完成', 'primary']])
    else toast(report)
  } finally {
    running = false
    if (indicator.isConnected && dialog.open) dialog.close()
  }
}
