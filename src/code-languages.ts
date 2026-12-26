import highlighter from 'highlight.js'
import { fallback, hasFallback, streamLanguage } from './code-fallbacks'

for (const grammar of ['flow', 'flowchart', 'sequence']) {
  highlighter.registerLanguage(grammar, (h) => ({
    name: grammar,
    case_insensitive: true,
    keywords:
      'participant note title left right over of start end operation condition subroutine inputoutput parallel yes no',
    contains: [
      h.HASH_COMMENT_MODE,
      h.C_LINE_COMMENT_MODE,
      h.QUOTE_STRING_MODE,
      { className: 'symbol', begin: /--?>>?|=>/ },
      { className: 'title', begin: /^[\w.-]+(?=\s*(?:=>|--?>))/m },
    ],
  }))
}
highlighter.registerLanguage('pseudocode', (h) => ({
  name: 'Pseudocode',
  case_insensitive: true,
  keywords: {
    keyword:
      'algorithm begin end declare constant type endtype array of function endfunction procedure endprocedure returns return byval byref call if then else endif elseif case otherwise endcase for to step each in next endfor do while endwhile repeat until print output input read write openfile closefile readfile writefile append random seek getrecord putrecord break continue not and or div mod',
    type: 'integer real char string boolean date',
    literal: 'true false',
    built_in:
      'length substring mid left right ucase lcase upper lower toupper tolower int round rand randomnumber eof asc chr num_to_str str_to_num is_num',
  },
  contains: [
    h.C_LINE_COMMENT_MODE,
    h.HASH_COMMENT_MODE,
    h.QUOTE_STRING_MODE,
    h.APOS_STRING_MODE,
    h.NUMBER_MODE,
    { className: 'symbol', begin: /←|→|:=|<-|<>|<=|>=|≠|≤|≥/ },
  ],
}))
highlighter.registerLanguage('yara', (h) => ({
  name: 'YARA',
  keywords: 'rule private global meta strings condition and or not any of them all for in at true false',
  contains: [
    h.C_LINE_COMMENT_MODE,
    h.C_BLOCK_COMMENT_MODE,
    h.QUOTE_STRING_MODE,
    h.NUMBER_MODE,
    { className: 'variable', begin: /\$[\w]+/ },
  ],
}))
import { languages } from '@codemirror/language-data'
import { LanguageDescription } from '@codemirror/language'

