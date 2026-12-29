import { taskSnapshot, trace } from './memoryTrace'
import { Item, Store } from './store'
import { MemoryRecord, memoryPath } from './memory'
import { consumers, Graph, links, scan, tracked } from './memoryGraph'
import { projectRoot, snapshot, Snapshot, fingerprint } from './memoryGit'
import { MemoryFiles } from './memoryFiles'
import { current } from './memoryReview'
import { setting, set } from './studio'

export function activeMemory(s: Store, p: string) {
  try {
    return new MemoryFiles(projectRoot(s, p), () => true)
      .list()
      .filter((r) => !['Archived', 'Rejected'].includes(r.state))
      .map((r) => current(s, p, r))
  } catch {
    return [] as MemoryRecord[]
  }
}
export function expectedFiles(description: string) {
  const expected: string[] = []
  for (const line of description.split('\n')) {
    if (!line.startsWith('Expected files · ')) continue
    for (const match of line
      .split(/read-only references:/i)[0]
      .matchAll(/(?:^|[\s`"'(,])((?:[\w.-]+\/)*[\w.-]+\.[a-zA-Z0-9]+)(?=\.?[\s`"'),;:]|\.?$)/g)) {
      try {
        expected.push(memoryPath(match[1]))
      } catch {}
    }
  }
  return expected
}
export function analyze(
  i: Item,
  rows: MemoryRecord[],
  graph: Graph,
  selected: string[] = [],
  rules = '',
) {
  const usable = rows.filter((r) => !['Rejected', 'Archived', 'Outdated'].includes(r.state))
  const text = i.title + ' ' + i.description
  const expected = expectedFiles(i.description)
  const proposed = Array.from(
    new Set([
      ...selected.map(memoryPath),
      ...expected,
      ...Object.keys(graph.imports).filter((p) => {
        const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return new RegExp('(?:^|[^\\w./-])(?:\\./)?' + escaped + '(?=$|[^\\w/-])').test(text)
      }),
    ]),
  )
  const observed = Array.from(new Set(links(usable, undefined, i.id).map((f) => f.path)))
  const paths = [...new Set([...proposed, ...observed])]
  const routes = consumers(graph, paths)
  const related = usable
    .filter((r) => r.files.some((f) => routes.has(f.path)))
    .sort(
      (a, b) =>
        Number(b.files.some((f) => paths.includes(f.path))) -
          Number(a.files.some((f) => paths.includes(f.path))) || a.id.localeCompare(b.id),
    )
  const tests = related.flatMap((r) =>
    r.evidence
      .filter((e) => /^(Passed|Failed) · /.test(e))
      .map((e) => ({ check: e, source: r.id })),
  )
  const factors: string[] = []
  if (!paths.length) factors.push('Unknown change scope')
  if (paths.some((p) => /(^|\/)(auth|security|store|migration|config|package\.json)/i.test(p)))
    factors.push('Protected file')
  if (routes.size > paths.length) factors.push('Other components depend on these files')
  if (tests.some((t) => t.check.startsWith('Failed'))) factors.push('A related test failed')
  if (!tests.length) factors.push('No test evidence')
  if (
    !Object.keys(graph.imports).length ||
    [...routes.keys()].some((p) => !Object.hasOwn(graph.imports, p) || graph.unresolved[p]?.length)
  )
    factors.push('Incomplete dependency data')
  const risk =
    factors.includes('Protected file') ||
    factors.includes('A related test failed') ||
    factors.length >= 3
      ? 'High'
      : factors.length
        ? 'Medium'
        : 'Low'
  return {
    proposed,
    observed,
    chains: [...routes.values()],
    tasks: [
      ...new Set(related.filter((r) => r.task !== i.project && r.task !== i.id).map((r) => r.task)),
    ],
    tests,
    rules,
    risk,
    factors,
  }
}
export function impact(
  s: Store,
  i: Item,
  selected: string[] = [],
  rows = activeMemory(s, i.project),
) {
  const root = projectRoot(s, i.project)
  let graph: Graph = { imports: {}, unresolved: {} }
  try {
    graph = scan(root, tracked(root))
  } catch {}
  const result = analyze(
    i,
    rows,
    graph,
    selected,
    setting(s, i.project, 'designRules') || 'Strict. Keep the current design.',
  )
  return { ...result, ...trace(s, i, rows) }
}
export type Forecast = {
  base?: Snapshot
  local?: [string, string][]
  paths: string[]
  risk: string
}
export function forecast(s: Store, i: Item, run: string) {
  if (!s.all("SELECT 1 FROM sqlite_master WHERE name='pm_memory_pending'").length) return
  try {
    set(s, i.id, 'context:' + run, JSON.stringify(taskSnapshot(s, i, activeMemory(s, i.project))))
    const root = setting(s, i.id, 'path') || projectRoot(s, i.project)
    const base = snapshot(root)
    const report = impact(s, i)
    set(
      s,
      i.id,
      'forecast:' + run,
      JSON.stringify({
        base,
        local: base
          ? undefined
          : report.proposed.slice(0, 100).map((path) => [path, fingerprint(root, path)]),
        paths: report.chains.map((c) => c.at(-1)),
        risk: report.risk,
        factors: report.factors,
        tests: report.tests.slice(0, 5),
      }),
    )
  } catch {
    set(s, i.id, 'forecast:' + run, JSON.stringify({ paths: [], risk: 'Unknown' }))
  }
}
export function unexpected(forecast: Forecast, paths: string[]) {
  return [...new Set(paths.filter((p) => !forecast.paths.includes(p)))].sort()
}
