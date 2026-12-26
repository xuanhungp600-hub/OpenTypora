// Run from any directory with "node tools/notices.mjs" after installing dependencies.
// No subprocesses, cache updates, or network requests. Only the notice file is written.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cargoHome = process.env.CARGO_HOME || join(homedir(), '.cargo')
const registry = resolve(cargoHome, 'registry', 'src')
const crates = readdirSync(registry).filter(n => n.startsWith('index.crates.io-')).sort()
const read = p => readFileSync(p, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const json = p => JSON.parse(read(p))
const lock = json(join(root, 'package-lock.json'))
const cargo = ['Cargo.lock', 'installer/Cargo.lock']
  .map(p => read(join(root, 'src-tauri', p))).join('\n')
const cargoVersions = new Set()
const packages = []
const missing = []
const notices = new Map()
const exceptions = []
const licenses = /^(?:licen[cs]e|unlicense|copyright|copying|notice|patents|third[-_ ]party[-_ ]notices?|ofl)(?:$|[-_. ])/i

function notice(body) {
  body = body.trim()
  if (!body || body.includes('\uFFFD') || body.includes('\x00')) {
    throw Error('Empty or non-UTF-8 license text. Inspect the dependency before distribution.')
  }
  if (!notices.has(body)) notices.set(body, '[T' + String(notices.size + 1).padStart(3, '0') + ']')
  return notices.get(body)
}

function record(pkg, dir) {
  if (!dir || !existsSync(dir)) {
    missing.push(pkg)
    return
  }
  pkg.refs = []
  packages.push(pkg)
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && licenses.test(e.name)).map(e => e.name).sort()
  for (const file of files) {
    const body = read(join(dir, file))
    pkg.refs.push(file + ' ' + notice(body))
  }
  if (!files.some(name => !name.endsWith('.spdx'))) {
    exceptions.push(pkg)
  }
}

// package-lock v3 marks dev-only entries explicitly. Look up each exact physical
// location rather than assuming the dependency tree was hoisted to one version.
for (const [relative, item] of Object.entries(lock.packages)) {
  if (!relative || item.dev) continue
  if (!relative.startsWith('node_modules/') || relative.includes('..')) throw Error(relative)
  const dir = join(root, relative)
  const name = item.name || relative.split('node_modules/').at(-1)
  const manifest = existsSync(dir) ? json(join(dir, 'package.json')) : null
  if (manifest && manifest.version !== item.version) throw Error('npm version mismatch for ' + name)
  record({
    type: 'npm', name, version: item.version,
    license: item.license || manifest?.license,
    source: 'https://www.npmjs.com/package/' + name + '/v/' + item.version,
  }, dir)
}

// The normalized registry manifests and lockfile use quoted top-level strings.
function field(text, key) {
  const match = text.match(new RegExp('^' + key + ' = "([^"]+)"$', 'm'))
  return match?.[1]
}

for (const entry of cargo.split('[[package]]').slice(1)) {
  const name = field(entry, 'name')
  const version = field(entry, 'version')
  const source = field(entry, 'source')
  if (!source && (name === lock.name || name === 'inkfold-maintenance')) continue
  if (!name || !version || !source?.endsWith('/rust-lang/crates.io-index')) {
    throw Error('Review non-registry dependency ' + name)
  }
  const id = name + '@' + version
  if (cargoVersions.has(id)) continue
  cargoVersions.add(id)
  const dir = crates.map(c => join(registry, c, name + '-' + version)).find(p => existsSync(p))
  const manifest = dir ? read(join(dir, 'Cargo.toml')) : ''
  record({
    type: 'cargo', name, version, license: field(manifest, 'license'),
    source: 'https://crates.io/api/v1/crates/' + name + '/' + version + '/download',
    repository: field(manifest, 'repository'),
  }, dir)
}

const label = p => p.type + ' / ' + p.name + ' ' + p.version
const byName = name => packages.find(p => p.name === name)
// Some published Cargo packages omit their repository's root license. Keep
// fallback references explicitly separate from files found in their archives.
for (const pkg of exceptions) {
  const sibling = pkg.name === 'alloc-stdlib' ? byName('alloc-no-stdlib')
    : pkg.name === '@tauri-apps/plugin-dialog' ? byName('tauri-plugin-dialog')
    : ['@mathjax/mathjax-newcm-font','@mathjax/mathjax-mhchem-font-extension','@mathjax/mathjax-bboldx-font-extension'].includes(pkg.name) ? byName('@mathjax/src')
    : pkg.name === 'tauri-plugin' ? byName('tauri')
    : pkg.name === 'selectors' ? byName('cssparser')
    : null
  if (sibling) {
    pkg.fallback = 'Reference from ' + label(sibling) + ' / ' + sibling.refs.join(', ')
  } else if (pkg.name.startsWith('webview2-com')) {
    const mit = [...notices.keys()].find(s => s.includes('Permission is hereby granted, free of charge,') &&
      s.includes('Tauri Apps Contributors') && s.length < 1400)
    if (mit) {
      pkg.fallback = 'Generic MIT terms ' + notice(mit.slice(mit.indexOf('Permission is hereby granted'))) +
        '. Check the upstream repository for its copyright notice and the separate terms of the Microsoft WebView2 loader.'
    }
  }
}