const aliases: Record<string, string> = {
  'c++': 'cpp',
  'c#': 'csharp',
  'f#': 'fsharp',
  'objective-c': 'objectivec',
  py: 'python',
  ps1: 'powershell',
  vue: 'xml',
  'vue.js': 'xml',
  'vue-template': 'xml',
  svelte: 'xml',
  jsx: 'javascript',
  react: 'javascript',
  tsx: 'typescript',
  asp: 'aspnet',
  aspx: 'aspnet',
  'asp.net': 'aspnet',
  assembly: 'x86asm',
  asm: 'x86asm',
  nasm: 'x86asm',
  bhdl: 'vhdl',
  clike: 'c',
  cc: 'cpp',
  commonlisp: 'lisp',
  cassandra: 'cql',
  'xml-dtd': 'dtd',
  embeddedjs: 'ejs',
  gfm: 'markdown',
  htaccess: 'apache',
  htmlmixed: 'html',
  jade: 'pug',
  'text/javascript': 'javascript',
  jinja2: 'django',
  'obj-c': 'objectivec',
  octave: 'matlab',
  asciiarmor: 'pgp',
  'pgp-keys': 'pgp',
  'php+html': 'php',
  rlang: 'r',
  'r-lang': 'r',
  rst: 'rest',
  restructuredtext: 'rest',
  spreadsheet: 'excel',
  systemverilog: 'verilog',
  stex: 'latex',
  wiki: 'tiddlywiki',
  tikiwiki: 'tiki',
  'tiki-wiki': 'tiki',
  shell: 'bash',
  docker: 'dockerfile',
  batch: 'dos',
  bat: 'dos',
  vb: 'vbnet',
  url: 'uri',
  'shell-script': 'bash',
  shellscript: 'bash',
  console: 'shell',
  md: 'markdown',
  math: 'latex',
  katex: 'latex',
  tex: 'latex',
  'js-sequence-diagrams': 'sequence',
  'structured-text': 'iecst',
  structuredtext: 'iecst',
  'iec-61131-3': 'iecst',
  st: 'iecst',
  'igcse-0478': 'pseudocode',
  igcse: 'pseudocode',
}
export const languageName = (name: string) => {
  const lower = name.toLowerCase()
  return Object.hasOwn(aliases, lower) ? aliases[lower] : lower
}
export const validLanguage = (lang: string) => /^(?:[a-z0-9_+#.-]{0,50}|text\/javascript)$/i.test(lang)
const editorIds: Record<string, string> = {
  mssql: 'MS SQL',
  mariadb: 'MariaDB SQL',
  tiki: 'Tiki wiki',
  react: 'jsx',
  'vue-template': 'vue',
  'vue.js': 'vue',
  'web-idl': 'Web IDL',
  aspnet: 'html',
  vbnet: 'VB.NET',
  svelte: 'html',
}
export function syntaxFor(id: string) {
  id = id.toLowerCase().trim().split(/\s+/)[0]
  if (languageName(id) === 'iecst') return null
  const lookup = (k: string) =>
    LanguageDescription.matchLanguageName(languages, Object.hasOwn(editorIds, k) ? editorIds[k] : k, false)
  return lookup(id) ?? lookup(languageName(id))
}
export function codeParser(info: string) {
  const id = info.trim().toLowerCase().split(/\s+/)[0]
  return syntaxFor(id) ?? streamLanguage(languageName(id))
}
export function isHighlighted(lang: string) {
  const id = languageName(lang)
  return !!id && (!!highlighter.getLanguage(id) || hasFallback(id))
}
export const languageChoices = Array.from(
  new Set([
    'javascript',
    'python',
    'typescript',
    'rust',
    'java',
    'cpp',
    'c',
    'csharp',
    'json',
    'html',
    'css',
    'sql',
    'go',
    'bash',
    'powershell',
    'shell',
    'markdown',
    'yaml',
    'toml',
    'xml',
    'mermaid',
    'flow',
    'sequence',
    'math',
    'plaintext',
    'abap',
    'apl',
    'aspnet',
    'cobol',
    'cypher',
    'ejs',
    'oz',
    'plsql',
    'pug',
    'rest',
    'smarty',
    'solidity',
    'squirrel',
    'turtle',
    'uri',
    'velocity',
    'web-idl',
    'v',
    'peg.js',
    'mssql',
    'mariadb',
    'hive',
    'tiki',
    'gas',
    'modelica',
    'cql',
    'iecst',
    ...highlighter.listLanguages(),
    ...Object.keys(aliases),
    ...languages.flatMap((l) => l.alias),
  ]),
).filter((v) => v && validLanguage(v))

export function highlightCode(text: string, lang: string) {
  const language = languageName(lang)
  if (!language || text.length > 200_000 || !validLanguage(lang)) return null
  try {
    if (!highlighter.getLanguage(language)) return fallback(text, language)
    return highlighter.highlight(text, { language, ignoreIllegals: true }).value
  } catch {
    return null
  }
}

// Close and reopen spans across hard line breaks for multi-line strings and comments.
// Only process escaped highlighter output, never insert unescaped source in HTML.
export function numberedCode(markup: string) {
  const stack: string[] = []
  return markup
    .replace(/\n$/, '')
    .split('\n')
    .map((line, i) => {
      const prefix = stack.join('')
      for (const tag of line.matchAll(/<span\b[^>]*>|<\/span>/g)) {
        if (tag[0].startsWith('</')) stack.pop()
        else stack.push(tag[0])
      }
      return (
        '<span class="ink-code-row" data-n="' +
        (i + 1) +
        '">' +
        prefix +
        line +
        '</span>'.repeat(stack.length + 1)
      )
    })
    .join('\n')
}
