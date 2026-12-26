// Synchronous grammars keep exported HTML and inactive code blocks offline.
// Only text nodes and known token classes are serialized to the document.
import { classHighlighter, highlightTree, tags } from '@lezer/highlight'
import { StreamLanguage, type StreamParser } from '@codemirror/language'
import { asn1 } from '@codemirror/legacy-modes/mode/asn1'
import { asciiArmor } from '@codemirror/legacy-modes/mode/asciiarmor'
import { dtd } from '@codemirror/legacy-modes/mode/dtd'
import { dylan } from '@codemirror/legacy-modes/mode/dylan'
import { forth } from '@codemirror/legacy-modes/mode/forth'
import { gas } from '@codemirror/legacy-modes/mode/gas'
import { hxml } from '@codemirror/legacy-modes/mode/haxe'
import { idl } from '@codemirror/legacy-modes/mode/idl'
import { mbox } from '@codemirror/legacy-modes/mode/mbox'
import { modelica } from '@codemirror/legacy-modes/mode/modelica'
import { pegjs } from '@codemirror/legacy-modes/mode/pegjs'
import { cython } from '@codemirror/legacy-modes/mode/python'
import { cassandra, hive, msSQL, mySQL, mariaDB } from '@codemirror/legacy-modes/mode/sql'
import { tiddlyWiki } from '@codemirror/legacy-modes/mode/tiddlywiki'
import { tiki } from '@codemirror/legacy-modes/mode/tiki'
import { yacas } from '@codemirror/legacy-modes/mode/yacas'
import { refractor } from 'refractor/core'
import mermaid from 'refractor/mermaid'
import abap from 'refractor/abap'
import apl from 'refractor/apl'
import aspnet from 'refractor/aspnet'
import cobol from 'refractor/cobol'
import cypher from 'refractor/cypher'
import ejs from 'refractor/ejs'
import iecst from 'refractor/iecst'
import oz from 'refractor/oz'
import plsql from 'refractor/plsql'
import pug from 'refractor/pug'
import rest from 'refractor/rest'
import smarty from 'refractor/smarty'
import solidity from 'refractor/solidity'
import squirrel from 'refractor/squirrel'
import turtle from 'refractor/turtle'
import uri from 'refractor/uri'
import velocity from 'refractor/velocity'
import webidl from 'refractor/web-idl'
import v from 'refractor/v'
import { esc } from './ui'

for (const grammar of [
  mermaid,
  abap,
  apl,
  aspnet,
  cobol,
  cypher,
  ejs,
  iecst,
  oz,
  plsql,
  pug,
  rest,
  smarty,
  solidity,
  squirrel,
  turtle,
  uri,
  velocity,
  webidl,
  v,
])
  refractor.register(grammar)
const modes: Record<string, StreamParser<unknown>> = {
  'asn.1': asn1({}),
  pgp: asciiArmor,
  dtd,
  dylan,
  forth,
  gas,
  hxml,
  idl,
  mbox,
  modelica,
  'peg.js': pegjs,
  cython,
  cql: cassandra,
  hive,
  mssql: msSQL,
  mysql: mySQL,
  mariadb: mariaDB,
  tiddlywiki: tiddlyWiki,
  tiki,
  yacas,
}
const streams = new Map<string, StreamLanguage<unknown>>()
export function streamLanguage(id: string) {
  if (!Object.hasOwn(modes, id)) return null
  if (!streams.has(id)) {
    const mode = modes[id]
    // Older modes emit combinations such as "header string". Map legacy
    // names even when they appear as just one part of a compound token.
    streams.set(
      id,
      StreamLanguage.define({
        ...mode,
        tokenTable: { header: tags.heading, property: tags.propertyName, ...mode.tokenTable },
      }),
    )
  }
  return streams.get(id)!
}
const tokenClass = (value: string) => {
  if (/comment|prolog|doctype/.test(value)) return 'comment'
  if (/string|char|regexp|url|escape|symbol|path|attr-value|special/i.test(value)) return 'string'
  if (/keyword|boolean|literal|operator|atom|builtin|control|scheme|protocol/i.test(value)) return 'keyword'
  if (/class|function|type|tag|heading|title|host|domain|property/i.test(value)) return 'title'
  if (/number|constant|variable|attr|param|port|unit/i.test(value)) return 'number'
  if (/punctuation|bracket|brace|paren|separator/i.test(value)) return 'meta'
  return 'name'
}
function span(kind: string, html: string) {
  return '<span class="hljs-' + tokenClass(kind) + '">' + html + '</span>'
}
type SyntaxNode = {
  type: string
  value?: unknown
  properties?: { className?: unknown }
  children?: SyntaxNode[]
}
function markup(node: SyntaxNode): string {
  if (node.type === 'text') return esc(String(node.value || ''))
  const body = (node.children || []).map(markup).join('')
  const classes = node.properties?.className
  return classes ? span(String(classes), body) : body
}
export function hasFallback(id: string) {
  return Object.hasOwn(modes, id) || refractor.registered(id)
}
export function fallback(text: string, id: string) {
  const language = streamLanguage(id)
  if (language) {
    let cursor = 0,
      html = ''
    highlightTree(language.parser.parse(text), classHighlighter, (from, to, kind) => {
      html += esc(text.slice(cursor, from)) + span(kind, esc(text.slice(from, to)))
      cursor = to
    })
    return html + esc(text.slice(cursor))
  }
  if (refractor.registered(id)) return markup(refractor.highlight(text, id) as SyntaxNode)
  return null
}
