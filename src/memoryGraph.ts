import { readFileSync, statSync } from 'node:fs'
import { posix } from 'node:path'
import { MemoryRecord, memoryPath } from './memory'
import { localFile, gitText } from './memoryGit'
export function links(rows: MemoryRecord[], path?: string, task?: string) {
  return rows.flatMap((r) =>
    !task || r.task === task
      ? r.files
          .filter((f) => !path || f.path === path)
          .map((f) => ({ ...f, task: r.task, run: r.run, source: r.id }))
      : [],
  )
}
export type Graph = { imports: Record<string, string[]>; unresolved: Record<string, string[]> }
export function scan(root: string, paths: string[], cancel = () => false): Graph {
  const imports: Graph['imports'] = Object.create(null),
    unresolved: Graph['imports'] = Object.create(null)
  const eligible = new Set(
    paths.filter(
      (p) =>
        /\.(?:[cm]?[jt]sx?|html?|css)$/i.test(p) &&
        !/(^|\/)(node_modules|dist|out|build|coverage|vendor|\.git|\.aiplanner)\/|\.min\./.test(p),
    ),
  )
  for (const p of eligible) {
    if (cancel()) throw Error('Scan canceled.')
    try {
      const file = localFile(root, p)
      if (statSync(file).size > 1000000) continue
      const code = readFileSync(file, 'utf8')
      imports[p] = []
      unresolved[p] = []
      const references = new Set<string>()
      if (/\.html?$/i.test(p)) {
        const html = code.replace(/<!--[\s\S]*?-->/g, '')
        for (const tag of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
          const attr =
            tag[1].toLowerCase() === 'script'
              ? /\ssrc\s*=\s*["']([^"']+)["']/i
              : /\shref\s*=\s*["']([^"']+)["']/i
          const path = attr.exec(tag[0])?.[1]
          if (path) references.add(path)
        }
      } else if (/\.css$/i.test(p)) {
        for (const m of code.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/gi))
          references.add(m[1])
      } else {
        for (const m of code.matchAll(
          /\b(?:from\s*|import\s*\(?\s*|require\s*\(\s*)['"](\.[^'"]+)['"]/g,
        ))
          references.add(m[1])
      }
      for (const ref of references) {
        const fileRef = ref.split(/[?#]/)[0]
        if (!fileRef || /^(?:[a-z]+:|\/\/)/i.test(fileRef)) continue
        const name = posix.normalize(
          fileRef.startsWith('/') ? fileRef.slice(1) : posix.join(posix.dirname(p), fileRef),
        )
        try {
          memoryPath(name)
        } catch {
          continue
        }
        const match = [
          name,
          ...['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cjs', '.cts'].flatMap((ext) => [
            name + ext,
            name + '/index' + ext,
            name.replace(/\.js$/, ext),
          ]),
        ].find((x) => eligible.has(x))
        if (match) imports[p].push(match)
        else unresolved[p].push(fileRef)
      }
    } catch {
      continue
    }
  }
  return { imports, unresolved }
}
export function tracked(root: string) {
  return gitText(root, 'ls-files', '-z', '--', '.')
    .split('\0')
    .filter((x) => {
      try {
        return !!memoryPath(x)
      } catch {
        return false
      }
    })
}
export function consumers(graph: Graph, paths: string[], limit = 6) {
  const reverse = new Map<string, string[]>()
  for (const [caller, deps] of Object.entries(graph.imports))
    for (const d of deps) reverse.set(d, [...(reverse.get(d) ?? []), caller])
  const routes = new Map(paths.map((p) => [p, [p]]))
  for (const [p, chain] of routes) {
    if (chain.length > limit) continue
    for (const caller of reverse.get(p) ?? [])
      if (!routes.has(caller)) routes.set(caller, [...chain, caller])
  }
  return routes
}
export function distinct(rows: MemoryRecord[]) {
  const byId = new Map<string, MemoryRecord>()
  for (const r of rows) {
    const id = JSON.stringify([r.task, r.run, r.id])
    if ((byId.get(id)?.revision ?? 0) < r.revision) byId.set(id, r)
  }
  return [...byId.values()]
}

// Keep inferred relationships separate from the recorded impact paths.
export function architecture(graph: Graph, rows: MemoryRecord[], paths: string[]) {
  const edges = new Map<string, Map<string, string>>()
  function connect(a: string, b: string, label: string) {
    if (a === b || !Object.hasOwn(graph.imports, a) || !Object.hasOwn(graph.imports, b)) return
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const links = edges.get(from) ?? new Map<string, string>()
      if (!links.has(to)) links.set(to, label)
      edges.set(from, links)
    }
  }
  for (const [file, deps] of Object.entries(graph.imports))
    for (const dep of deps) connect(file, dep, 'Import')
  for (const row of rows.filter((r) => r.state === 'Verified')) {
    const refs = row.symbols ?? []
    for (const ref of refs.slice(1)) connect(refs[0].path, ref.path, 'Verified reference')
  }
  const anchors = new Map<string, string>()
  for (const row of rows)
    for (const f of row.files) {
      if (!Object.hasOwn(graph.imports, f.path)) continue
      const anchor = anchors.get(row.task) ?? f.path
      anchors.set(row.task, anchor)
      connect(anchor, f.path, 'Inferred from task')
    }
  const nodes = new Map<string, { path: string; depth: number; via: string; link: string }>()
  let truncated = false
  function visit(path: string, depth: number, via: string, link: string) {
    if (nodes.has(path)) return
    if (nodes.size >= 100) {
      truncated = true
      return
    }
    nodes.set(path, { path, depth, via, link })
  }
  for (const p of paths) if (Object.hasOwn(graph.imports, p)) visit(p, 0, '', 'Source')
  outer: for (const { path, depth } of nodes.values())
    for (const [target, label] of edges.get(path) ?? []) {
      visit(target, depth + 1, path, label)
      if (truncated) break outer
    }
  const checks = rows
    .filter((r) => r.files.some((f) => nodes.has(f.path)))
    .flatMap((r) => r.evidence.filter((e) => /^(Passed|Failed) · /.test(e)))
  return { nodes: [...nodes.values()], truncated, checks: [...new Set(checks)].slice(0, 20) }
}

export function rankPaths(
  view: ReturnType<typeof architecture>,
  expected: string[],
  rows: MemoryRecord[],
  text: string,
) {
  const ranked = new Map<string, { path: string; reason: string; symbol?: string }>()
  const add = (path: string, reason: string, symbol?: string) => {
    if (ranked.size < 10 && !ranked.has(path)) ranked.set(path, { path, reason, symbol })
  }
  for (const path of expected) add(memoryPath(path), 'Expected file')
  const indexed = new Set(view.nodes.map((n) => n.path))
  for (const row of rows)
    if (row.state === 'Verified')
      for (const ref of row.symbols ?? []) {
        if (indexed.has(ref.path) && text.includes(ref.name))
          add(ref.path, 'Verified symbol', ref.name)
      }
  for (const n of view.nodes) if (n.depth === 0) add(n.path, 'Task path')
  for (const n of view.nodes) if (n.depth === 1 && n.link === 'Import') add(n.path, 'Direct import')
  for (const n of view.nodes) add(n.path, n.link)
  return [...ranked.values()]
}
