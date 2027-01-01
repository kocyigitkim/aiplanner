import { regional } from './i18n/locale'
import { Item, Store, statuses } from './store'
import { esc, button } from './screen'
import { set, setting } from './studio'
import { dependencies, plan } from './tasks'

const day = 86400000
export function dateValue(date: string) {
  const n = Date.parse(date + 'T00:00:00Z')
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(n) ||
    new Date(n).toISOString().slice(0, 10) !== date
  )
    throw Error('Enter a valid date.')
  return n / day
}
export function saveDates(s: Store, i: Item, start: string, end: string, previous: string) {
  if (i.kind !== 'sprint' || setting(s, i.id, 'range') !== previous)
    throw Error('The sprint changed. Refresh the board.')
  if (start || end) {
    if (dateValue(start) > dateValue(end))
      throw Error('The end date cannot precede the start date.')
  }
  set(s, i.id, 'range', start ? start + '/' + end : '')
}
export function editEdge(
  s: Store,
  root: Item,
  source: string,
  target: string,
  version: number,
  remove: boolean,
) {
  const a = s.get(root.project, source),
    b = s.get(root.project, target)
  if (
    a.kind !== 'task' ||
    b.kind !== 'task' ||
    b.version !== version ||
    b.status === 'done' ||
    b.status === 'review' ||
    source === target
  )
    throw Error('You can change prerequisites only for current open tasks.')
  const rows = plan(s, root.project)
  if (!rows.some((r) => r.id === source) || !rows.some((r) => r.id === target))
    throw Error('The task is in the archive.')
  const ids = new Set(
    s
      .all<{ prerequisite: string }>('SELECT prerequisite FROM dependencies WHERE task=?', target)
      .map((x) => x.prerequisite),
  )
  if (remove) ids.delete(source)
  else ids.add(source)
  dependencies(s, b, [...ids])
}
export function roadmap(s: Store, root: Item, all: Item[]) {
  const sprints = all.filter(
    (i) =>
      i.kind === 'sprint' && (root.kind === 'project' || root.id === i.id || root.id === i.parent),
  )
  if (!sprints.length) return ''
  const dates = new Map(
    s
      .all<{ item: string; value: string }>(
        "SELECT item,value FROM preferences JOIN items ON id=item WHERE project=? AND name='range'",
        root.project,
      )
      .map((r) => [r.item, r.value]),
  )
  const ranges = sprints.flatMap((i) =>
    dates.get(i.id) ? dates.get(i.id)!.split('/').map(dateValue) : [],
  )
  const warnings = new Map<string, Set<string>>()
  const byId = new Map(all.map((t) => [t.id, t]))
  for (const edge of s.all<{ task: string; prerequisite: string }>(
    'SELECT d.* FROM dependencies d JOIN items i ON i.id=d.task WHERE i.project=?',
    root.project,
  )) {
    const from = byId.get(byId.get(edge.prerequisite)?.parent || ''),
      to = byId.get(byId.get(edge.task)?.parent || '')
    if (!from || !to || from.id === to.id) continue
    const end = dates.get(from.id)?.split('/')[1],
      start = dates.get(to.id)?.split('/')[0]
    if (end && start && dateValue(end) < dateValue(start)) continue
    const msg = (end && start ? 'Conflict' : 'No date') + ' · ' + from.title + ' → ' + to.title
    for (const i of [from, to]) {
      if (!warnings.has(i.id)) warnings.set(i.id, new Set())
      warnings.get(i.id)!.add(msg)
    }
  }
  const min = Math.min(...ranges),
    max = Math.max(...ranges)
  return (
    '<details id="gantt"><summary>Sprint schedule · ' +
    ranges.length / 2 +
    ' / ' +
    sprints.length +
    ' scheduled</summary>' +
    (ranges.length
      ? '<div class="axis"><span>' +
        new Date(min * day).toLocaleDateString(regional(), { timeZone: 'UTC' }) +
        '</span><span>' +
        new Date(max * day).toLocaleDateString(regional(), { timeZone: 'UTC' }) +
        '</span></div>'
      : '') +
    sprints
      .map((i) => {
        const value = dates.get(i.id) ?? ''
        const [start, end] = value.split('/')
        const bar = value
          ? '<rect x="' +
            (100 * (dateValue(start) - min)) / (max - min + 1) +
            '" width="' +
            (100 * (dateValue(end) - dateValue(start) + 1)) / (max - min + 1) +
            '" y="2" height="12" rx="0.5" fill="currentColor"/>'
          : ''
        return (
          '<div class="period" data-sprint="' +
          esc(i.id) +
          '" data-previous="' +
          esc(value) +
          '"><strong>' +
          esc(i.title) +
          (warnings.has(i.id) ? ' · ' + esc([...warnings.get(i.id)!].join(' · ')) : '') +
          '</strong><svg width="100%" height="16" viewBox="0 0 100 16" preserveAspectRatio="none"><rect width="100" height="16" fill="currentColor" opacity=".10"/>' +
          bar +
          '</svg><div><input aria-label="Start date" type="date" value="' +
          esc(start) +
          '"><input aria-label="End date" type="date" value="' +
          esc(end) +
          '">' +
          button('schedule', 'Save', 'quiet', i.id) +
          button('unschedule', 'Remove', 'quiet', i.id) +
          '</div></div>'
        )
      })
      .join('') +
    '</details>'
  )
}
export function graph(
  rows: Item[],
  byId: Map<string, Item>,
  links: { task: string; prerequisite: string }[],
) {
  if (!rows.length) return ''
  const ids = new Set(rows.map((i) => i.id))
  for (const d of links) if (byId.has(d.prerequisite)) ids.add(d.prerequisite)
  return (
    '<details id="graph"><summary>Dependency graph · ' +
    links.length +
    (links.length === 1 ? ' link' : ' links') +
    '</summary><p class="meta">Drag a box to move it. Select the prerequisite first. Then select the dependent task. Repeat the sequence to remove the link.</p><div class="graphTools"><button aria-label="Zoom out" data-tool="minus">−</button><button aria-label="Zoom in" data-tool="plus">+</button><button data-tool="reset">Reset layout</button><span role="status"></span></div><div class="canvas"><svg aria-label="Task graph"></svg></div><div hidden>' +
    Array.from(ids)
      .map((id) => {
        const i = byId.get(id)!
        return (
          '<span data-node="' +
          esc(id) +
          '" data-version="' +
          i.version +
          '" data-state="' +
          statuses[i.status] +
          '">' +
          esc(i.title) +
          '</span>'
        )
      })
      .join('') +
    links
      .map((d) => '<i data-from="' + esc(d.prerequisite) + '" data-to="' + esc(d.task) + '"></i>')
      .join('') +
    '</div></details>'
  )
}

