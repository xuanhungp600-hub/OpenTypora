import { languageChoices, validLanguage } from './code-languages'
import { open, invoke, desktop, pick, readDoc, filename, nativeOnly, extensions } from './bridge'
import { $, $$, esc, panel, ask, error, toast, dialog, button, icon } from './ui'
export const menus: Record<string, string[]> = {
  文件: [
    'new',
    'newWindow',
    'treeCreate',
    'open',
    'quick',
    'folder',
    'recent',
    'folders',
    'importFile',
    'reopenEncoding',
    'reload',
    '-',
    'save',
    'saveAs',
    'saveAll',
    'versions',
    'fileActions',
    '-',
    'pdf',
    'html',
    'docx',
    'moreExports',
    'repeatExport',
    'multiExport',
    'exportOptions',
    'print',
    '-',
    'closeTab',
    'quit',
  ],
  编辑: [
    'undo',
    'redo',
    '-',
    'copyMarkdown',
    'copyOptions',
    'selectAll',
    'selectLine',
    'selectScope',
    'selectWord',
    'deleteWord',
    'selectSentence',
    'selectParagraph',
    'deleteSentence',
    'deleteParagraph',
    'lineActions',
    'tidy',
    'jumpSelection',
    '-',
    'find',
    'nextMatch',
    'prevMatch',
    'replace',
    'workspace',
    '-',
    'command',
    'settings',
  ],
  段落: [
    'paragraph',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'headingUp',
    'headingDown',
    '-',
    'quote',
    'ul',
    'ol',
    'task',
    'toggleTask',
    'indent',
    'outdent',
    '-',
    'fence',
    'codeActions',
    'math',
    'mermaid',
    'table',
    'rule',
    'alerts',
    'beforeParagraph',
    'afterParagraph',
    'reference',
    'frontMatter',
  ],
  格式: [
    'bold',
    'italic',
    'footnote',
    'underline',
    'strike',
    'highlight',
    'code',
    'comment',
    'sup',
    'sub',
    'inlineMath',
    'clearFormat',
    '-',
    'link',
    'fileLink',
    'image',
    'media',
    'organizeImages',
    'refreshImages',
    'downloadImages',
    'uploadImages',
    'toc',
    'pageBreak',
    'refreshMath',
  ],
  视图: [
    'edit',
    'source',
    'preview',
    '-',
    'sidebar',
    'files',
    'articles',
    'outline',
    'toolbar',
    'floatTools',
    'statusbar',
    'statistics',
    'pinWindow',
    'readOnly',
    'focus',
    'typewriter',
    'full',
    '-',
    'zoomIn',
    'zoomOut',
    'reset',
    'night',
  ],
  扩展: ['codeOptions', 'exportOptions', 'plugins', 'keys', 'theme'],
  帮助: ['help', 'about'],
}
export const subMenus: Record<string, string[]> = {
  codeActions: [
    'codeLanguage',
    'copyCode',
    'copyFence',
    'indentCode',
    'indentBlock',
    'toggleCodeComment',
    '-',
    'beforeCode',
    'exitCode',
    'unwrapCode',
    'removeCode',
    '-',
    'codeOptions',
  ],
  fileActions: [
    'properties',
    'revealPath',
    'showInTree',
    'copyPath',
    'renameFile',
    'moveFile',
    'undoMove',
    'trashFile',
  ],
  copyOptions: ['copyPlain', 'copyHTML', 'copySimple', 'pastePlain'],
  lineActions: [
    'moveUp',
    'moveDown',
    'duplicateLine',
    'deleteLine',
    'deleteScope',
    'toLineStart',
    'toLineEnd',
    'goto',
  ],
  tidy: ['trimTrailing', 'normalizeBlank', 'tabsToSpaces', 'spacesToTabs', 'smartPunctuation', 'spelling'],
  alerts: ['note', 'tip', 'important', 'warning', 'caution'],
  moreExports: ['htmlPlain', 'imageExport', 'odt', 'rtf', 'epub', 'tex', 'wiki', 'rst', 'textile', 'opml'],
}
export const names: Record<string, string> = {
  fileLink: '插入本地文件链接…',
  treeCreate: '在文件夹中新建…',
  readOnly: '只读模式',
  folders: '常用文件夹…',
  pinFolder: '固定当前文件夹',
  copyFence: '复制完整围栏',
  toggleCodeComment: '切换代码注释',
  codeActions: '代码工具',
  copyCode: '复制代码块内容',
  codeLanguage: '更改代码语言…',
  indentCode: '调整选中代码的缩进',
  indentBlock: '调整整个代码块的缩进',
  beforeCode: '在代码块前插入段落',
  exitCode: '跳出代码块',
  unwrapCode: '转为普通文本',
  removeCode: '删除代码块',
  codeOptions: '代码块设置…',
  beforeParagraph: '在上方插入段落',
  afterParagraph: '在下方插入段落',
  reference: '链接引用…',
  frontMatter: '文档元数据 · YAML',
  alerts: '警告框',
  note: '备注 · Note',
  tip: '提示 · Tip',
  important: '重要 · Important',
  warning: '警告 · Warning',
  caution: '注意 · Caution',
  comment: '注释',
  pageBreak: '分页符',
  refreshMath: '重新渲染公式与图表',
  refreshImages: '重新加载所有本地图片',
  copyOptions: '复制和粘贴',
  copyPlain: '复制为纯文本',
  copyHTML: '复制为 HTML 代码',
  copySimple: '复制并简化格式',
  pastePlain: '粘贴为纯文本',
  lineActions: '行与选区',
  moveUp: '上移当前行',
  moveDown: '下移当前行',
  duplicateLine: '复制到下一行',
  deleteLine: '删除当前行',
  deleteScope: '删除格式范围',
  toLineStart: '删除到行首',
  toLineEnd: '删除到行尾',
  goto: '跳转到行…',
  tidy: '空白、标点与拼写',
  trimTrailing: '清理行尾空白（保留硬换行）',
  normalizeBlank: '合并多余空行',
  tabsToSpaces: '行首制表符转空格',
  spacesToTabs: '行首空格转制表符',
  smartPunctuation: '智能引号与破折号',
  spelling: '拼写检查',
  newWindow: '新建窗口',
  reopenEncoding: '指定编码重新打开…',
  reload: '从磁盘重新加载',
  fileActions: '文档操作',
  properties: '文档属性…',
  revealPath: '在资源管理器中显示',
  showInTree: '在文件树中定位',
  copyPath: '复制文件路径',
  renameFile: '重命名…',
  moveFile: '移动到…',
  undoMove: '撤销本次移动或重命名…',
  trashFile: '移入回收站…',
  multiExport: '多格式导出…',
  importFile: '导入文档…',
  moreExports: '其他导出格式',
  repeatExport: '按上次格式导出…',
  exportOptions: '导出设置…',
  htmlPlain: '无样式 HTML…',
  imageExport: '图片 · PNG / JPEG…',
  odt: 'OpenDocument · ODT…',
  rtf: '富文本 · RTF…',
  epub: '电子书 · EPUB…',
  tex: 'LaTeX…',
  wiki: 'MediaWiki…',
  rst: 'reStructuredText…',
  textile: 'Textile…',
  opml: 'OPML 大纲…',
  floatTools: '选中文字时显示工具栏',
  statusbar: '状态栏',
  statistics: '字数统计…',
  pinWindow: '窗口置顶',
  quick: '快速打开…',
  selectLine: '选择当前行',
  selectScope: '选择格式范围',
  selectWord: '选择词语',
  deleteWord: '删除词语',
  selectSentence: '选择当前句',
  deleteSentence: '删除当前句',
  selectParagraph: '选择当前段落或块',
  deleteParagraph: '删除当前段落或块',
  jumpSelection: '回到光标位置',
  copyMarkdown: '复制为 Markdown',
  headingUp: '提升标题级别',
  headingDown: '降低标题级别',
  indent: '增加缩进',
  outdent: '减少缩进',
  underline: '下划线',
  clearFormat: '清除格式',
  toggleTask: '切换任务状态',
  articles: '文档列表',
  typewriter: '打字机模式',
  nextMatch: '查找下一处',
  prevMatch: '查找上一处',
  new: '新建文档',
  open: '打开文件…',
  folder: '打开文件夹…',
  recent: '最近打开',
  save: '保存',
  saveAs: '另存为…',
  saveAll: '保存全部',
  versions: '本地版本历史…',
  footnote: '插入脚注',
  pdf: '导出 PDF…',
  html: '导出 HTML…',
  docx: '导出 Word…',
  print: '打印…',
  closeTab: '关闭标签页',
  quit: '退出墨栖',
  undo: '撤销',
  redo: '重做',
  selectAll: '全选',
  find: '查找',
  replace: '替换',
  workspace: '在文件夹中查找',
  command: '命令面板',
  settings: '偏好设置',
  paragraph: '正文',
  h1: '一级标题',
  h2: '二级标题',
  h3: '三级标题',
  h4: '四级标题',
  h5: '五级标题',
  h6: '六级标题',
  quote: '引用',
  ul: '无序列表',
  ol: '有序列表',
  task: '任务列表',
  fence: '代码块',
  math: '数学公式块',
  mermaid: 'Mermaid 图表',
  table: '表格',
  rule: '分隔线',
  bold: '粗体',
  italic: '斜体',
  strike: '删除线',
  highlight: '高亮',
  code: '行内代码',
  sup: '上标',
  sub: '下标',
  inlineMath: '行内公式',
  link: '链接…',
  image: '插入本地图片…',
  media: '插入本地音视频…',
  organizeImages: '整理文档图片…',
  downloadImages: '下载网络图片到本地…',
  uploadImages: '通过 PicGo 上传本地图片…',
  toc: '插入目录',
  edit: '写作',
  source: '源码',
  preview: '阅读预览',
  sidebar: '切换侧栏',
  files: '文件树',
  outline: '大纲',
  toolbar: '格式工具栏',
  focus: '专注写作',
  full: '全屏',
  zoomIn: '放大字号',
  zoomOut: '缩小字号',
  reset: '重置字号',
  night: '切换深浅色',
  plugins: '管理插件',
  theme: '主题与字体',
  keys: '自定义快捷键',
  help: '使用指南',
  about: '关于墨栖',
  nextTab: '下一个标签页',
  prevTab: '上一个标签页',
  reopen: '重新打开关闭的文档',
}
export const defaults: Record<string, string> = {
  new: 'Ctrl+N',
  newWindow: 'Ctrl+Shift+N',
  moveUp: 'Alt+ArrowUp',
  moveDown: 'Alt+ArrowDown',
  deleteLine: 'Ctrl+Shift+Backspace',
  indentBlock: 'Ctrl+Alt+L',
  indentCode: 'Ctrl+Alt+I',
  codeLanguage: 'Ctrl+Alt+G',
  copyCode: 'Ctrl+Alt+C',
  toggleCodeComment: 'Ctrl+Alt+/',
  repeatExport: 'Ctrl+Shift+E',
  goto: 'Ctrl+G',
  open: 'Ctrl+O',
  folder: 'Ctrl+Shift+O',
  save: 'Ctrl+S',
  saveAs: 'Ctrl+Shift+S',
  saveAll: 'Ctrl+Alt+S',
  print: 'Ctrl+Alt+P',
  quick: 'Ctrl+P',
  selectLine: 'Ctrl+L',
  selectScope: 'Ctrl+E',
  selectWord: 'Ctrl+D',
  deleteWord: 'Ctrl+Shift+D',
  jumpSelection: 'Ctrl+J',
  copyMarkdown: 'Ctrl+Shift+C',
  headingUp: 'Ctrl+=',
  headingDown: 'Ctrl+-',
  indent: 'Ctrl+[',
  outdent: 'Ctrl+]',
  underline: 'Ctrl+U',
  clearFormat: 'Ctrl+\\',
  toggleTask: 'Ctrl+Shift+Enter',
  nextMatch: 'F3',
  prevMatch: 'Shift+F3',
  closeTab: 'Ctrl+W',
  reopen: 'Ctrl+Shift+T',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y',
  selectAll: 'Ctrl+A',
  find: 'Ctrl+F',
  replace: 'Ctrl+H',
  workspace: 'Ctrl+Shift+F',
  command: 'Ctrl+Shift+P',
  settings: 'Ctrl+,',
  paragraph: 'Ctrl+0',
  h1: 'Ctrl+1',
  h2: 'Ctrl+2',
  h3: 'Ctrl+3',
  h4: 'Ctrl+4',
  h5: 'Ctrl+5',
  h6: 'Ctrl+6',
  quote: 'Ctrl+Shift+Q',
  ul: 'Ctrl+Shift+]',
  ol: 'Ctrl+Shift+[',
  task: 'Ctrl+Shift+X',
  fence: 'Ctrl+Shift+K',
  math: 'Ctrl+Shift+M',
  table: 'Ctrl+T',
  footnote: 'Ctrl+Alt+F',
  bold: 'Ctrl+B',
  italic: 'Ctrl+I',
  strike: 'Alt+Shift+5',
  highlight: 'Ctrl+Shift+H',
  code: 'Ctrl+Shift+`',
  link: 'Ctrl+K',
  image: 'Ctrl+Shift+I',
  source: 'Ctrl+/',
  preview: 'Ctrl+Shift+R',
  sidebar: 'Ctrl+Shift+L',
  focus: 'F8',
  typewriter: 'F9',
  outline: 'Ctrl+Shift+1',
  articles: 'Ctrl+Shift+2',
  files: 'Ctrl+Shift+3',
  full: 'F11',
  zoomIn: 'Ctrl+Shift+=',
  zoomOut: 'Ctrl+Shift+-',
  reset: 'Ctrl+Shift+0',
  nextTab: 'Ctrl+Tab',
  prevTab: 'Ctrl+Shift+Tab',
}
type Extension = { name: string; code: string }
const initial = {
  theme: 'light',
  font: 'sans',
  size: 17,
  measure: 760,
  side: true,
  width: 236,
  toolbar: false,
  floatTools: true,
  statusbar: true,
  zoomWheel: true,
  spelling: false,
  smartPunctuation: false,
  smartPairs: false,
  codeNumbers: false,
  codeWrap: true,
  sourceWrap: true,
  previewFences: true,
  codeScheme: 'auto',
  autoLinks: true,
  mathEngine: 'auto',
  inlineMath: true,
  legacyMath: false,
  mathBreaks: true,
  equationNumbers: 'none',
  codeShiftAuto: false,
  codeIndent: 4,
  codeTabs: false,
  codeDefault: '',
  codeApply: 'both',
  listIndent: 2,
  alignList: true,
  bullet: '-',
  repeatOne: false,
  defaultEol: 'CRLF',
  defaultExtension: 'md',
  dropAction: 'open',
  recordRecent: true,
  copyEmptyLine: false,
  cutEmptyLine: false,
  imageFolder: 'assets',
  imageDot: false,
  allowTransfers: false,
  showHidden: false,
  fileTypes: 'supported',
  fileFilter: '',
  startFolder: '',
  treeOrder: 'name',
  listOrder: 'name',
  foldersFirst: true,
  showCurrent: false,
  epubDepth: 3,
  usePandoc: false,
  exportStyle: 'paper',
  printHeader: '',
  printFooter: '',
  startChapters: false,
  imageFont: 17,
  printPaper: 'A4',
  printLandscape: false,
  printMargins: 'standard',
  imageWidth: 1024,
  imageQuality: 95,
  exportOutline: false,
  exportMedia: false,
  readPublishing: false,
  htmlProlog: '',
  htmlEpilog: '',
  formats: [] as { name: string; options: Record<string, unknown> }[],
  exportFolder: '',
  afterExport: false,
  lastExport: 'pdf',
  imageType: 'png',
  exportFront: true,
  exportOrder: [] as string[],
  exportHidden: [] as string[],
  exportLabels: {} as Record<string, string>,
  diagramTheme: 'default',
  pairs: true,
  paragraphs: true,
  typewriter: false,
  followClick: true,
  richPaste: true,
  sourceCopy: false,
  suggestions: true,
  exportBreaks: true,
  compactPrint: true,
  panel: 'outline',
  restore: true,
  revisions: false,
  autosave: false,
  customCSS: '',
  customName: '',
  savedThemes: [] as { name: string; css: string }[],
  lastLight: 'light',
  recent: [] as string[],
  recentDirs: [] as string[],
  pinnedDirs: [] as string[],
  outlineNumbers: false,
  outlineFollow: true,
  lastLanguage: '',
  codeUseLast: false,
  keys: {} as Record<string, string>,
  plugins: [] as Extension[],
}
export const prefs = { ...initial }
const settingsKey = 'inkfold.prefs'
let lastLocal: typeof prefs
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(settingsKey) || '{}'))
} catch {
  error('偏好设置读取失败，已使用默认值')
}
lastLocal = structuredClone(prefs)

