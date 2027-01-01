import { hasAccessTerm } from './securityReview'
import { evidenceLinks } from './review'
import { criteria } from './tasks'
import { key } from './store'
import { observedFiles } from './memoryEvidence'
import { RevisionIndex } from './memoryIndex'
import { taskSnapshot, trace } from './memoryTrace'
import { Item, Store } from './store'
import { MemoryRecord, memoryPath } from './memory'
import { rankPaths, architecture, consumers, Graph, links, scan, tracked } from './memoryGraph'
import { projectRoot, snapshot, Snapshot, fingerprint, gitChanges } from './memoryGit'
import { MemoryFiles } from './memoryFiles'
import { current } from './memoryReview'
import { setting, set } from './studio'

export function activeMemory(s: Store, p: string) {
  try {
    const index = new RevisionIndex(projectRoot(s, p))
    return new MemoryFiles(index.root, () => true)
      .list()
      .filter((r) => !['Archived', 'Rejected'].includes(r.state))
      .map((r) => current(s, p, r, index))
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
  if (
    paths.some(
      (p) => hasAccessTerm(p) || /(^|\/)(security|store|migration|config|package\.json)/i.test(p),
    )
  )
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
  const view = architecture(graph, usable, selected.length ? selected : paths)
  return {
    architecture: view,
    rankedFiles: rankPaths(view, expected, usable, text),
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
  const latest = s.all<{ id: string }>(
    'SELECT id FROM runs WHERE task=? AND ended IS NOT NULL ORDER BY started DESC,rowid DESC LIMIT 1',
    i.id,
  )[0]
  const comparison =
    latest && rows.find((r) => r.task === i.id && r.id === 'run-' + latest.id)?.comparison
  const links = evidenceLinks(s, i)
  const outdated = criteria(i).flatMap((c) => {
    const last = links.find((row) => row.criterion === key(i.id, c) && row.origin !== 'Approval')
    return last?.outdated
      ? [
          {
            criterion: c,
            run: last.run,
            paths: last.inputs.filter((x) => x.outdated).map((x) => x.currentPath ?? x.path),
          },
        ]
      : []
  })
  return { ...result, ...trace(s, i, rows), comparison, outdated }
}
export type Forecast = {
  base?: Snapshot
  root?: string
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
        root,
        local: base
          ? undefined
          : report.proposed.slice(0, 100).map((path) => [path, fingerprint(root, path)]),
        paths: [...new Set(report.chains.map((c) => c[c.length - 1]))].sort(),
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

type Diff = ReturnType<typeof gitChanges>
export type FinalImpact = {
  files: MemoryRecord['files']
  evidence: string[]
  revisions: [string, string][]
  comparison: string[]
}

// Capture the first terminal result. A later review must not read a newer diff.
export function finishImpact(s: Store, i: Item, run: string) {
  const saved = setting(s, i.id, 'forecast:' + run)
  if (!saved || setting(s, i.id, 'final:' + run)) return
  const unavailable: FinalImpact = {
    files: [],
    revisions: [],
    evidence: ['Git evidence unavailable'],
    comparison: ['Comparison unavailable. Check the Git base and the task files.'],
  }
  try {
    const forecast: Forecast = JSON.parse(saved)
    const root = setting(s, i.id, 'path') || projectRoot(s, i.project)
    if (root !== forecast.root) throw Error('The task folder changed.')
    const observed = observedFiles(s, i.project, run)
    const files: MemoryRecord['files'] = []
    let result = unavailable
    if (forecast.base) {
      const overlap = s.all<{ task: string }>(
        `SELECT r.task FROM runs r JOIN items i ON i.id=r.task
        WHERE i.project=? AND r.id!=? AND (r.ended IS NULL OR r.ended>(SELECT started FROM runs WHERE id=?))`,
        i.project,
        run,
        run,
      )
      if (
        overlap.some(
          (other) => (setting(s, other.task, 'path') || projectRoot(s, i.project)) === root,
        )
      )
        throw Error('Two runs used the same folder.')
      const diff = gitChanges(root, forecast.base)
      if (diff.available)
        result = compareImpact(forecast, diff, observed, root !== projectRoot(s, i.project))
    } else {
      for (const [path, before] of forecast.local ?? []) {
        const after = fingerprint(root, path)
        if (before !== after)
          files.push({
            path,
            operation:
              before === 'missing' ? 'created' : after === 'missing' ? 'deleted' : 'changed',
          })
      }
      result = { ...unavailable, files }
    }
    const revisions = new RevisionIndex(root).capture(
      [...observed, ...result.files].map((f) => f.path),
    )
    set(s, i.id, 'final:' + run, JSON.stringify({ ...result, revisions }))
  } catch {
    set(s, i.id, 'final:' + run, JSON.stringify(unavailable))
  }
}

function compareImpact(
  forecast: Forecast,
  diff: Diff,
  observed: MemoryRecord['files'],
  isolated: boolean,
): FinalImpact {
  const owned = new Set(observed.filter((f) => f.operation === 'changed').map((f) => f.path))
  const predicted = new Set(forecast.paths)
  const dirty = new Set(forecast.base!.dirty)
  const excluded = [...predicted].filter((path) => dirty.has(path))
  for (const path of excluded) predicted.delete(path)
  const matched: string[] = [],
    missed: string[] = []
  const files: MemoryRecord['files'] = []
  const paired = new Set(diff.renames.flat())
  const changes = [
    ...diff.renames,
    ...diff.files.filter((f) => !paired.has(f.path)).map((f) => [f.path]),
  ]
  const included = new Set<string>()
  const unknown: string[] = []
  for (const paths of changes) {
    if (!isolated && !paths.some((path) => owned.has(path))) {
      for (const path of paths) predicted.delete(path)
      unknown.push(paths.join(' → '))
      continue
    }
    for (const path of paths) included.add(path)
    const group = paths.some((path) => predicted.has(path)) ? matched : missed
    group.push(paths.join(' → '))
    for (const path of paths) predicted.delete(path)
  }
  files.push(...diff.files.filter((f) => included.has(f.path)))
  const evidence = [...diff.evidence]
  const comparison = ['Base · ' + forecast.base!.head]
  if (unknown.length && !owned.size && !isolated) {
    comparison.push('Comparison unavailable. No task event identifies the changed files.')
    // Keep the scope warning separate from the attributed file list.
    for (const path of unexpected(forecast, unknown)) evidence.push('Outside scope · ' + path)
  } else {
    const extra = [...predicted]
    comparison.push(
      'Matches · ' +
        matched.length +
        ' · Missed files · ' +
        missed.length +
        ' · Extra predictions · ' +
        extra.length,
      ...matched.sort().map((p) => 'Match · ' + p),
      ...missed.sort().map((p) => 'Missed · ' + p),
      ...extra.sort().map((p) => 'Extra · ' + p),
    )
  }
  comparison.push(...excluded.map((p) => 'Excluded · File changed before the run · ' + p))
  if (unknown.length) comparison.push('Excluded changes without a task event · ' + unknown.length)
  return { files, evidence, comparison, revisions: [] }
}
