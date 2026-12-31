import { Store, Item } from './store'
import { MemoryRecord, fields, memoryText } from './memory'
import { needsDesign, policy, selected } from './design'
import { setting } from './studio'

function live(r: MemoryRecord) {
  return !['Rejected', 'Archived', 'Outdated'].includes(r.state)
}
export function taskSnapshot(s: Store, i: Item, rows: MemoryRecord[]) {
  const result: string[] = []
  function append(label: string, get: () => string) {
    try {
      const value = get()
      if (value.trim()) result.push(memoryText(label + ' · ' + value, 32000))
    } catch {
      result.push(label + ' · Details unavailable.')
    }
  }
  append('Requirements', () => i.description)
  append('Acceptance criteria', () => i.criteria)
  append('Design limits', () => policy(s, i.project))
  append('Design skills', () => (needsDesign(s, i) ? selected(s, i.project).join(', ') : ''))
  append('Design brief', () => setting(s, i.id, 'designBrief'))
  append('Approval date', () => setting(s, i.id, 'approvedAt'))
  const rules = rows.filter((r) => live(r) && r.task === i.id && r.category === 'Task rules')
  for (const r of rules.slice(0, 90)) append('Task rule · ' + r.state, () => r.summary)
  if (rules.length > 90) result.push('See Task rules for more entries.')
  return result
}
export function trace(s: Store, i: Item, rows: MemoryRecord[]) {
  const active = rows.filter(live)
  return {
    requirements: taskSnapshot(s, i, active),
    decisions: active
      .filter((r) => r.task === i.id && r.category === 'Decisions')
      .map((r) => r.state + ' · ' + r.id + '\n' + r.summary),
    requests: active
      .filter(
        (r) =>
          r.request &&
          (r.request.targets.some((t) => t.task === i.id) ||
            i.description
              .split('\n')
              .some(
                (line) => line.startsWith('Change requests · ') && line.includes(r.request!.ref),
              )),
      )
      .map((r) => ({ summary: r.summary, ...r.request! })),
  }
}
type Target = NonNullable<MemoryRecord['request']>['targets'][number]
export function affected(
  s: Store,
  i: Item,
  edits: { item: Item; field: keyof typeof fields; after: string; related: string[] }[],
) {
  const tasks = new Map(
    s
      .list(i.project)
      .filter((t) => t.kind === 'task' && !t.archived)
      .map((t) => [t.id, t]),
  )
  const result = new Map<string, Target>()
  for (const { item, field, after } of edits) {
    const t = tasks.get(item.id)
    if (!t || t.version !== item.version || t[field] !== item[field])
      throw Error('The task changed. Start again.')
    result.set(t.id, {
      task: t.id,
      title: t.title,
      reason: 'Direct change',
      field,
      before: t[field],
      after,
    })
  }
  function review(id: string, reason: string) {
    const t = tasks.get(id)
    if (t && !result.has(id))
      result.set(id, {
        task: id,
        title: t.title,
        reason,
        field: undefined,
        before: undefined,
        after: undefined,
      })
  }
  for (const e of edits) for (const id of e.related) review(id, 'Related files · ' + e.item.title)
  const dependencies = new Map<string, string[]>()
  for (const d of s.all<{ task: string; prerequisite: string }>(
    'SELECT task,prerequisite FROM dependencies JOIN items ON items.id=dependencies.task WHERE items.project=?',
    i.project,
  )) {
    const list = dependencies.get(d.prerequisite) ?? []
    list.push(d.task)
    dependencies.set(d.prerequisite, list)
  }
  for (const t of result.values())
    for (const id of dependencies.get(t.task) ?? []) review(id, 'Depends on · ' + t.title)
  return [...result.values()]
}
export function requestLines(s: Store, p: string, requests: ReturnType<typeof trace>['requests']) {
  const items = new Map(s.list(p).map((t) => [t.id, t]))
  return requests.flatMap((r) => [
    r.ref + ' · ' + r.summary,
    ...r.targets.flatMap((t) => {
      const item = items.get(t.task)
      const title = t.title + ' · ' + t.task
      if (!t.field) return [title, 'Review only · ' + t.reason]
      const current = item?.[t.field]
      return [
        title,
        fields[t.field] +
          ' · ' +
          (current === undefined
            ? 'Task unavailable'
            : current === t.after
              ? 'Matches proposal'
              : current === t.before
                ? 'Proposed'
                : 'Task changed since this request'),
        'Before · ' + (t.before || '(empty)'),
        'Proposed value · ' + t.after,
      ]
    }),
  ])
}

export function reportRequirements(values: string[]) {
  return values.flatMap((value) => {
    const prefix = 'Acceptance criteria · '
    if (!value.startsWith(prefix))
      return [value.replace(/^Requirements · Objective · /, 'Objective · ')]
    const criteria = value
      .slice(prefix.length)
      .split(/[|\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
    return [
      '',
      'Acceptance criteria',
      ...criteria.map((text, n) => '  ' + (n + 1) + '. ' + text),
      '',
    ]
  })
}

export function validity(row: MemoryRecord, rows: MemoryRecord[]) {
  function describe(r: MemoryRecord) {
    const confidence =
      r.state === 'Verified' ? 'Verified' : r.state === 'Outdated' ? 'Stale' : 'Not verified'
    return [
      r.id + '@' + r.revision,
      r.recorded ? new Date(r.recorded).toISOString() : 'Date unavailable',
      confidence,
      r.summary,
      ...(r.revisions ?? []).map((pair) => pair.join(' · ')),
      ...r.evidence,
    ].join(' · ')
  }
  function decision(r: MemoryRecord) {
    return r.category === 'Decisions' && live(r)
      ? /^([^:=\n]+?)\s*[:=]\s*(.+)$/s.exec(r.summary)
      : null
  }
  const key = decision(row)
  const result = [describe(row)]
  if (key)
    for (const other of rows) {
      const d = decision(other)
      if (
        d &&
        other.id !== row.id &&
        d[1].toLowerCase() === key[1].toLowerCase() &&
        d[2].trim() !== key[2].trim()
      )
        result.push('Review the conflict with ' + describe(other))
    }
  for (const prior of [...(row.prior ?? [])].reverse()) result.push('Replaces ' + describe(prior))
  return result
}