import { criticalPath } from './criticalPath'

export function delayScenario(
  rows: Item[],
  links: { task: string; prerequisite: string }[],
  fallback: number,
  observed: number,
  delay: { id: string; minutes: number },
  now = Date.now(),
) {
  const base = criticalPath(rows, links, fallback)
  const after = criticalPath(rows, links, fallback, delay)
  if (base.minutes === null || after.minutes === null)
    throw Error('Resolve the dependency cycle before you preview a delay.')
  const affected = [...after.nodes.values()].filter(
    (t) => t.finish !== base.nodes.get(t.id)!.finish,
  )
  const parallel = [...after.nodes.values()].filter(
    (t) =>
      t.id !== delay.id &&
      t.start === 0 &&
      !t.parents.length &&
      rows.some((r) => r.id === t.id && r.status === 'pending'),
  )
  const coverage = observed / Math.max(1, rows.length)
  const fallbackCount = [...base.nodes.values()].filter((t) => t.estimated).length
  const confidenceScore = Math.min(coverage, 1 - fallbackCount / base.nodes.size)
  return {
    before: new Date(now + base.minutes * 60000).toISOString(),
    after: new Date(now + after.minutes * 60000).toISOString(),
    difference: after.minutes - base.minutes,
    slack: base.nodes.get(delay.id)!.slack,
    title: base.nodes.get(delay.id)!.title,
    affected: affected.map((t) => t.title),
    parallel: parallel.map((t) => t.title),
    coverage: Math.round(100 * coverage),
    fallbackCount,
    confidence: confidenceScore >= 0.75 ? 'High' : confidenceScore >= 0.35 ? 'Medium' : 'Low',
  }
}
