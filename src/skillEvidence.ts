import { Store } from './store'
import { setting, set } from './studio'
import { memoryText, MemoryRecord } from './memory'
import { checkEnglish } from './english'
import type { snapshotOf } from './skillSelection'
type Checks = ReturnType<typeof snapshotOf>
export function requiredChecks(s: Store, id: string, run: string) {
  const list: Checks = JSON.parse(setting(s, id, 'guides:' + run) || '[]')
  return list.filter((c) => c.required)
}
export function verifyEvidence(s: Store, id: string, run: string, raw?: string) {
  const checks = requiredChecks(s, id, run)
  if (!checks.length) return []
  const saved = setting(s, id, 'skillResults:' + run)
  const rows = raw
    ? JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')).skills
    : JSON.parse(saved || '[]')
  if (!Array.isArray(rows) || rows.length !== checks.length)
    throw Error('Supply one result per required skill.')
  const results = checks.map((c) => {
    const row = rows.find((r) => r?.id === c.id)
    if (
      !row ||
      row.run !== run ||
      row.hash !== c.hash ||
      row.check !== c.check ||
      row.status !== 'passed'
    )
      throw Error('Check the run and guide for ' + c.id + '.')
    const result = memoryText(row.result, 480).trim()
    checkEnglish(result, 'skill evidence')
    if (
      result.length < 12 ||
      result === c.check ||
      /\b(failed|skipped|not run|not tested)\b/i.test(result)
    )
      throw Error('Give a specific passing result for ' + c.id + '.')
    return { ...c, run, status: 'passed', result }
  })
  if (new Set(results.map((r) => r.result)).size !== checks.length)
    throw Error('Use separate results for the required checks.')
  if (raw) set(s, id, 'skillResults:' + run, JSON.stringify(results))
  return results
}
export function skillRecords(s: Store, task: string, run: string): MemoryRecord[] {
  return verifyEvidence(s, task, run).map((r) => ({
    version: 1,
    id: 'skill-' + run + '-' + r.hash.slice(0, 16),
    task,
    run,
    revision: 1,
    category: 'Test knowledge',
    state: 'Observed',
    files: [],
    summary: r.id + ' · ' + r.result,
    evidence: [run, r.hash, r.check, 'Accepted'],
  }))
}

type Sample = {
  hash: string
  domain: string
  provider: string
  selected: boolean
  expected?: boolean
  firstPass?: boolean
  rework?: boolean
  passed?: boolean
  rejected?: boolean
  tokens?: number
}
export function skillMetrics(samples: Sample[]) {
  const groups = new Map<string, Sample[]>()
  for (const x of samples) {
    const key = JSON.stringify([x.hash, x.domain, x.provider, x.selected])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(x)
  }
  return [...groups.values()].map((group) => {
    const { hash, domain, provider, selected } = group[0]
    function metric(values: (boolean | number | undefined)[], scale = 100) {
      const valid = values.filter((x) => x !== undefined && Number.isFinite(Number(x)))
      return {
        n: valid.length,
        value: valid.length
          ? Math.round((valid.reduce<number>((a, b) => a + Number(b), 0) * scale) / valid.length)
          : undefined,
      }
    }
    return {
      hash,
      domain,
      provider,
      selected,
      n: group.length,
      accuracy: metric(
        group.map((r) => (r.expected === undefined ? undefined : r.expected === r.selected)),
      ),
      firstPass: metric(group.map((r) => r.firstPass)),
      rework: metric(group.map((r) => r.rework)),
      tests: metric(group.map((r) => r.passed)),
      tokens: metric(
        group.map((r) => r.tokens),
        1,
      ),
      rejected: metric(group.map((r) => r.rejected)),
    }
  })
}
import { guideDomain } from './skillSelection'
import type { Run } from './tasks'

export function outcomeReport(s: Store, runs: Run[]) {
  const samples: Sample[] = []
  const history = runs
    .filter((r) => r.ended && ['failed', 'done'].includes(r.result ?? ''))
    .sort((a, b) => a.started - b.started)
  const byTask = new Map<string, typeof history>()
  for (const run of history) {
    if (!byTask.has(run.task)) byTask.set(run.task, [])
    byTask.get(run.task)!.push(run)
  }
  for (const [task, attempts] of byTask) {
    const data = attempts.map((r) => {
      let guides: Checks = []
      try {
        const saved = JSON.parse(setting(s, task, 'guides:' + r.id) || '[]')
        if (Array.isArray(saved))
          guides = saved.filter((g) => typeof g?.hash === 'string' && typeof g.id === 'string')
      } catch {}
      return {
        r,
        guides,
        provider:
          setting(s, task, 'provider:' + r.id) || (r.source === 'App Server' ? 'Codex' : r.source),
      }
    })
    const refs = new Map(data.flatMap((x) => x.guides.map((g) => [g.hash, g] as const)))
    if (!refs.size) continue
    for (const [index, { r, guides, provider }] of data.entries()) {
      const tests = s.all<{ passed: number }>('SELECT passed FROM checks WHERE run=?', r.id)
      const events = s.all<{ tool: string; summary: string }>(
        "SELECT tool,summary FROM activity WHERE run=? AND tool IN ('Tokens','Design rejected','Design accepted')",
        r.id,
      )
      const costs = events
        .filter((e) => e.tool === 'Tokens' && e.summary.trim())
        .map((e) => Number(e.summary))
      const reviews = events.filter((e) => e.tool !== 'Tokens')
      for (const g of refs.values()) {
        const selected = guides.some((x) => x.hash === g.hash)
        if (
          !selected &&
          (g.required ||
            guides.some((x) => x.id === g.id) ||
            !data.some((x) => x.provider === provider && x.guides.some((y) => y.hash === g.hash)))
        )
          continue
        samples.push({
          hash: g.hash,
          domain: guideDomain(g.id),
          provider,
          selected,
          expected: g.required ? true : undefined,
          firstPass: index === 0 && r.result === 'done',
          rework: index > 0,
          passed: tests.length ? tests.every((x) => x.passed === 1) : undefined,
          rejected: reviews.length ? reviews.some((e) => e.tool === 'Design rejected') : undefined,
          tokens: costs.length ? costs.reduce((a, b) => a + b) : undefined,
        })
      }
    }
  }
  return skillMetrics(samples).map((x) => {
    const show = (m: typeof x.tests, unit = '%') =>
      m.value === undefined ? 'Unavailable' : m.value + unit + ' (' + m.n + ')'
    return [
      x.domain,
      x.provider,
      x.hash,
      x.selected ? 'With guide' : 'Without guide',
      'Runs ' + x.n,
      'Selection accuracy ' + show(x.accuracy),
      'First pass ' + show(x.firstPass),
      'Rework ' + show(x.rework),
      'Tests ' + show(x.tests),
      'Mean tokens ' + show(x.tokens, ''),
      'Rejection ' + show(x.rejected),
    ].join(' · ')
  })
}