// Update options that take effect on the next user action without rebuilding
// the active editor or interrupting a composition in another window.
export function watchSharedPrefs(changed: () => void) {
  window.addEventListener('storage', (event) => {
    if (event.key !== settingsKey || !event.newValue) return
    try {
      const next = JSON.parse(localStorage.getItem(settingsKey) || '{}')
      const sync = (k: keyof typeof prefs) => {
        Object.assign(prefs, { [k]: next[k] })
        Object.assign(lastLocal, { [k]: structuredClone(next[k]) })
        const field = document.querySelector<HTMLInputElement>('#options [data-toggle="' + k + '"]')
        if (field) field.checked = !!next[k]
        const option = document.querySelector<HTMLSelectElement>('#options [data-option="' + k + '"]')
        if (option) option.value = next[k]
      }
      const old = JSON.stringify([prefs.recent, prefs.recentDirs, prefs.pinnedDirs, prefs.recordRecent])
      for (const k of ['recordRecent', 'restore', 'copyEmptyLine', 'cutEmptyLine'] as const)
        if (typeof next[k] === 'boolean') sync(k)
      if (extensions.includes(next.defaultExtension)) sync('defaultExtension')
      if (['link', 'open'].includes(next.dropAction)) sync('dropAction')
      for (const k of ['recent', 'recentDirs', 'pinnedDirs'] as const)
        if (Array.isArray(next[k]) && next[k].every((p: unknown) => typeof p === 'string')) sync(k)
      if (old !== JSON.stringify([prefs.recent, prefs.recentDirs, prefs.pinnedDirs, prefs.recordRecent]))
        changed()
    } catch {
      // Keep this window's valid settings if storage was corrupted.
    }
  })
}
export function newExtension() {
  return extensions.includes(prefs.defaultExtension) ? prefs.defaultExtension : 'md'
}
export function exportItems(showAll = false) {
  const supported = ['pdf', 'html', 'docx', ...subMenus.moreExports]
  return [...new Set([...prefs.exportOrder, ...supported])].filter(
    (id) => supported.includes(id) && (showAll || !prefs.exportHidden.includes(id)),
  )
}
export function keys() {
  const bindings = { ...defaults, ...prefs.keys }
  // A newly introduced default must never mask a user's previous assignment.
  for (const [key, value] of Object.entries(prefs.keys)) {
    if (!value) continue
    for (const other in bindings) if (other !== key && bindings[other] === value) bindings[other] = ''
  }
  return bindings
}
export const caption = (id: string) => [names[id], keys()[id]].filter(Boolean).join('  ')
export function keyName(e: KeyboardEvent) {
  const code = e.code
  const val: Record<string, string> = {
    Space: 'Space',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Equal: '=',
    Minus: '-',
    Backquote: '`',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Backslash: '\\',
  }
  const key = val[code] || (/^(?:Digit|Key)/.test(code) ? code.slice(-1) : e.key)
  if (!key || /^(?:Shift|Control|Alt|Meta|Process|Dead|Unidentified)$/.test(key)) return ''
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}
export function savePrefs() {
  try {
    // A window that changes a folder or code language must not write an
    // older copy of another window's themes, keyboard bindings or history.
    const raw = localStorage.getItem(settingsKey)
    const next = { ...prefs }
    if (raw) {
      let stored: Partial<typeof prefs> = {}
      try {
        stored = JSON.parse(raw) || {}
      } catch {
        /* repair on save */
      }
      for (const key of Object.keys(prefs) as (keyof typeof prefs)[]) {
        if (Object.hasOwn(stored, key) && JSON.stringify(prefs[key]) === JSON.stringify(lastLocal[key]))
          Object.assign(next, { [key]: stored[key] })
      }
    }
    localStorage.setItem(settingsKey, JSON.stringify(next))
    lastLocal = structuredClone(prefs)
  } catch {
    error('保存设置失败，主题或插件可能过大。')
  }
}
const themes: Record<string, string> = {
  light: '清瓷',
  cream: '暖纸',
  night: '夜墨',
  forest: '松间',
  system: '跟随系统',
}
if (!Array.isArray(prefs.savedThemes)) prefs.savedThemes = []
// Migrate the single custom theme saved by older builds without duplicating it.
if (prefs.customCSS && !prefs.savedThemes.some((t) => t.name === prefs.customName)) {
  prefs.savedThemes.push({ name: prefs.customName || '自定义.css', css: prefs.customCSS })
  prefs.customName ||= '自定义.css'
}
prefs.customCSS = ''
const systemDark = matchMedia('(prefers-color-scheme: dark)')
export const effectiveTheme = () =>
  prefs.theme === 'system' ? (systemDark.matches ? 'night' : 'light') : prefs.theme