// KaTeX's package license covers code. Extract the fonts' own copyright and
// license records (OpenType "name" IDs 0, 13, 14) from the matching TTF faces.
function fontNames(path) {
  const bytes = readFileSync(path)
  const u16 = i => bytes.readUInt16BE(i)
  const values = new Set()
  for (let i = 12; i < 12 + 16 * u16(4); i += 16) {
    if (bytes.toString('ascii', i, i + 4) !== 'name') continue
    const table = bytes.readUInt32BE(i + 8)
    const strings = table + u16(table + 4)
    for (let pos = table + 6; pos < table + 6 + 12 * u16(table + 2); pos += 12) {
      if (![0, 3].includes(u16(pos)) || ![0, 13, 14].includes(u16(pos + 6))) continue
      const start = strings + u16(pos + 10)
      const value = Buffer.from(bytes.subarray(start, start + u16(pos + 8))).swap16().toString('utf16le')
      values.add(value.trim())
    }
  }
  const text = [...values].join('\n\n')
  if (!text.includes('SIL Open Font License, Version 1.1')) throw Error('Review font terms ' + path)
  return text
}

const fonts = join(root, 'node_modules/katex/dist/fonts')
const faces = readdirSync(fonts).filter(name => name.endsWith('.ttf')).sort()
if (!faces.length) throw Error('Missing KaTeX font source files')
const fontNotices = faces.map(f => f + ' ' + notice(fontNames(join(fonts, f))))

// Preserve the standard OFL text offline even on machines without rust-docs.
const ofl = notice(`SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.`)

const npmCount = packages.filter(p => p.type === 'npm').length
const cargoCount = packages.length - npmCount
const output = [
  'InkFold ' + lock.version + ' / Third-party notices',
  '==========================================================',
  '',
  'InkFold project code is distributed under the MIT license in LICENSE.',
  'Third-party packages and assets retain their own terms. License expressions',
  'below are recorded as declared by the packages. This inventory includes',
  'installed production npm entries and locally unpacked crates in both app and installer Cargo.lock files,',
  'including build tools and possible target-specific dependencies. Inclusion',
  'does not establish that a package is linked into the Windows executable.',
  '',
  'Source archives for Rust packages, including MPL-2.0 components, are linked',
  'in the package index. For npm packages see the corresponding version pages.',
  'Matching license and notice texts are printed once and indexed by [Tnnn].',
  'Generated offline with node tools/notices.mjs after dependency installation.',
  '',
  'Installed npm entries: ' + npmCount,
  'Locally unpacked Cargo entries: ' + cargoCount,
  'Unavailable locked entries: ' + missing.length,
  'Packages missing a root-level text: ' + exceptions.length,
  '',
  'Scope and exceptions',
  '--------------------',
  'The collector reads top-level license, copying, copyright, patent and notice',
  'files. It does not audit source headers, nested assets or platform runtimes.',
  'Microsoft WebView2 is a system prerequisite and is separately licensed.',
  'The following archives lack a full root-level license. Any supplemental',
  'references given in the index are identified separately.',
  ...exceptions.map(p => '  ' + label(p)),
  '',
  'KaTeX font notices (OFL-1.1) ' + ofl,
  '---------------------------',
  ...fontNotices.map(s => '  ' + s),
  '',
  'Package index',
  '-------------',
  ...packages.flatMap(p => [
    label(p) + ' / ' + (p.license || 'See source'),
    '  ' + p.source,
    ...(p.repository && exceptions.includes(p) ? ['  ' + p.repository] : []),
    ...p.refs.map(ref => '  ' + ref),
    ...(p.fallback ? ['  ' + p.fallback] : []),
    '',
  ]),
  'Locked entries unavailable in local package directories',
  '-------------------------------------------------------',
  'License files could not be extracted from these entries. Regenerate on',
  'each distribution platform after installing its locked dependencies.',
  ...missing.map(p => label(p) + '  ' + p.source),
  '',
  'License and notice texts',
  '------------------------',
  ...[...notices.entries()].flatMap(([body, ref]) => ['', ref, body]),
  '',
].join('\n')
writeFileSync(join(root, 'THIRD-PARTY-NOTICES.txt'), output, 'utf8')
console.log({ npmCount, cargoCount, skipped: missing.length, exceptions: exceptions.map(label),
  fonts: faces.length, texts: notices.size })
