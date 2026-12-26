import {
  FolderOpen,
  Pin,
  LocateFixed,
  FilePlus2,
  FileText,
  Folder,
  FolderTree,
  Search,
  PanelLeft,
  ListTree,
  Settings2,
  Moon,
  Sun,
  Ellipsis,
  Plus,
  X,
  ChevronDown,
  ChevronRight,
  Save,
  Download,
  Minus,
  Square,
  Copy,
  Check,
  Bold,
  Underline,
  Eraser,
  FileSearch,
  AlignVerticalJustifyCenter,
  IndentIncrease,
  IndentDecrease,
  Italic,
  Strikethrough,
  Code,
  Quote,
  List,
  ListOrdered,
  ListChecks,
  Link2,
  Image,
  Table2,
  Sigma,
  Highlighter,
  Focus,
  RefreshCw,
  FileCode2,
  PencilLine,
  BookOpen,
  Terminal,
  Workflow,
  Pilcrow,
  SlidersHorizontal,
  ArrowUpRight,
  Palette,
  Keyboard,
  Puzzle,
  Undo2,
  Redo2,
  AlertCircle,
  Boxes,
  ScrollText,
  FolderSearch,
  PanelTop,
  TextSearch,
  Printer,
  HelpCircle,
  Command,
  Trash2,
  CornerDownLeft,
  type IconNode,
} from 'lucide'

const icons: Record<string, IconNode> = {
  folder: FolderOpen,
  pinFolder: Pin,
  jumpSelection: LocateFixed,
  new: FilePlus2,
  open: FileText,
  dir: Folder,
  files: FolderTree,
  search: Search,
  sidebar: PanelLeft,
  outline: ListTree,
  settings: Settings2,
  night: Moon,
  light: Sun,
  more: Ellipsis,
  plus: Plus,
  close: X,
  down: ChevronDown,
  right: ChevronRight,
  save: Save,
  export: Download,
  min: Minus,
  max: Square,
  copy: Copy,
  check: Check,
  bold: Bold,
  underline: Underline,
  clearFormat: Eraser,
  quick: FileSearch,
  typewriter: AlignVerticalJustifyCenter,
  indent: IndentIncrease,
  outdent: IndentDecrease,
  writing: PencilLine,
  copyMarkdown: Copy,
  italic: Italic,
  strike: Strikethrough,
  code: Code,
  quote: Quote,
  ul: List,
  ol: ListOrdered,
  task: ListChecks,
  link: Link2,
  image: Image,
  table: Table2,
  math: Sigma,
  highlight: Highlighter,
  focus: Focus,
  refresh: RefreshCw,
  source: FileCode2,
  edit: PencilLine,
  preview: BookOpen,
  fence: Terminal,
  mermaid: Workflow,
  paragraph: Pilcrow,
  options: SlidersHorizontal,
  external: ArrowUpRight,
  theme: Palette,
  keys: Keyboard,
  plugins: Puzzle,
  undo: Undo2,
  redo: Redo2,
  warn: AlertCircle,
  block: Boxes,
  help: ScrollText,
  workspace: FolderSearch,
  toolbar: PanelTop,
  find: TextSearch,
  print: Printer,
  about: HelpCircle,
  command: Command,
  delete: Trash2,
  enter: CornerDownLeft,
}
export const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) =>
  root.querySelector(s) as T
export const $$ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(s))
export function esc(s: string | number) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&#39;')
}
export function icon(id: string, size = 16) {
  const content = icons[id]
  if (!content) return ''
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${content
    .map(
      ([name, attrs]) =>
        `<${name} ${Object.entries(attrs)
          .map(([key, v]) => `${key}="${v}"`)
          .join(' ')}/>`,
    )
    .join('')}</svg>`
}
export function button(cmd: string, label: string, picture = cmd, text = '', extra = '') {
  return `<button data-cmd="${esc(cmd)}" title="${esc(label)}" aria-label="${esc(label)}" class="${extra}">${icon(picture)}${esc(text)}</button>`
}
let timeout = 0
export function toast(message: unknown, err = false) {
  const el = $('#toast')
  el.hidden = false
  el.classList.toggle('bad', err)
  el.textContent = String(message)
  window.clearTimeout(timeout)
  timeout = window.setTimeout(() => (el.hidden = true), err ? 8000 : 2800)
}
export function error(e: unknown) {
  toast(e, true)
}
export const dialog = $<HTMLDialogElement>('#modal')
export const popup = $('#popup')
export const hidePopup = () => {
  popup.hidden = true
  popup.replaceChildren()
  $$('.open[data-menu]').forEach((b) => b.classList.remove('open'))
}
export function showPopup(anchor: HTMLElement, html: string) {
  hidePopup()
  popup.innerHTML = html
  popup.hidden = false
  const b = anchor.getBoundingClientRect()
  popup.style.left = Math.max(5, Math.min(b.left, innerWidth - popup.offsetWidth - 6)) + 'px'
  popup.style.top =
    Math.max(
      4,
      b.bottom + popup.offsetHeight + 6 < innerHeight
        ? b.bottom + 4
        : Math.min(innerHeight - popup.offsetHeight - 6, b.top - popup.offsetHeight),
    ) + 'px'
  anchor.classList.add('open')
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as HTMLElement).closest('#popup,[data-menu]')) hidePopup()
})
window.addEventListener('blur', hidePopup)
window.addEventListener('resize', hidePopup)
export function panel(
  title: string,
  html: string,
  actions: string[][] = [],
  wide = false,
): Promise<string> {
  hidePopup()
  if (dialog.open) dialog.close('')
  dialog.className = wide ? 'wide' : ''
  dialog.innerHTML = `<form method="dialog"><div class="dialogTitle">${esc(title)}<button class="dismiss" type="button" title="关闭">${icon('close', 18)}</button></div><div class="dialogMain">${html}</div>${actions.length ? `<div class="choices">${actions.map(([k, n, style]) => `<button value="${esc(k)}" class="${style || ''}">${esc(n)}</button>`).join('')}</div>` : ''}</form>`
  $('.dismiss', dialog).onclick = () => dialog.close('')
  for (const b of $$('.choices button:not(.primary)', dialog)) b.setAttribute('formnovalidate', '')
  dialog.returnValue = ''
  dialog.showModal()
  $('input[autofocus]', dialog)?.focus()
  return new Promise(
    (resolve) =>
      (dialog.onclose = () => {
        dialog.onclose = null
        resolve(dialog.returnValue)
      }),
  )
}
export async function ask(title: string, message: string, options: string[][]) {
  return panel(title, '<p class="message">' + esc(message) + '</p>', options)
}
export async function promptText(title: string, value: string, hint: string) {
  const choice = await panel(
    title,
    `<input id="response" type="text" value="${esc(value)}" placeholder="${esc(hint)}" autofocus>`,
    [
      ['ok', '确定', 'primary'],
      ['', '取消'],
    ],
  )
  return choice === 'ok' ? $<HTMLInputElement>('#response').value.trim() : null
}
