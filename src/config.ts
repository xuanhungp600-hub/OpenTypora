import { pick, readDoc, filename, nativeOnly } from './bridge'
import { $, $$, esc, panel, ask, error, toast, dialog, button, icon } from './ui'
export const menus: Record<string, string[]> = {
  文件: [
    'new',
    'open',
    'quick',
    'folder',
    'recent',
    '-',
    'save',
    'saveAs',
    'saveAll',
    'versions',
    '-',
    'pdf',
    'html',
    'docx',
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
    'selectAll',
    'selectLine',
    'selectScope',
    'selectWord',
    'deleteWord',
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
    'math',
    'mermaid',
    'table',
    'rule',
  ],
  格式: [
    'bold',
    'italic',
    'footnote',
    'underline',
    'strike',
    'highlight',
    'code',
    'sup',
    'sub',
    'inlineMath',
    'clearFormat',
    '-',
    'link',
    'image',
    'toc',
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
    'focus',
    'typewriter',
    'full',
    '-',
    'zoomIn',
    'zoomOut',
    'reset',
    'night',
  ],
  扩展: ['plugins', 'keys', 'theme'],
  帮助: ['help', 'about'],
}
export const names: Record<string, string> = {
  quick: '快速打开…',
  selectLine: '选择当前行',
  selectScope: '选择格式范围',
  selectWord: '选择词语',
  deleteWord: '删除词语',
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
  recent: [] as string[],
  keys: {} as Record<string, string>,
  plugins: [] as Extension[],
}
export const prefs = { ...initial }
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('inkfold.prefs') || '{}'))
} catch {
  error('偏好设置读取失败，已使用默认值')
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
    localStorage.setItem('inkfold.prefs', JSON.stringify(prefs))
  } catch {
    error('保存设置失败，主题或插件可能过大。')
  }
}
const themes: Record<string, string> = { light: '清瓷', cream: '暖纸', night: '夜墨', forest: '松间' }
const style = document.createElement('style')
document.head.append(style)
export function apply() {
  const root = document.documentElement
  root.dataset.theme = prefs.theme
  root.dataset.font = prefs.font
  document.body.classList.toggle('typewriter', prefs.typewriter)
  root.style.setProperty('--size', prefs.size + 'px')
  root.style.setProperty('--measure', prefs.measure + 'px')
  root.style.setProperty('--side', Math.min(prefs.width, innerWidth * 0.45) + 'px')
  $('#side').hidden = !prefs.side
  $('#tools').hidden = !prefs.toolbar
  style.textContent = prefs.theme === 'custom' ? prefs.customCSS : ''
  savePrefs()
}
export const pluginName = (i: number) => 'plugin.' + i
export function registerPlugins() {
  for (const id of Object.keys(names)) if (id.startsWith('plugin.')) delete names[id]
  prefs.plugins.forEach((p, i) => (names[pluginName(i)] = p.name))
  menus.扩展 = [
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
export async function settings(section: string, changed: () => void) {
  const tabs: Record<string, string> = {
    settings: '常规',
    writing: '写作',
    theme: '外观',
    keys: '快捷键',
    plugins: '插件',
  }
  const row = (name: string, control: string) =>
    `<label class="setting"><span>${esc(name)}</span>${control}</label>`
  type Flag = { [P in keyof typeof prefs]: (typeof prefs)[P] extends boolean ? P : never }[keyof typeof prefs]
  const toggle = (k: Flag) => `<input type="checkbox" data-toggle="${k}" ${prefs[k] ? 'checked' : ''}>`
  const render = () => {
    const page = $('#options')
    $$('#categories button').forEach((b) => b.classList.toggle('active', section === b.dataset.page))
    if (section === 'settings') {
      page.innerHTML =
        row('显示格式工具栏', toggle('toolbar')) +
        row('PDF 与打印使用紧凑排版', toggle('compactPrint')) +
        row('启动时恢复上次打开的文档', toggle('restore')) +
        row('保留本地版本历史', toggle('revisions')) +
        '<p>每份文档最多保留 10 份旧正文，按分钟合并，超过 100 万字符跳过。历史以明文保存在本机，关闭后仍可在文件菜单中查看或清除。</p>' +
        row('停止输入 2 秒后自动保存已有文件', toggle('autosave')) +
        '<p>未保存内容会暂存于本机以便意外退出时恢复。主动放弃的改动不会恢复。</p>' +
        row('最近打开的文件', '<button type="button" class="outline" id="clearHistory">清除记录</button>')
      $('#clearHistory').onclick = () => {
        prefs.recent = []
        savePrefs()
        changed()
        toast('最近打开记录已清除')
      }
    } else if (section === 'writing') {
      page.innerHTML =
        row('Enter 开始新段落，Shift + Enter 段内换行', toggle('paragraphs')) +
        row('自动配对括号、引号与选中内容', toggle('pairs')) +
        row('输入时提示表情、代码语言和标题链接', toggle('suggestions')) +
        row('粘贴富文本时转换为 Markdown', toggle('richPaste')) +
        row('普通复制的纯文本保留 Markdown 标记', toggle('sourceCopy')) +
        row('预览和导出保留单次换行', toggle('exportBreaks')) +
        row('打字机模式保持光标居中', toggle('typewriter')) +
        row('打字机模式下，点击也跟随光标', toggle('followClick'))
    } else if (section === 'theme') {
      const palette = prefs.customCSS ? { ...themes, custom: prefs.customName } : themes
      page.innerHTML =
        '<div class="swatches">' +
        Object.entries(palette)
          .map(
            ([k, v]) =>
              `<button type="button" data-skin="${k}" class="${prefs.theme === k ? 'chosen' : ''}"><b data-theme="${k}">Aa</b>${esc(v)}</button>`,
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
        row('自定义主题', '<button type="button" class="outline" id="importCSS">导入本地 CSS…</button>')
      $$('[data-skin]').forEach(
        (b) =>
          (b.onclick = () => {
            prefs.theme = b.dataset.skin!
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
      $('#importCSS').onclick = async () => {
        try {
          nativeOnly()
          const path = await pick('选择可信的 CSS 主题', ['css'])
          if (!path) return
          const css = (await readDoc(path)).text
          if (css.length > 250000 || /@import|url\s*\(/i.test(css))
            throw Error('请使用不包含外部引用的本地 CSS，最大 250 KB。')
          prefs.customCSS = css
          prefs.customName = filename(path)
          prefs.theme = 'custom'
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
    $$('[data-toggle]', page).forEach(
      (b) =>
        (b.onchange = () => {
          prefs[b.dataset.toggle as Flag] = (b as HTMLInputElement).checked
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
