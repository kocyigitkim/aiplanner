import { graph, roadmap } from './roadmap'
import { Store, Item, statuses } from './store'
import { plan, Run, acceptanceText, evidenceText } from './tasks'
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
  const eta = durations.length
    ? Math.ceil(((total / durations.length) * (rows.length - completed.length)) / 60000)
    : null
  const links = s.all<{ task: string; prerequisite: string }>(
    'SELECT d.* FROM dependencies d JOIN items i ON i.id=d.task WHERE i.project=? AND i.id IN (SELECT value FROM json_each(?))',
    root.project,
    ids,
  )

  const tokens = s
    .all<{ task: string; summary: string }>(
      "SELECT r.task,a.summary FROM activity a JOIN runs r ON r.id=a.run JOIN items i ON i.id=r.task WHERE i.project=? AND i.id IN (SELECT value FROM json_each(?)) AND a.tool='Tokens'",
      root.project,
      ids,
    )

    .reduce((sum, a) => sum + Number(a.summary), 0)
  return { byId, all, rows, runs, last, links, tokens, eta, done: completed.length, total }
}
export function report(s: Store, root: Item) {
  const { rows, runs, tokens, done, total } = snapshot(s, root)
  const lines = [
    root.title,
    done +
      '/' +
      rows.length +
      ' görev tamamlandı · ' +
      Math.round(total / 60000) +
      ' dk · ' +
      (tokens ? tokens + ' bildirilen token' : 'Token verisi yok'),
  ]
  const groups = new Map<string, Run[]>()
  for (const r of runs) {
    if (!groups.has(r.task)) groups.set(r.task, [])
    groups.get(r.task)!.push(r)
  }
  for (const t of rows) {
    const attempts = groups.get(t.id) || []
    lines.push('', t.title + ' — ' + statuses[t.status])
    if (attempts.length > 1) lines.push('Tekrar · ' + (attempts.length - 1))
    for (const r of attempts.reverse()) {
      lines.push(r.id + ' · ' + (r.result || 'Çalışıyor'))
      const proofs = s.all<{ criterion: string; proof: string }>(
        'SELECT criterion,proof FROM proofs WHERE run=?',
        r.id,
      )
      const recorded = new Set(proofs.map((p) => p.criterion + ' — ' + p.proof))
      for (const row of s.all<{ summary: string }>(
        "SELECT summary FROM activity WHERE run=? AND tool='Kabul'",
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
        lines.push(...criteria.map((c) => '✓ ' + c), 'Kanıt · ' + text)
      const files = s
        .all<{ files: string }>("SELECT files FROM activity WHERE run=? AND files!='[]'", r.id)
        .flatMap((a) => JSON.parse(a.files))
      if (files.length) lines.push('Dosyalar · ' + [...new Set(files)].join(', '))
    }
  }
  return lines.join('\n')
}
export function board(s: Store, root: Item) {
  const { byId, rows, links, done, eta, tokens, runs } = snapshot(s, root)
  const schedule = roadmap(s, root, Array.from(byId.values()))
  if (!rows.length) return schedule ? '<section class="pmboard">' + schedule + '</section>' : ''
  const title = (id: string) =>
    byId.has(id) ? button('locate', byId.get(id)!.title, 'quiet', id) : 'Arşiv'
  const counts = new Map<string, number>()
  for (const r of runs) counts.set(r.task, (counts.get(r.task) ?? 0) + 1)
  const retries = runs.length - counts.size
  const failed = runs.filter((r) => r.result === 'failed').length
  const reviews = rows.filter((t) => t.status === 'review')
  const focus = !reviews.length
    ? ''
    : '<div class="focus"><b>İnceleme merkezi · ' +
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
    ? '<details id="schedule"><summary>Çalışma zamanları · son 20 deneme</summary><p class="meta">' +
      new Date(from).toLocaleString('tr-TR') +
      ' — ' +
      new Date(until).toLocaleString('tr-TR') +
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
            ' sn</div>'
          )
        })
        .join('') +
      '</details>'
    : ''
  const lanes = [
    ['Sırada', 'pending'],
    ['Çalışıyor', 'running'],
    ['İnceleme', 'review'],
    ['Engellendi', 'blocked'],
    ['Başarısız', 'failed'],
    ['İptal', 'cancelled'],
    ['Bitti', 'done'],
  ]
  const columns = lanes
    .map(([label, ...keys]) => {
      const cards = rows.filter((t) => keys.includes(t.status))
      if (!cards.length) return ''
      return (
        '<div><b><span>' +
        label +
        '</span> · <span class="laneCount">' +
        cards.length +
        '</span></b>' +
        cards
          .map((t) =>
            button('locate', t.title, 'ticket ' + t.status, t.id).replace(
              '</button>',
              '<small>' +
                statuses[t.status] +
                ' · ' +
                (counts.get(t.id) ?? 0) +
                ' deneme</small></button>',
            ),
          )
          .join('') +
        '</div>'
      )
    })
    .join('')
  const timeline = runs
    .slice(0, 20)
    .map(
      (r) =>
        '<li><time>' +
        esc(new Date(r.started).toLocaleString('tr-TR')) +
        '</time> · ' +
        title(r.task) +
        ' · ' +
        (r.ended ? Math.ceil((r.ended - r.started) / 1000) + ' sn' : 'Açık') +
        '</li>',
    )
    .join('')
  const edges = links
    .map(
      (d) =>
        '<li aria-label="' +
        esc(byId.get(d.prerequisite)?.title ?? 'Arşiv') +
        ' → ' +
        esc(byId.get(d.task)?.title ?? 'Arşiv') +
        '">' +
        title(d.prerequisite) +
        ' → ' +
        title(d.task) +
        '</li>',
    )
    .join('')
  return (
    '<section class="pmboard"><h2>Görev panosu · ' +
    done +
    '/' +
    rows.length +
    '</h2><progress max="' +
    rows.length +
    '" value="' +
    done +
    '"></progress><p class="meta">' +
    [
      eta !== null && done < rows.length ? 'Tahmini kalan ' + eta + ' dk' : '',
      tokens ? tokens.toLocaleString('tr-TR') + ' bildirilen token' : '',
      retries ? retries + ' tekrar' : '',
      failed ? failed + ' başarısız deneme' : '',
    ]
      .filter(Boolean)
      .join(' · ') +
    '</p>' +
    focus +
    schedule +
    graph(rows, byId, links) +
    chart +
    '<input type="search" aria-label="Pano filtresi" placeholder="Görevleri filtrele…"><p class="noResults" role="status" hidden>Aramanızla eşleşen görev yok.</p><div class="lanes">' +
    columns +
    '</div><details id="timeline"><summary>Zaman çizelgesi</summary><ol>' +
    timeline +
    '</ol></details>' +
    (edges
      ? '<details id="edges"><summary>Bağımlılıklar</summary><ul>' + edges + '</ul></details>'
      : '') +
    '<nav>' +
    button('projects', 'Proje değiştir') +
    button('report', 'Raporu aç') +
    '</nav></section>'
  )
}
