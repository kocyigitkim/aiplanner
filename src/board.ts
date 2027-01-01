import { tr } from './i18n'
import { language } from './i18n/locale'
import { parseRates, usageSummary } from './usage'
import { setting } from './studio'
import { outcomeReport } from './skillEvidence'
import { criticalPath } from './criticalPath'
import { graph, roadmap, delayScenario } from './roadmap'
import { Store, Item, statuses } from './store'
import { plan, ready, criteria, Run, acceptanceText, evidenceText } from './tasks'
import { esc, button } from './screen'

export function snapshot(s: Store, root: Item) {
  const all = plan(s, root.project)
  const byId = new Map(all.map((t) => [t.id, t]))
  const rows = all.filter(
    (i) =>
      i.kind === 'task' &&
      (root.kind === 'project' || i.parent === root.id || byId.get(i.parent!)?.parent === root.id),
  )
  const ids = JSON.stringify(rows.map((t) => t.id))
  const runs = s.all<Run>(
    'SELECT r.* FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND i.id IN (SELECT value FROM json_each(?)) ORDER BY r.started DESC,r.rowid DESC',
    root.project,
    ids,
  )

  const last = new Map([...runs].reverse().map((r) => [r.task, r]))
  const completed = rows.filter((i) => i.status === 'done')
  const durations = completed
    .map((t) => last.get(t.id))
    .filter((r): r is Run => !!r?.ended)
    .map((r) => r.ended! - r.started)
  const total = durations.reduce((n, m) => n + m, 0)
  const fallback = durations.length ? Math.max(1, Math.ceil(total / durations.length / 60000)) : 30
  const links = s.all<{ task: string; prerequisite: string }>(
    'SELECT d.* FROM dependencies d JOIN items i ON i.id=d.task WHERE i.project=? AND i.id IN (SELECT value FROM json_each(?))',
    root.project,
    ids,
  )

  const schedulePlan = criticalPath(rows, links, fallback)
  const tokens = s
    .all<{ task: string; summary: string }>(
      "SELECT r.task,a.summary FROM activity a JOIN runs r ON r.id=a.run JOIN items i ON i.id=r.task WHERE i.project=? AND i.id IN (SELECT value FROM json_each(?)) AND a.tool='Tokens'",
      root.project,
      ids,
    )

    .reduce((sum, a) => sum + Number(a.summary), 0)
  return {
    byId,
    all,
    rows,
    runs,
    last,
    links,
    tokens,
    eta: schedulePlan.minutes,
    schedulePlan,
    fallback,
    observed: durations.length,
    done: completed.length,
    total,
  }
}
export function report(s: Store, root: Item, delay?: { id: string; minutes: number }) {
  const { rows, runs, tokens, done, total, schedulePlan, fallback, observed, links } = snapshot(
    s,
    root,
  )
  const lines = [
    root.title,
    done +
      '/' +
      rows.length +
      ' tasks complete · ' +
      Math.round(total / 60000) +
      ' min · ' +
      (tokens ? tokens + ' reported tokens' : 'No token data'),
  ]
  if (delay) {
    const change = delayScenario(rows, links, fallback, observed, delay)
    lines.push(
      '',
      'Delay preview · ' + change.title + ' · ' + delay.minutes + ' min',
      'Finish before delay · ' + change.before,
      'Finish after delay · ' + change.after,
      'Change · +' + change.difference + ' min · Available slack · ' + change.slack + ' min',
      'Confidence · ' + change.confidence + ' · Observed durations · ' + change.coverage + '%',
      'Tasks with a fallback estimate · ' + change.fallbackCount,
      'Changed finish times · ' + (change.affected.join(', ') || 'None'),
      'Other independent tasks · ' + (change.parallel.join(', ') || 'None'),
      'The forecast assumes continuous work and parallel tasks. The plan has not changed.',
    )
  }
  if (schedulePlan.minutes === null)
    lines.push(
      'Dependency cycle · ' +
        schedulePlan.cycle.map((id) => schedulePlan.nodes.get(id)!.title).join(', '),
    )
  else if (schedulePlan.nodes.size) {
    lines.push(
      '',
      'Critical tasks · ' +
        schedulePlan.critical.map((id) => schedulePlan.nodes.get(id)!.title).join(', '),
      'Remaining time · ' +
        schedulePlan.minutes +
        ' min · Fallback estimate · ' +
        fallback +
        ' min',
    )
    for (const t of schedulePlan.nodes.values())
      lines.push(
        [
          t.title,
          t.estimated ? 'Estimated' : 'Planned',
          t.minutes + ' min',
          'Finish +' + t.finish + ' min',
          'Slack ' + t.slack + ' min',
          t.downstream + ' downstream tasks',
        ].join(' · '),
      )
  }
  const groups = new Map<string, Run[]>()
  for (const r of runs) {
    if (!groups.has(r.task)) groups.set(r.task, [])
    groups.get(r.task)!.push(r)
  }
  for (const t of rows) {
    const attempts = groups.get(t.id) || []
    lines.push('', t.title + ' — ' + statuses[t.status])
    if (attempts.length > 1) lines.push('Retries · ' + (attempts.length - 1))
    for (const r of attempts.reverse()) {
      lines.push(r.id + ' · ' + (r.result || 'In progress'))
      const proofs = s.all<{ criterion: string; proof: string }>(
        'SELECT criterion,proof FROM proofs WHERE run=?',
        r.id,
      )
      const recorded = new Set(proofs.map((p) => p.criterion + ' — ' + p.proof))
      for (const row of s.all<{ summary: string }>(
        "SELECT summary FROM activity WHERE run=? AND tool IN ('Acceptance','Kabul')",
        r.id,
      ))
        if (!recorded.has(row.summary)) lines.push(acceptanceText(row.summary))
      for (const c of s.all<{ name: string; passed: number; duration: number }>(
        'SELECT * FROM checks WHERE run=?',
        r.id,
      ))
        lines.push((c.passed ? '✓ ' : '✗ ') + c.name + ' · ' + c.duration + ' ms')
      const groupsByProof = new Map<string, string[]>()
      for (const p of proofs) {
        const text = evidenceText(p.criterion, p.proof)
        const list = groupsByProof.get(text) ?? []
        list.push(p.criterion)
        groupsByProof.set(text, list)
      }
      for (const [text, criteria] of groupsByProof)
        lines.push(...criteria.map((c) => '✓ ' + c), 'Evidence · ' + text)
      const files = s
        .all<{ files: string }>("SELECT files FROM activity WHERE run=? AND files!='[]'", r.id)
        .flatMap((a) => JSON.parse(a.files))
      if (files.length) lines.push('Files · ' + [...new Set(files)].join(', '))
    }
  }
  const usage = usageSummary(s, runs, parseRates(setting(s, root.project, 'tokenRates')))
  lines.push(
    '',
    'Reported token use · ' +
      usage.measured +
      '/' +
      usage.all +
      ' runs · Missing reports · ' +
      (usage.all - usage.measured),
  )
  for (const [name, g] of usage.groups)
    lines.push(
      name +
        ' · Runs · ' +
        g.count +
        ' · Tokens · ' +
        g.tokens +
        ' · Estimated cost · ' +
        (g.cost === undefined ? 'Unavailable' : 'USD ' + g.cost.toFixed(6)),
    )
  const outcomes = outcomeReport(s, runs)
  if (outcomes.length) lines.push('', 'Skill outcomes', ...outcomes)
  return lines.join('\n')
}
export function board(s: Store, root: Item) {
  const { byId, rows, links, done, eta, tokens, runs, last } = snapshot(s, root)
  const schedule = roadmap(s, root, Array.from(byId.values()))
  if (!rows.length) return schedule ? '<section class="pmboard">' + schedule + '</section>' : ''
  const title = (id: string) =>
    byId.has(id) ? button('locate', byId.get(id)!.title, 'quiet', id).replace('<button ', '<button data-record ') : 'Archive'
  const counts = new Map<string, number>()
  for (const r of runs) counts.set(r.task, (counts.get(r.task) ?? 0) + 1)
  const retries = runs.length - counts.size
  const failed = runs.filter((r) => r.result === 'failed').length
  const reviews = rows.filter((t) => t.status === 'review')
  const focus = !reviews.length
    ? ''
    : '<div class="focus"><b>Review queue · ' +
      reviews.length +
      '</b>' +
      reviews
        .slice(0, 8)
        .map((t) => title(t.id))
        .join('') +
      '</div>'
  const recent = runs.slice(0, 20)
  const now = Date.now()
  const from = Math.min(now, ...recent.map((r) => r.started))
  const until = Math.max(from + 1, ...recent.map((r) => r.ended ?? now))
  const chart = recent.length
    ? '<details id="schedule"><summary>Run times · last 20 runs</summary><p class="meta">' +
      new Date(from).toLocaleString('en-US') +
      ' — ' +
      new Date(until).toLocaleString('en-US') +
      '</p>' +
      recent
        .map((r) => {
          const start = (100 * (r.started - from)) / (until - from)
          const duration = Math.max(0, (r.ended ?? now) - r.started)
          return (
            '<div class="duration">' +
            title(r.task) +
            '<svg width="100%" height="12" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="12" fill="currentColor" opacity=".12"/><rect x="' +
            Math.min(99, start) +
            '" width="' +
            Math.max(1, (100 * duration) / (until - from)) +
            '" height="12" fill="currentColor"/></svg>' +
            Math.ceil(duration / 1000) +
            ' s</div>'
          )
        })
        .join('') +
      '</details>'
    : ''
  const waiting = new Set(
    [...new Set(links.map((l) => l.task))].filter(
      (id) => byId.get(id)?.status === 'pending' && !ready(s, id),
    ),
  )
  const lanes = [
    ['Waiting for prerequisites', 'waiting'],
    ['Ready', 'pending'],
    ['In progress', 'running'],
    ['In review', 'review'],
    ['Blocked', 'blocked'],
    ['Failed', 'failed'],
    ['Canceled', 'cancelled'],
    ['Complete', 'done'],
  ]
  const selected =
    root.kind === 'sprint' && rows.length <= 60
      ? (rows.find((t) => t.status === 'running') ?? rows[0])
      : undefined
  const verified = new Set(
    selected
      ? s
          .all<{ task: string; criterion: string }>(
            'SELECT task,criterion FROM proofs WHERE task IN (SELECT value FROM json_each(?))',
            JSON.stringify(rows.map((t) => t.id)),
          )
          .map((p) => JSON.stringify([p.task, p.criterion]))
      : [],
  )
  const preview = selected
    ? rows
        .map((t) => {
          const run = last.get(t.id)
          const checks = criteria(t)
            .map(
              (c) =>
                '<li><span class="proof">' +
                (verified.has(JSON.stringify([t.id, c]))
                  ? '✓<span class="sr">Verified</span>'
                  : '○<span class="sr">Pending</span>') +
                '</span>' +
                esc(c) +
                '</li>',
            )
            .join('')
          const fields = (t.description || '')
            .split('\n')
            .filter((l) =>
              /^(Decision|Expected files|Technical requirements|Implementation steps|Constraints|Edge cases|Definition of done|Validation procedure|Rollback strategy) · /.test(
                l,
              ),
            )
          return (
            '<div class="inspector" data-inspector="' +
            esc(t.id) +
            '"' +
            (selected === t ? '' : ' hidden') +
            '><div><h2>Acceptance criteria</h2><ul>' +
            (checks || '<li data-i18n="No criteria recorded.">No criteria recorded.</li>') +
            '</ul>' +
            fields
              .map(
                (l, index) =>
                  '<details id="field-' +
                  esc(t.id) +
                  '-' +
                  index +
                  '"><summary>' +
                  esc(l.split(' · ')[0]) +
                  '</summary>' +
                  esc(l.slice(l.indexOf(' · ') + 3)) +
                  '</details>',
              )
              .join('') +
            '</div><div><h2>Activity</h2><p>' +
            (run
              ? esc(run.source) +
                ' · ' +
                esc(tr(statuses[run.result as keyof typeof statuses] || run.result || 'In progress')) +
                '<br>' +
                esc(new Date(run.started).toLocaleString(language === 'tr' ? 'tr-TR' : 'en-GB'))
              : tr('No runs yet.')) +
            '</p>' +
            button('locate', 'Open task', 'quiet', t.id) +
            '</div></div>'
          )
        })
        .join('')
    : ''
  const columns = lanes
    .map(([label, ...keys]) => {
      const cards = rows.filter((t) => keys.includes(waiting.has(t.id) ? 'waiting' : t.status))
      if (!cards.length) return ''
      return (
        '<div data-tone="' +
        keys[0] +
        '"><b><span>' +
        label +
        '</span><span class="laneCount">' +
        cards.length +
        '</span></b>' +
        cards
          .map((t) =>
            button('locate', t.title, 'ticket ' + t.status, t.id)
              .replace(
                '<button ',
                selected ? '<button aria-pressed="' + (t === selected) + '" ' : '<button ',
              )
              .replace(
                '</button>',
                '<small>' +
                  (waiting.has(t.id) ? 'Waiting' : statuses[t.status]) +
                  '</small></button>',
              ),
          )
          .join('') +
        '</div>'
      )
    })
    .join('')
  const timeline = recent
    .map(
      (r) =>
        `<li class="timeRow" data-tone="${r.ended ? (r.result === 'failed' ? 'failed' : 'closed') : 'running'}"><svg width="100%" height="12" viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true"><rect rx="5" x="${Math.min(994, ((r.started - from) * 1000) / (until - from))}" width="${Math.max(6, (((r.ended ?? until) - r.started) * 1000) / (until - from))}" height="12"/></svg><time>` +
        esc(new Date(r.started).toLocaleString('en-US')) +
        '</time> · ' +
        title(r.task) +
        ' · ' +
        (r.ended ? Math.ceil((r.ended - r.started) / 1000) + ' s' : 'Open') +
        '</li>',
    )
    .join('')
  const edges = links
    .map(
      (d) =>
        '<li aria-label="' +
        esc(byId.get(d.prerequisite)?.title ?? 'Archive') +
        ' → ' +
        esc(byId.get(d.task)?.title ?? 'Archive') +
        '">' +
        title(d.prerequisite) +
        ' → ' +
        title(d.task) +
        '</li>',
    )
    .join('')
  return (
    '<section class="pmboard"><h2>Task board · ' +
    done +
    '/' +
    rows.length +
    '</h2><progress aria-label="Completed tasks" max="' +
    rows.length +
    '" value="' +
    done +
    '"></progress><p class="meta">' +
    [
      eta === null
        ? 'Dependency cycle'
        : done < rows.length
          ? 'Estimated time left ' + eta + ' min'
          : '',
      tokens ? tokens.toLocaleString('en-US') + ' reported tokens' : '',
      retries ? retries + ' retries' : '',
      failed ? failed + ' failed runs' : '',
    ]
      .filter(Boolean)
      .join(' · ') +
    '</p>' +
    focus +
    '<input type="search" aria-label="Board filter" placeholder="Filter tasks…"><p class="noResults" role="status" hidden>No tasks match the filter.</p><div class="lanes">' +
    columns +
    '</div>' +
    preview +
    schedule +
    graph(rows, byId, links) +
    chart +
    '<details id="timeline"><summary>Timeline</summary><ol>' +
    timeline +
    '</ol></details>' +
    (edges
      ? '<details id="edges"><summary>Dependencies</summary><ul>' + edges + '</ul></details>'
      : '') +
    '<nav>' +
    button('projects', 'Switch project') +
    button('report', 'Open report') +
    '</nav></section>'
  )
}
