import { filename } from './bridge'

// Rank names ahead of path fragments. The tie breaker is the original order
// (open tabs, recent documents, then the on-disk folder index).
function scorePart(value: string, part: string) {
  const at = value.indexOf(part)
  if (at === 0) return value === part ? 0 : 1
  if (at !== -1) return 10 + Math.min(30, at)
  let cursor = 0,
    first = -1,
    gaps = 0
  for (const c of part) {
    const found = value.indexOf(c, cursor)
    if (found < 0) return Infinity
    if (first < 0) first = found
    else gaps += found - cursor
    cursor = found + c.length
  }
  return 50 + Math.min(50, first) + gaps
}
const canonical = (s: string) => s.normalize('NFKC').toLowerCase().replaceAll('\\', '/')
export function rankedPaths<T extends string[]>(items: T[], query: string) {
  if (!query) return items
  const parts = canonical(query).split(/\s+/)
  return items
    .map((item) => {
      const path = canonical(item[1]),
        name = filename(path)
      let weight = 0
      for (const part of parts) {
        let score = scorePart(name, part)
        if (score === Infinity) score = 200 + scorePart(path, part)
        weight += score
        if (!Number.isFinite(weight)) break
      }
      return { item, weight }
    })
    .filter((row) => Number.isFinite(row.weight))
    .sort((a, b) => a.weight - b.weight)
    .map((row) => row.item)
}

export function queryPosition(input: string) {
  const suffix = /[:：]([1-9]\d{0,8})(?:[:：]([1-9]\d{0,8}))?$/.exec(input)
  return {
    query: suffix ? input.slice(0, suffix.index).trim() : input,
    line: suffix ? Number(suffix[1]) : 0,
    column: Number(suffix?.[2] || 1),
  }
}
