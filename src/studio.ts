import { addRequirement } from './requirements'
import { scopeLines, ScopeFields, validateRows } from './planScope'
import { Item, Store, transaction } from './store'
import { dependencies, plan } from './tasks'

export function setting(s: Store, id: string, k: string) {
  return (
    s.all<{ value: string }>('SELECT value FROM preferences WHERE item=? AND name=?', id, k)[0]
      ?.value ?? ''
  )
}
export function set(s: Store, id: string, k: string, value: string) {
  s.run('INSERT OR REPLACE INTO preferences VALUES(?,?,?)', id, k, value)
}
export function budget(s: Store, i: Item) {
  const limit = Number(setting(s, i.id, 'tokens'))
  const used = s.all<{ n: number }>(
    `SELECT coalesce(sum(cast(a.summary as integer)),0) n FROM items t JOIN runs r ON r.task=t.id JOIN activity a ON a.run=r.id AND a.tool='Tokens' WHERE t.project=? AND ${i.kind === 'task' ? 't.id=?' : i.kind === 'project' ? 't.project=?' : 't.parent=?'}`,
    i.project,
    i.id,
  )[0].n
  return { limit, used }
}
export function guard(s: Store, i: Item) {
  for (const t of [i, s.get(i.project, i.parent!), s.get(i.project, i.project)]) {
    if (!setting(s, t.id, 'tokens')) continue
    const { limit, used } = budget(s, t)
    if (limit && used >= limit) throw Error(t.title + ' has no remaining token budget.')
  }
}
export type Draft = Partial<ScopeFields> & {
  openQuestions?: string[]
  objective?: string
  technical?: string
  ui?: boolean
  phase: string
  sprint: string
  title: string
  criteria: string[]
  tests: string
  minutes: number
  after: number[]
}
export function parseDraft(text: string): Draft[] {
  const rows = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''))
  if (Array.isArray(rows) && rows.length <= 100) {
    for (const row of rows) {
      if (Number.isSafeInteger(row?.sprint) && row.sprint > 0) row.sprint = 'Sprint ' + row.sprint
    }
  }
  const valid = (v: unknown) => typeof v === 'string' && v.trim() && v.length <= 1000
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 100 ||
    rows.some(
      (r, n) =>
        !r ||
        (r.openQuestions !== undefined &&
          (!Array.isArray(r.openQuestions) ||
            r.openQuestions.length > 10 ||
            r.openQuestions.some(
              (q: unknown) =>
                typeof q !== 'string' || !q.trim() || q.length > 500 || /[\r\n]/.test(q),
            ))) ||
        ![r.phase, r.sprint, r.title, r.tests].every(valid) ||
        !Array.isArray(r.criteria) ||
        !r.criteria.length ||
        !r.criteria.every((c: string) => valid(c) && !c.includes('|')) ||
        !Number.isSafeInteger(r.minutes) ||
        r.minutes <= 0 ||
        r.minutes > 100000 ||
        !Array.isArray(r.after) ||
        !r.after.every((j: number) => Number.isInteger(j) && j >= 0 && j < n),
    )
  )
    throw Error('Invalid plan format or prerequisites.')
  return rows
}
export function applyDraft(
  s: Store,
  p: Item,
  rows: Draft[],
  brief = '',
  skip: (string | undefined)[] = [],
) {
  return transaction(s.db, () => {
    validateRows(rows.filter((r) => r.decision !== undefined))
    const groups = new Map<string, Item>(),
      tasks: Item[] = []
    for (const r of rows) {
      const match = skip[tasks.length]
      if (match) {
        tasks.push(match.startsWith('#') ? tasks[Number(match.slice(1))] : s.get(p.id, match))
        continue
      }
      let parent = p
      for (const title of [r.phase, r.sprint]) {
        const key = parent.id + '/' + title
        if (!groups.has(key)) groups.set(key, s.create(parent, title))
        parent = groups.get(key)!
      }
      const task = s.create(
        parent,
        r.title,
        (r.decision !== undefined
          ? scopeLines(r).join('\n')
          : (r.objective ? 'Objective · ' + r.objective + '\n' : '') +
            (r.technical ? 'Technical requirements · ' + r.technical + '\n' : '') +
            'Test · ' +
            r.tests) +
          '\nEstimate · ' +
          r.minutes +
          ' min',
        r.criteria.join('|'),
      )
      r.openQuestions?.forEach((statement, index) =>
        addRequirement(s, p.id, {
          id: 'REQ-' + task.id + '-' + index,
          statement,
          owner: 'Project owner',
          status: 'Needs clarification',
          source: 'Plan preview',
          impact: 'Critical',
          tasks: [task.id],
        }),
      )
      if (brief && r.ui) set(s, task.id, 'designBrief', brief)
      tasks.push(task)
      if (r.after.length)
        dependencies(
          s,
          task,
          r.after.map((n) => tasks[n].id),
        )
    }
    return tasks
  })
}

export function editedDraft(text: string) {
  const rows = JSON.parse(text)
  if (
    !Array.isArray(rows) ||
    rows.some((r) => !r || typeof r.ref !== 'string' || !r.ref.trim() || !Array.isArray(r.after))
  )
    throw Error('Check the task references.')
  const refs = rows.map((r) => r.ref)
  if (new Set(refs).size !== rows.length) throw Error('Duplicate task reference.')
  return parseDraft(
    JSON.stringify(
      rows.map(({ ref, ...r }) => ({ ...r, after: r.after.map((x: string) => refs.indexOf(x)) })),
    ),
  )
}
const normalized = (t: string) =>
  t
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('en-US')
    .replace(/\u0307/g, '')
export function duplicates(s: Store, p: string, rows: Draft[]) {
  const items = plan(s, p),
    byId = new Map(items.map((i) => [i.id, i]))
  const path = (...values: string[]) => JSON.stringify(values.map(normalized))
  const existing = new Map<string, string>()
  for (const task of items)
    if (task.kind === 'task') {
      const sp = byId.get(task.parent!)!,
        ph = byId.get(sp.parent!)!
      existing.set(path(ph.title, sp.title, task.title), task.id)
    }
  return rows.map((r, n) => {
    const k = path(r.phase, r.sprint, r.title),
      prev = existing.get(k)
    if (!prev) existing.set(k, '#' + n)
    return prev
  })
}

// Open runs own reservations. Closing a run releases only its unspent share.
export function reserve<T extends { id: string }>(s: Store, i: Item, begin: () => T) {
  return transaction(s.db, () => {
    guard(s, i)
    const sprint = s.get(i.project, i.parent!),
      limit = budget(s, sprint)
    const estimate = Number(setting(s, i.id, 'tokens')) || Math.min(4096, limit.limit)
    if (limit.limit) {
      const reserved = s.all<{ n: number }>(
        `SELECT coalesce(sum(max(0,cast(p.value as integer)-coalesce(cast(a.summary as integer),0))),0) n
 FROM runs r JOIN items t ON t.id=r.task JOIN preferences p ON p.item=t.id AND p.name='reserve:'||r.id
 LEFT JOIN activity a ON a.run=r.id AND a.tool='Tokens' WHERE t.parent=? AND r.ended IS NULL`,
        sprint.id,
      )[0].n
      if (limit.used + reserved + estimate > limit.limit)
        throw Error(
          'Insufficient sprint budget. Estimated allocation ' + reserved + ' · Used ' + limit.used,
        )
    }
    const run = begin()
    if (limit.limit) set(s, i.id, 'reserve:' + run.id, String(estimate))
    return run
  })
}
