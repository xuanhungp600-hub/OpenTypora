import { prefs } from './config'
import { render, enhance } from './render'
import stylesheet from './render.css?raw'

async function article(markdown: string, path: string | null) {
  const node = document.createElement('article')
  node.className = 'prose ink-output ink-exporting'
  node.innerHTML = render(markdown)
  await enhance(node, path)
  for (const img of node.querySelectorAll('img')) {
    img.removeAttribute('data-image')
    if (!img.hasAttribute('src')) {
      const note = document.createElement('span')
      note.className = 'image-error'
      note.textContent = '〔图片未加载 · ' + (img.alt || '无标题') + '〕'
      img.replaceWith(note)
    }
  }
  return node
}

async function mount(node: HTMLElement) {
  document.body.append(node)
  try {
    // Force layout before waiting for the fonts used by the new article.
    node.getBoundingClientRect()
    await document.fonts.ready
  } catch (error) {
    node.remove()
    throw error
  }
}

async function htmlOutput(node: HTMLElement, title: string) {
  node.className = 'prose ink-output ink-standalone'
  const page = document.implementation.createHTMLDocument(title)
  page.documentElement.lang = 'zh-CN'
  page.head.insertAdjacentHTML(
    'afterbegin',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">",
  )
  const style = page.createElement('style')
  const fontCss = node.querySelector('.math') ? (await import('./export-fonts')).embeddedMath : ''
  style.textContent = 'body{margin:0;background:#fff}' + fontCss + '\n' + stylesheet
  page.head.append(style)
  page.body.append(node)
  return new TextEncoder().encode('<!doctype html>\n' + page.documentElement.outerHTML)
}

export async function makeExport(
  kind: 'html' | 'docx',
  markdown: string,
  path: string | null,
  title: string,
): Promise<Uint8Array> {
  const node = await article(markdown, path)
  if (kind === 'html') return htmlOutput(node, title)
  const { wordOutput } = await import('./export-word')
  await mount(node)
  try {
    return await wordOutput(node, title)
  } finally {
    node.remove()
  }
}

let printing = false
export async function preparePrint(
  markdown: string,
  path: string | null,
  title: string,
): Promise<() => void> {
  if (printing) throw new Error('已有打印任务正在进行')
  printing = true
  try {
    const node = await article(markdown, path)
    node.classList.toggle('compact-print', prefs.compactPrint)
    for (const rule of node.querySelectorAll(':scope > hr:not(.page-break)')) {
      const after = rule.nextElementSibling
      if (!after?.matches('p,section.footnotes')) continue
      const unit = document.createElement('div')
      unit.className = 'print-group'
      rule.before(unit)
      unit.append(rule, after)
    }
    await mount(node)
    const oldTitle = document.title
    document.title = title
    let closed = false
    return () => {
      if (closed) return
      closed = true
      node.remove()
      if (document.title === title) document.title = oldTitle
      printing = false
    }
  } catch (error) {
    printing = false
    throw error
  }
}

export async function printPdf(markdown: string, path: string | null, title: string) {
  const release = await preparePrint(markdown, path, title)
  const done = () => {
    window.removeEventListener('afterprint', done)
    clearTimeout(timeout)
    release()
  }
  // WebView2 may return from print() before the user has closed its dialog.
  const timeout = window.setTimeout(done, 300000)
  window.addEventListener('afterprint', done)
  try {
    window.print()
  } catch (error) {
    done()
    throw error
  }
}
