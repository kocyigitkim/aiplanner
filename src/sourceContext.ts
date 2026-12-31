import { readFileSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { localFile, projectRoot } from './memoryGit'
import { expectedFiles } from './memoryImpact'
import { Store, Item, key } from './store'

// Locate candidate lines for named JS and TS functions. Do not infer dynamic targets.
function indexSource(text: string) {
  const source = text.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
    (s) => s.replace(/[^\n]/g, ' '),
  )
  const declarations = new Map<string, number[]>()
  for (const m of source.matchAll(/\bfunction\s+([\w$]+)\s*\(/g)) {
    const positions = declarations.get(m[1]) ?? []
    positions.push(m.index)
    declarations.set(m[1], positions)
  }
  return function lookup(name: string, limit = 16) {
    if (!/^[a-zA-Z_$][\w$]*$/.test(name)) throw Error('Enter one function name.')
    const positions = declarations.get(name)
    const missing = { incomplete: true, reason: 'Check the source file.' }
    if (positions?.length !== 1) return missing
    const start = positions[0]
    // Parameter patterns and default expressions can contain braces and calls.
    let cursor = source.indexOf('(', start) + 1
    let nesting = 1
    while (nesting && cursor < source.length) {
      const char = source[cursor++]
      if (char === '(') nesting++
      if (char === ')') nesting--
    }
    if (nesting) return missing
    const body = /^\s*(?::[\w$.<>[\]| &\t\r\n]+)?\{/.exec(source.slice(cursor))
    if (!body) return missing
    const open = cursor + body[0].length - 1
    let depth = 1,
      end = open + 1
    for (; depth && end < source.length; end++) {
      if (source[end] === '{') depth++
      else if (source[end] === '}') depth--
    }
    if (depth) return missing
    const line = (i: number) => source.slice(0, i).split('\n').length
    const calls = new Map<string, number>()
    for (const m of source.slice(open + 1, end).matchAll(/(?<![.\w$])([a-zA-Z_$][\w$]*)\s*\(/g)) {
      const found = declarations.get(m[1])
      if (
        found?.length === 1 &&
        found[0] !== start &&
        !/function\s+$/.test(m.input.slice(Math.max(0, m.index - 32), m.index))
      )
        calls.set(m[1], found[0])
      if (calls.size > limit) break
    }
    return {
      line: line(start),
      end: line(end - 1),
      incomplete: calls.size > limit,
      calls: Array.from(calls)
        .slice(0, limit)
        .map(([name, i]) => ({ name, line: line(i) })),
    }
  }
}

export function locate(text: string, name: string, limit = 16) {
  return indexSource(text)(name, limit)
}

// Retain coverage only. Never cache file text across requests.
const coverage = new WeakMap<Store, Map<string, { revision: string; names: Set<string> }>>()

export function sourceContext(
  s: Store,
  item: Item,
  path: string,
  name: string,
  saved?: string,
  limit = 2048,
) {
  const symbols = [...new Set(name.split(',').map((value) => value.trim()))]
  if (symbols.length > 8 || symbols.some((value) => !/^[a-zA-Z_$][\w$]*$/.test(value)))
    throw Error('Supply one to eight function names.')
  const root = projectRoot(s, item.project)
  if (!expectedFiles(item.description).includes(path) || !/[.][cm]?[jt]sx?$/i.test(path))
    throw Error('Select an expected source file.')
  const file = localFile(root, path),
    stat = lstatSync(file)
  if (resolve(root, path) !== file || stat.nlink !== 1 || stat.size > 256000)
    throw Error('Check the source file or its size.')
  const text = readFileSync(file, 'utf8')
  const batch = name.includes(',')
  const revision = key('utf8-1', item.project, item.id, path, text, limit)
  const digest = key(revision, batch, symbols)
  if (saved === digest) return { digest, unchanged: true }
  const cache = coverage.get(s) ?? new Map<string, { revision: string; names: Set<string> }>()
  const previous = saved && cache.get(saved)
  if (
    previous &&
    previous.revision === revision &&
    symbols.every((symbol) => previous.names.has(symbol))
  )
    return { digest: saved, unchanged: true }
  const lookup = indexSource(text)
  const lines = text.split('\n')
  let remaining = limit
  function excerpt(symbol: string) {
    const index = lookup(symbol)
    if (!('line' in index)) return index
    const section = lines.slice(index.line - 1, index.end).join('\n')
    const bytes = Buffer.from(section)
    let size = Math.min(bytes.length, remaining)
    while (size > 0 && size < bytes.length && (bytes[size] & 0xc0) === 0x80) size--
    const snippet = bytes.toString('utf8', 0, size)
    remaining -= size
    return { ...index, text: snippet, truncated: snippet.length < section.length }
  }
  if (!batch) return { digest, ...excerpt(symbols[0]) }
  const functions = symbols.map((symbol) => ({ symbol, ...excerpt(symbol) }))
  const names = new Set(
    functions.flatMap((fn) => ('text' in fn && !fn.truncated && !fn.incomplete ? [fn.symbol] : [])),
  )
  if (names.size === symbols.length) {
    cache.set(digest, { revision, names })
    if (cache.size > 64) cache.delete(cache.keys().next().value!)
    coverage.set(s, cache)
  }
  // Give requested functions priority over adjacent patch anchors.
  const starts = new Set(functions.flatMap((fn) => ('line' in fn ? [fn.line] : [])))
  const anchors = []
  for (const fn of functions) {
    if (!('end' in fn) || fn.truncated) continue
    const next = fn.end + (lines[fn.end] === '' ? 1 : 0)
    const header = lines[next]
    if (!header || Buffer.byteLength(header) > Math.min(remaining, 120) || starts.has(next + 1))
      continue
    if (!/^\s*(?:export )?(?:async )?function [\w$]+\([\w$, ]*\)\s*\{\s*$/.test(header)) continue
    anchors.push({ line: next + 1, text: header })
    remaining -= Buffer.byteLength(header)
    starts.add(next + 1)
  }
  return { digest, functions, ...(anchors.length ? { anchors } : {}) }
}