systemDark.addEventListener('change', () => {
  if (prefs.theme === 'system') document.documentElement.dataset.theme = effectiveTheme()
})
export function toggleNight() {
  if (effectiveTheme() === 'night')
    prefs.theme = prefs.lastLight === 'system' || prefs.lastLight === 'night' ? 'light' : prefs.lastLight
  else {
    prefs.lastLight = prefs.theme
    prefs.theme = 'night'
  }
  apply()
}
function installCss(name: string, css: string) {
  if (!css.trim() || css.length > 250000 || /@import|url\s*\(/i.test(css))
    throw Error('请使用不包含外部引用的本地 CSS，最多 25 万个字符。')
  const next = [...prefs.savedThemes]
  const found = next.findIndex((item) => item.name.toLowerCase() === name.toLowerCase())
  if (found >= 0) next[found] = { name, css }
  else next.push({ name, css })
  if (next.reduce((size, t) => size + t.css.length, 0) > 1500000)
    throw Error('主题总长度超过 150 万个字符，请先移除不用的主题。')
  const value = { ...prefs, savedThemes: next, customName: name, theme: 'custom' }
  localStorage.setItem('inkfold.prefs', JSON.stringify(value))
  Object.assign(prefs, value)
}
const style = document.createElement('style')
document.head.append(style)
export function apply() {
  const root = document.documentElement
  root.dataset.theme = effectiveTheme()
  root.dataset.font = prefs.font
  root.dataset.codeScheme = prefs.codeScheme
  document.body.classList.toggle('typewriter', prefs.typewriter)
  root.style.setProperty('--size', prefs.size + 'px')
  root.style.setProperty('--measure', prefs.measure + 'px')
  root.style.setProperty('--side', Math.min(prefs.width, innerWidth * 0.45) + 'px')
  $('footer').hidden = !prefs.statusbar
  $('#side').hidden = !prefs.side
  $('#tools').hidden = !prefs.toolbar
  const css =
    prefs.theme === 'custom' ? prefs.savedThemes.find((t) => t.name === prefs.customName)?.css || '' : ''
  if (style.textContent !== css) style.textContent = css
  savePrefs()
}
export const pluginName = (i: number) => 'plugin.' + i
export function registerPlugins() {
  for (const id of Object.keys(names)) if (id.startsWith('plugin.')) delete names[id]
  prefs.plugins.forEach((p, i) => (names[pluginName(i)] = p.name))
  menus.扩展 = [
    'codeOptions',
    'exportOptions',
    'plugins',
    'keys',
    'theme',
    ...(prefs.plugins.length ? ['-', ...prefs.plugins.map((_, i) => pluginName(i))] : []),
  ]
}
registerPlugins()
export function runPlugin(i: number, text: string, selection: string): Promise<string> {
  const ext = prefs.plugins[i]
  const script = `"use strict";self.onmessage = async ({data})=>{
      try{const output=await (async ({text,selection})=>{${ext.code}\n})(data)
      if(typeof output!=='string')throw Error("插件必须返回字符串")
      postMessage({output})}catch(e){postMessage({error:String(e)})}
    }`
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
  return new Promise((resolve, reject) => {
    const worker = new Worker(url)
    const stop = () => {
      window.clearTimeout(timer)
      worker.terminate()
      URL.revokeObjectURL(url)
    }
    const timer = window.setTimeout(() => {
      stop()
      reject('插件运行超时')
    }, 5000)
    worker.onmessage = (e) => {
      stop()
      if (typeof e.data?.output === 'string') resolve(e.data.output)
      else reject(e.data?.error || '无效的插件输出')
    }
    worker.onerror = (e) => {
      stop()
      reject(e.message || '插件执行失败')
    }
    worker.postMessage({ text, selection })
  })
}
// Presets affect layout only. Enabling transfers, launching a converter or
// changing output folders always remains an explicit user preference.
const profileKeys = [
  'printPaper',
  'printLandscape',
  'printMargins',
  'printHeader',
  'printFooter',
  'startChapters',
  'compactPrint',
  'exportStyle',
  'imageFont',
  'imageType',
  'imageQuality',
  'imageWidth',
  'epubDepth',
  'exportOutline',
  'exportFront',
  'exportBreaks',
  'htmlProlog',
  'htmlEpilog',
] as const
const sortOptions = {
  name: '名称 · 升序',
  reverse: '名称 · 降序',
  changed: '最近修改',
  created: '最近创建',
  bytes: '文件大小 · 从大到小',
}
export async function settings(section: string, changed: () => void, forgetClosed: () => void) {
  const tabs: Record<string, string> = {
    settings: '常规',
    writing: '写作',
    codeOptions: '代码',
    exportOptions: '导出',
    theme: '外观',
    keys: '快捷键',
    plugins: '插件',
  }
  const row = (name: string, control: string) =>
    `<label class="setting"><span>${esc(name)}</span>${control}</label>`
  type Flag = { [P in keyof typeof prefs]: (typeof prefs)[P] extends boolean ? P : never }[keyof typeof prefs]
  const toggle = (k: Flag) => `<input type="checkbox" data-toggle="${k}" ${prefs[k] ? 'checked' : ''}>`
  const select = (name: keyof typeof prefs, opts: Record<string, string>) =>
    '<select data-option="' +
    name +
    '">' +
    Object.entries(opts)
      .map(
        ([key, label]) =>
          '<option value="' +
          esc(key) +
          '" ' +
          (String(prefs[name]) === key ? 'selected' : '') +
          '>' +
          esc(label) +
          '</option>',
      )
      .join('') +
    '</select>'
  const renderExportList = () => {
    const list = $('#exportList'),
      order = exportItems(true)
    list.innerHTML =
      '<h4>导出菜单</h4>' +
      order
        .map(
          (id, i) =>
            '<div class="setting"><input type="checkbox" aria-label="显示' +
            esc(names[id]) +
            '" ' +
            (prefs.exportHidden.includes(id) ? '' : 'checked') +
            ' data-visible="' +
            id +
            '"><input aria-label="格式名称" data-rename="' +
            id +
            '" value="' +
            esc(prefs.exportLabels[id] || names[id]) +
            '"><button type="button" data-sort="' +
            i +
            '" ' +
            (i === 0 ? 'disabled' : '') +
            '>上移</button><button type="button" data-down="' +
            i +
            '" ' +
            (i === order.length - 1 ? 'disabled' : '') +
            '>下移</button></div>',
        )
        .join('')
    for (const control of $$('input', list))
      control.onchange = () => {
        const input = control as HTMLInputElement
        if (input.dataset.rename)
          prefs.exportLabels[input.dataset.rename] =
            input.value.trim().slice(0, 48) || names[input.dataset.rename]
        else {
          const id = input.dataset.visible!
          prefs.exportHidden = prefs.exportHidden.filter((x) => x !== id)
          if (!input.checked) prefs.exportHidden.push(id)
        }
        savePrefs()
        changed()
      }
    for (const control of $$('button', list))
      control.onclick = () => {
        const i = Number(control.dataset.sort ?? control.dataset.down),
          j = i + (control.dataset.down ? 1 : -1)
        if (j < 0 || j >= order.length) return
        ;[order[i], order[j]] = [order[j], order[i]]
        prefs.exportOrder = order
        savePrefs()
        renderExportList()
      }
  }
  const render = () => {
    const page = $('#options')
    $$('#categories button').forEach((b) => b.classList.toggle('active', section === b.dataset.page))
    if (section === 'settings') {
      page.innerHTML =
        row('显示格式工具栏', toggle('toolbar')) +
        row('选中文字后显示浮动工具栏', toggle('floatTools')) +
        row('显示状态栏', toggle('statusbar')) +
        row('Ctrl + 滚轮调整字号', toggle('zoomWheel')) +
        row('新建文件换行符', select('defaultEol', { CRLF: 'Windows · CRLF', LF: 'Unix · LF' })) +
        row(
          '新建文档的扩展名',
          select('defaultExtension', Object.fromEntries(extensions.map((ext) => [ext, '.' + ext]))),
        ) +
        row('拖入文件或文件夹', select('dropAction', { open: '打开或导入', link: '在光标处插入相对链接' })) +
        row(
          '文件树与列表',
          select('fileTypes', { supported: 'Markdown 与文本', markdown: '仅 Markdown', all: '所有文件' }),
        ) +
        row('文件树排序', select('treeOrder', sortOptions)) +
        row('文档列表排序', select('listOrder', sortOptions)) +
        row('文件树中优先列出文件夹', toggle('foldersFirst')) +
        row('显示隐藏文件及目录', toggle('showHidden')) +
        row(
          '排除文件名（逗号分隔，支持 *）',
          '<input id="fileFilter" placeholder="*.tmp, build" value="' + esc(prefs.fileFilter) + '">',
        ) +
        row(
          '本地图片存放在',
          select('imageFolder', {
            assets: 'assets',
            named: '文档名.assets',
            images: 'images',
            same: '文档所在目录',
          }),
        ) +
        row('相对图片路径添加 ./', toggle('imageDot')) +
        row('允许手动下载图片和调用本机 PicGo', toggle('allowTransfers')) +
        '<p>仅在「格式」菜单中手动选图并确认后传输。打开文档、粘贴、预览和导出不会触发图床上传或图片下载。</p>' +
        row('PDF 与打印使用紧凑排版', toggle('compactPrint')) +
        row('启动时恢复上次打开的文档', toggle('restore')) +
        row('记录最近打开的文件和文件夹', toggle('recordRecent')) +
        '<p>关闭后不再添加最近记录。已有记录可在下方清除。固定文件夹、启动时恢复和草稿暂存分别管理。</p>' +
        row(
          '启动文件夹',
          '<button type="button" class="outline" id="chooseStartDir">选择…</button> <button type="button" class="outline" id="clearStartDir">清除</button>',
        ) +
        '<p id="startDir" class="ink-dir-path">' +
        esc(prefs.startFolder || '沿用上次目录或打开文档的位置') +
        '</p>' +
        row('保留本地版本历史', toggle('revisions')) +
        '<p>每份文档最多保留 10 份旧正文，按分钟合并，超过 100 万字符跳过。历史以明文保存在本机，关闭后仍可在文件菜单中查看或清除。</p>' +
        row('停止输入 2 秒后自动保存已有文件', toggle('autosave')) +
        '<p>未保存内容会暂存于本机以便意外退出时恢复。主动放弃的改动不会恢复。</p>' +
        row('最近打开的文件', '<button type="button" class="outline" id="clearHistory">清除记录</button>')
      $<HTMLInputElement>('#fileFilter').onchange = (e) => {
        prefs.fileFilter = (e.target as HTMLInputElement).value.slice(0, 500)
        apply()
        changed()
      }
      const changeStart = (path: string) => {
        prefs.startFolder = path
        $('#startDir').textContent = path || '沿用上次目录或打开文档的位置'
        savePrefs()
      }
      $('#chooseStartDir').onclick = async () => {
        try {
          nativeOnly()
          const result = await open({ directory: true, title: '选择启动时打开的文件夹' })
          if (result) changeStart(result)
        } catch (e) {
          error(e)
        }
      }
      $('#clearStartDir').onclick = () => changeStart('')
      $('#clearHistory').onclick = () => {
        prefs.recent = []
        prefs.recentDirs = []
        forgetClosed()
        savePrefs()
        changed()
        toast('最近打开记录已清除')
      }
    } else if (section === 'writing') {
      page.innerHTML =
        row('Enter 开始新段落，Shift + Enter 段内换行', toggle('paragraphs')) +
        row('自动配对括号、引号与选中内容', toggle('pairs')) +
        row('自动配对行内 Markdown 符号', toggle('smartPairs')) +
        row('输入时转换引号与破折号', toggle('smartPunctuation')) +
        row('试用系统拼写检查（取决于 WebView2 词典）', toggle('spelling')) +
        row('显示当前标题的源标记', toggle('showCurrent')) +
        row('无序列表标记', select('bullet', { '-': '-', '*': '*', '+': '+' })) +
        row('有序列表统一用 1. 标记', toggle('repeatOne')) +
        row('列表缩进空格数', select('listIndent', { 2: '2', 3: '3', 4: '4' })) +
        row('按父级标记宽度对齐列表', toggle('alignList')) +
        row(
          '图表配色',
          select('diagramTheme', { default: '默认', neutral: '中性', dark: '深色', forest: '森林' }),
        ) +
        row(
          '公式引擎',
          select('mathEngine', { auto: '自动 · KaTeX 优先', mathjax: 'MathJax 4', katex: '仅 KaTeX' }),
        ) +
        row(
          '独立公式编号',
          select('equationNumbers', { none: '仅手动标签', ams: '按 AMS 环境编号', all: '所有独立公式' }),
        ) +
        row('识别单个美元符号内的行内公式', toggle('inlineMath')) +
        row('兼容旧式行内公式（允许紧靠空格或数字）', toggle('legacyMath')) +
        row('独立公式中按 \\\\ 或 \\newline 换行', toggle('mathBreaks')) +
        row('自动识别正文中的网址和邮箱', toggle('autoLinks')) +
        row('输入时提示表情、代码语言和标题链接', toggle('suggestions')) +
        row('粘贴富文本时转换为 Markdown', toggle('richPaste')) +
        row('普通复制的纯文本保留 Markdown 标记', toggle('sourceCopy')) +
        row('未选中文字时，Ctrl+C 复制整行', toggle('copyEmptyLine')) +
        row('未选中文字时，Ctrl+X 剪切整行', toggle('cutEmptyLine')) +
        row('预览和导出保留单次换行', toggle('exportBreaks')) +
        row('打字机模式保持光标居中', toggle('typewriter')) +
        row('打字机模式下，点击也跟随光标', toggle('followClick'))
    } else if (section === 'codeOptions') {
      page.innerHTML =
        row(
          '代码配色',
          select('codeScheme', { auto: '随主题', ink: '深色墨蓝', paper: '浅色手稿', mono: '单色' }),
        ) +
        row('显示行号', toggle('codeNumbers')) +
        row('代码块长行自动换行', toggle('codeWrap')) +
        row('源码模式长行自动换行', toggle('sourceWrap')) +
        row('编辑图表和公式围栏时同步预览', toggle('previewFences')) +
        row('Shift + Tab 自动调整所选代码缩进', toggle('codeShiftAuto')) +
        row('缩进宽度', select('codeIndent', { 2: '2', 3: '3', 4: '4', 8: '8' })) +
        row('缩进使用制表符', toggle('codeTabs')) +
        row(
          '默认代码语言',
          '<input id="codeDefault" list="codeList" placeholder="留空即不指定" autocomplete="off" maxlength="50" value="' +
            esc(prefs.codeDefault) +
            '"><datalist id="codeList">' +
            languageChoices.map((v) => '<option value="' + esc(v) + '"></option>').join('') +
            '</datalist>',
        ) +
        row('沿用最近使用的代码语言', toggle('codeUseLast')) +
        row(
          '默认语言用于',
          select('codeApply', { both: '所有新代码块', typed: '手写围栏', menu: '菜单和快捷键' }),
        ) +
        '<p>在代码块内按 Ctrl+A 选中正文，再按一次选中全文。Ctrl+Enter 跳出，Ctrl+Alt+K 可备用插入。打印时始终换行。</p>'
      $<HTMLInputElement>('#codeDefault').onchange = (e) => {
        const input = e.target as HTMLInputElement
        if (!validLanguage(input.value.trim())) {
          input.value = prefs.codeDefault
          $('.hint').textContent = '请填写有效的语言标识'
          return
        }
        prefs.codeDefault = input.value.trim()
        savePrefs()
        changed()
      }
    } else if (section === 'exportOptions') {
      page.innerHTML =
        '<div class="publish-presets"><input id="profileLabel" maxlength="36" placeholder="给当前排版命名" aria-label="导出预设名称"><button id="captureProfile" class="outline" type="button">保存排版预设</button></div>' +
        prefs.formats
          .map(
            (format, i) =>
              '<div class="publish-presets"><span>' +
              esc(format.name) +
              '</span><button type="button" data-profile="' +
              i +
              '">应用</button><button type="button" data-discard-profile="' +
              i +
              '">移除</button></div>',
          )
          .join('') +
        row('PDF 纸张', select('printPaper', { A4: 'A4', A5: 'A5', Letter: 'Letter', Legal: 'Legal' })) +
        row('横向打印', toggle('printLandscape')) +
        row('页边距', select('printMargins', { narrow: '窄', standard: '标准', wide: '宽' })) +
        row(
          '页眉',
          '<input data-option="printHeader" maxlength="120" value="' +
            esc(prefs.printHeader) +
            '" placeholder="{title}">',
        ) +
        row(
          '页脚',
          '<input data-option="printFooter" maxlength="120" value="' +
            esc(prefs.printFooter) +
            '" placeholder="{page} / {pages}">',
        ) +
        '<p>支持 {title}、{author}、{date}、{page} 和 {pages}，也可写 ${pageNo} / ${pageCount}。页眉页脚需要支持分页边距盒的 WebView2。</p>' +
        row('读取文档 YAML 元数据和页眉页脚', toggle('readPublishing')) +
        '<p>允许使用 title、author、date、keywords 等文本字段。header 和 footer 仅覆盖当前文档，不改变全局设置。</p>' +
        row('每个一级标题另起一页', toggle('startChapters')) +
        row(
          '导出外观（HTML、PDF 和图片）',
          select('exportStyle', {
            paper: '白纸',
            current: '当前主题配色',
            cream: '暖纸',
            night: '夜墨',
            forest: '松间',
          }),
        ) +
        row(
          '图片字号',
          select('imageFont', {
            14: '14 px',
            16: '16 px',
            17: '17 px',
            18: '18 px',
            20: '20 px',
            22: '22 px',
          }),
        ) +
        row('EPUB 目录层级', select('epubDepth', { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6' })) +
        row('使用外部 Pandoc 转换八种扩展格式', toggle('usePandoc')) +
        row('紧凑分页', toggle('compactPrint')) +
        row('HTML 增加可折叠目录', toggle('exportOutline')) +
        row(
          'HTML 开头文字',
          '<input data-option="htmlProlog" maxlength="400" placeholder="如 {author} · {date}" value="' +
            esc(prefs.htmlProlog) +
            '">',
        ) +
        row(
          'HTML 结尾文字',
          '<input data-option="htmlEpilog" maxlength="400" placeholder="如 © {author}" value="' +
            esc(prefs.htmlEpilog) +
            '">',
        ) +
        row('HTML 内嵌本地音视频（合计 48 MiB 以内）', toggle('exportMedia')) +
        row('导出保留 YAML 区块', toggle('exportFront')) +
        row('图片格式', select('imageType', { png: 'PNG', jpg: 'JPEG' })) +
        row(
          '图片宽度',
          select('imageWidth', { 800: '800 px', 1024: '1024 px', 1440: '1440 px', 1920: '1920 px' }),
        ) +
        row('JPEG 质量', select('imageQuality', { 75: '75%', 85: '85%', 95: '95%', 100: '100%' })) +
        row('导出后在资源管理器中显示', toggle('afterExport')) +
        row(
          '默认导出位置',
          '<button class="outline" type="button" id="targetFolder">选择文件夹…</button><button type="button" id="resetFolder">重置</button>',
        ) +
        '<p>' +
        esc(prefs.exportFolder || '默认与文档同目录') +
        '</p><p id="pandocState">正在检查本地转换器…</p><div id="exportList"></div>'
      $('#captureProfile').onclick = () => {
        const name = $<HTMLInputElement>('#profileLabel').value.trim()
        if (!name) {
          $('.hint').textContent = '请先输入预设名称。'
          return
        }
        const options = Object.fromEntries(profileKeys.map((key) => [key, prefs[key]]))
        prefs.formats = [{ name, options }, ...prefs.formats.filter((item) => item.name !== name)]
        savePrefs()
        $('.hint').textContent = ''
        render()
      }
      for (const item of $$('[data-profile]', page))
        item.onclick = () => {
          const { name, options } = prefs.formats[Number(item.dataset.profile)]
          for (const key of profileKeys)
            if (typeof options[key] === typeof initial[key]) Object.assign(prefs, { [key]: options[key] })
          apply()
          changed()
          render()
          toast('已应用排版预设 · ' + name)
        }
      for (const item of $$('[data-discard-profile]', page))
        item.onclick = () => {
          prefs.formats.splice(Number(item.dataset.discardProfile), 1)
          savePrefs()
          render()
        }
      $('#targetFolder').onclick = async () => {
        try {
          nativeOnly()
          const result = await open({ directory: true })
          if (result) {
            prefs.exportFolder = result
            savePrefs()
            render()
          }
        } catch (e) {
          error(e)
        }
      }
      $('#resetFolder').onclick = () => {
        prefs.exportFolder = ''
        savePrefs()
        render()
      }
      const label = $('#pandocState')
      if (desktop)
        invoke<boolean>('has_pandoc')
          .then((ok) => {
            label.textContent = ok
              ? '已找到本地 Pandoc。13 类导出均可内置完成，外部转换为可选项。'
              : '未找到本地 Pandoc，已支持内置导出。更多文档导入格式需要 Pandoc。'
          })
          .catch(error)
      else label.textContent = '桌面版支持检查本地 Pandoc。'
      renderExportList()
    } else if (section === 'theme') {
      const palette = {
        ...themes,
        ...Object.fromEntries(prefs.savedThemes.map((t, i) => ['css-' + i, t.name])),
      }
      const selected =
        prefs.theme === 'custom'
          ? 'css-' + prefs.savedThemes.findIndex((t) => t.name === prefs.customName)
          : prefs.theme
      page.innerHTML =
        '<div class="swatches">' +
        Object.entries(palette)
          .map(
            ([k, v]) =>
              `<button type="button" data-skin="${k}" title="${esc(v)}" class="${selected === k ? 'chosen' : ''}"><b data-theme="${k === 'system' ? (systemDark.matches ? 'night' : 'light') : k}">Aa</b><span>${esc(v)}</span></button>`,
          )
          .join('') +
        '</div>' +
        row(
          '正文字体',
          `<select id="font">${Object.entries({ sans: '系统黑体', serif: '宋体', mono: '等宽字体' })
            .map(([k, v]) => `<option value="${k}" ${prefs.font === k ? 'selected' : ''}>${v}</option>`)
            .join('')}</select>`,
        ) +
        row(
          '字号',
          `<input type="range" id="size" min="12" max="30" value="${prefs.size}"><output>${prefs.size}px</output>`,
        ) +
        row(
          '行宽',
          `<input type="range" id="measure" min="500" max="1100" step="20" value="${prefs.measure}"><output>${prefs.measure}px</output>`,
        ) +
        row(
          '自定义主题',
          '<input type="file" id="cssFile" accept=".css,text/css" hidden><button type="button" class="outline" id="importCSS">导入本地 CSS…</button>',
        ) +
        (prefs.theme === 'custom'
          ? row(prefs.customName, '<button type="button" id="removeCSS" class="remove">移除当前主题</button>')
          : '') +
        '<p>只导入可信的 UTF-8 文件。同名文件将更新已保存的主题。移除主题会保留磁盘上的文件。</p>'
      $$('[data-skin]').forEach(
        (b) =>
          (b.onclick = () => {
            const skin = b.dataset.skin!
            if (skin.startsWith('css-')) {
              prefs.customName = prefs.savedThemes[Number(skin.slice(4))].name
              prefs.theme = 'custom'
            } else prefs.theme = skin
            apply()
            render()
            changed()
          }),
      )
      $('#font').onchange = (e) => {
        prefs.font = (e.target as HTMLSelectElement).value
        apply()
      }
      for (const k of ['size', 'measure'] as const) {
        const el = $<HTMLInputElement>('#' + k)
        el.oninput = () => {
          prefs[k] = Number(el.value)
          el.nextElementSibling!.textContent = el.value + 'px'
          apply()
        }
      }
      const picker = $<HTMLInputElement>('#cssFile')
      $('#importCSS').onclick = () => picker.click()
      const remove = $('#removeCSS')
      if (remove)
        remove.onclick = () => {
          prefs.savedThemes = prefs.savedThemes.filter((t) => t.name !== prefs.customName)
          prefs.customName = prefs.savedThemes[0]?.name || ''
          prefs.theme = 'light'
          if (prefs.lastLight === 'custom') prefs.lastLight = 'light'
          apply()
          render()
          changed()
        }
      picker.onchange = async () => {
        const file = picker.files?.[0]
        if (!file) return
        try {
          if (!/\.css$/i.test(file.name) || file.size > 1000000) throw Error('请选择本地 CSS 文件。')
          const css = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
          if (!picker.isConnected) return
          installCss(file.name, css)
          $('.hint').textContent = ''
          apply()
          render()
          changed()
        } catch (e) {
          $('.hint').textContent = String(e)
        }
      }
    } else if (section === 'keys') {
      page.innerHTML =
        '<p>选中输入框后按组合键，按退格取消绑定。编辑器自身的标准快捷键仍可用。</p><button type="button" id="resetKeys" class="outline">恢复默认</button>' +
        Object.entries(names)
          .map(([k, v]) =>
            row(v, `<input readonly class="keybox" data-key="${k}" value="${esc(keys()[k] || '')}">`),
          )
          .join('')
      $('#resetKeys').onclick = () => {
        prefs.keys = {}
        savePrefs()
        render()
        changed()
      }
      $$('.keybox').forEach(
        (b) =>
          (b.onkeydown = (e) => {
            if (e.key === 'Tab' || e.key === 'Escape') return
            e.preventDefault()
            const key = keyName(e)
            if (!key) return
            const k = b.dataset.key!
            if (key === 'Backspace') prefs.keys[k] = ''
            else if (e.ctrlKey || e.altKey || /^F\d+$/.test(key)) {
              const prior = Object.keys(keys()).find((c) => keys()[c] === key && c !== k)
              if (prior) {
                $('.hint').textContent = '已用于「' + names[prior] + '」'
                return
              }
              prefs.keys[k] = key
            } else return
            $('.hint').textContent = ''
            ;(b as HTMLInputElement).value = prefs.keys[k]
            savePrefs()
            changed()
          }),
      )
    } else {
      page.innerHTML =
        '<p>只导入你信任的 JavaScript。插件由你手动触发，能读取整篇文档并替换选区或全文。插件在单独的 Worker 中运行。</p><button class="outline" type="button" id="installPlugin">添加插件…</button>' +
        prefs.plugins
          .map((p, i) => row(p.name, `<button type="button" class="remove" data-remove="${i}">移除</button>`))
          .join('')
      $('#installPlugin').onclick = async () => {
        try {
          nativeOnly()
          const path = await pick('选择可信的插件文件', ['js'])
          if (!path) return
          const code = (await readDoc(path)).text
          if (!code.trim() || code.length > 100000) throw Error('插件不能为空且不能大于 100 KB')
          const name = filename(path).replace(/\.js$/i, '')
          const found = prefs.plugins.findIndex((p) => p.name === name)
          if (found !== -1) prefs.plugins[found] = { name, code }
          else prefs.plugins.push({ name, code })
          savePrefs()
          registerPlugins()
          render()
        } catch (e) {
          $('.hint').textContent = String(e)
        }
      }
      $$('[data-remove]').forEach(
        (b) =>
          (b.onclick = () => {
            prefs.plugins.splice(Number(b.dataset.remove), 1)
            for (const k of Object.keys(prefs.keys)) if (k.startsWith('plugin.')) delete prefs.keys[k]
            savePrefs()
            registerPlugins()
            render()
          }),
      )
    }
    for (const field of $$('[data-option]', page)) {
      field.onchange = () => {
        const key = field.dataset.option as keyof typeof prefs
        const value = (field as HTMLSelectElement).value
        Object.assign(prefs, { [key]: typeof prefs[key] === 'number' ? Number(value) : value })
        apply()
        changed()
      }
    }
    $$('[data-toggle]', page).forEach(
      (b) =>
        (b.onchange = () => {
          prefs[b.dataset.toggle as Flag] = (b as HTMLInputElement).checked
          if (b.dataset.toggle === 'recordRecent' && !prefs.recordRecent) forgetClosed()
          apply()
          changed()
        }),
    )
    page.scrollTop = 0
  }
  const done = panel(
    '偏好设置',
    `<div id="categories">${Object.entries(tabs)
      .map(([id, label]) => `<button type="button" data-page="${id}">${icon(id)}${label}</button>`)
      .join('')}</div><div id="options"></div><div class="hint"></div>`,
    [],
    true,
  )
  $$('#categories button').forEach(
    (b) =>
      (b.onclick = () => {
        section = b.dataset.page!
        $('.hint').textContent = ''
        render()
      }),
  )
  render()
  await done
}
