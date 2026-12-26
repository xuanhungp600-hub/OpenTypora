import { invoke, isTauri } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'

export const desktop = isTauri()
export const extensions = [
  'md',
  'markdown',
  'txt',
  'mdown',
  'mdx',
  'mkd',
  'mkdn',
  'mdtxt',
  'mtext',
  'qmd',
  'rmd',
  'mdwn',
]
export interface Disk {
  path: string
  text: string
  stamp: string
  eol: string
  bom: boolean
  encoding: string
}
export interface Entry {
  name: string
  path: string
  dir: boolean
  changed: number
  created: number
  bytes: number
}
export interface Hit {
  path: string
  line: number
  excerpt: string
  start: number
  end: number
}
export const readImage = (src: string, path: string | null) => invoke<string>('read_image', { src, path })
export const readDoc = (path: string) => invoke<Disk>('read_doc', { path })
export const listDir = (path: string, all = false, hidden = false) =>
  invoke<Entry[]>('list_dir', { path, all, hidden })
export const listDocuments = (path: string, all = false, hidden = false, exclude = '', order = 'name') =>
  invoke<string[]>('list_documents', { path, all, hidden, exclude, order })
export const findAll = (
  path: string,
  query: string,
  caseSensitive: boolean,
  regexp = false,
  wholeWord = false,
  hidden = false,
  exclude = '',
  markdownOnly = false,
) =>
  invoke<Hit[]>('search_folder', {
    path,
    query,
    caseSensitive,
    regexp,
    wholeWord,
    hidden,
    exclude,
    markdownOnly,
  })
export const filename = (p: string) => p.split(/[\\/]/).pop() || p
export const folder = (p: string) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1)
export const saveAs = (name: string, defaultPath: string, extensions: string[]) =>
  save({ title: name, defaultPath, filters: [{ name, extensions }] })
export const pick = async (name: string, extensions: string[]) =>
  open({ title: name, filters: [{ name, extensions }] })
export function to64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(s)
}
export function nativeOnly() {
  if (!desktop) throw Error('请在 InkFold 桌面应用中使用文件功能')
}
export { invoke, open }
