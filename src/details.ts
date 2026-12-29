import { designMode, selected } from './design'
import { budget, setting } from './studio'
import { board } from './board'
import { summarize } from './review'
import { proof, criteria, evidenceText, acceptanceText } from './tasks'
import { Item, Store, statuses, tree } from './store'
import { button, esc, heading, icon } from './screen'
import { planText } from './planTool'
import type { Live } from './server'

const labels = new Map(
  Object.entries({
    fileChange: 'Dosya değişikliği',
    commandExecution: 'Komut',
    agentMessage: 'Codex yanıtı',
    userMessage: 'Görev iletildi',
    plan: 'Plan',
    completed: 'Tamamlandı',
    failed: 'Başarısız',
    declined: 'Reddedildi',
    inProgress: 'Çalışıyor',
    interrupted: 'Kesildi',
    cancelled: 'İptal edildi',
    update_plan: 'Plan güncellendi',
    apply_patch: 'Dosya değişikliği',
    Bash: 'Komut',
  }),
)
const stamp = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const clock = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
type EventRow = {
  agent: string | null
  tool: string
  call: string | null
  source: string
  started: number | null
  ended: number | null
  exitCode: number | null
  files: string
  summary: string
  result: string | null
}
const mark = (status: string) =>
  `<span class="mark ${status}">${icon(status === 'done' ? 'complete' : status === 'running' ? 'running' : status === 'pending' ? 'pending' : 'alert')}</span>`

function eventLine(e: EventRow, files: Map<string, string>) {
  const names = JSON.parse(e.files) as string[]
  names.forEach((name) => files.set(e.source + ' · ' + name, name))
  const error =
    ['failed', 'declined', 'Başarısız', 'Kesildi', 'interrupted'].includes(e.result ?? '') ||
    (e.exitCode != null && e.exitCode !== 0)
  const waiting = e.result === 'Bilinmiyor' || (!!e.call && !e.result && !e.ended)
  const label = labels.get(e.tool) ?? e.tool
  const result = e.result ? (labels.get(e.result) ?? e.result) : waiting ? 'Sonuç bekleniyor' : ''
  const duration =
    e.started != null && e.ended != null && e.ended > e.started ? e.ended - e.started + ' ms' : ''
  const metadata = [
    e.agent ? 'Alt ajan · ' + e.agent : '',
    result === 'Alındı' ? '' : result,
    duration,
    e.exitCode == null ? '' : 'çıkış ' + e.exitCode,
  ]
    .filter(Boolean)
    .join(' · ')
  let summary = e.tool === 'Kabul' ? acceptanceText(e.summary) : e.summary
  if (e.tool === 'update_plan' && summary) {
    try {
      summary = planText(JSON.parse(summary))
    } catch {
      summary = 'Plan okunamadı.'
    }
  }
  const detail = [summary.slice(0, 2000), ...names].filter(Boolean).join('\n')
  return `<li>${mark(error ? 'failed' : waiting ? 'running' : 'done')}<div class="event">
    <div class="event-top"><b title="${esc(e.tool)}">${esc(label)}</b><time>${clock.format(e.started ?? e.ended ?? 0)}</time></div>
    ${metadata ? `<div class="meta">${esc(metadata)}</div>` : ''}
    ${detail ? `<p>${esc(detail)}</p>` : ''}
    </div></li>`
}
function children(s: Store, i: Item) {
  const model = tree(s.list(i.project))
  const items = model.items.filter((x) => x.parent === i.id)
  const name = i.kind === 'project' ? 'Fazlar' : i.kind === 'phase' ? 'Sprintler' : 'Görevler'
  const stats = i.kind === 'sprint' ? summarize(s, i) : undefined
  const summary = stats
    ? [
        stats.blocked ? `${stats.blocked} engelli` : '',
        stats.tests ? `${stats.passed}/${stats.tests} test geçti` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  if (!items.length)
    return `<p class="empty">${i.kind === 'project' ? 'İlk fazı ekleyin veya planınızı içe aktarın.' : i.kind === 'phase' ? 'Bu faza bir sprint ekleyin.' : 'İlk görevi ekleyin.'}</p>`
  return `<section><div class="section-title"><h2>${name}</h2><span class="meta">${summary}</span></div>
    ${items
      .map((x) => {
        const progress = model.progress(x.id)
        const status =
          x.kind === 'task'
            ? x.status
            : progress.total && progress.total === progress.done
              ? 'done'
              : 'pending'
        return `<button class="child ${status}" data-action="details" data-target="${esc(x.id)}">${mark(status)}<span class="child-title">${esc(x.title)}</span><span class="child-state">${x.kind === 'task' ? statuses[x.status] : progress.done + '/' + progress.total}</span>${icon('next')}</button>`
      })
      .join('')}</section>`
}
export function details(
  s: Store,
  i: Item,
  live?: Live,
  focusedRun?: string,
  trusted = true,
  compact = false,
) {
  const head = heading(s, i, live, compact, trusted, focusedRun)
  if (compact)
    return (
      head +
      (i.kind === 'task' && live?.connected
        ? `<div class="snippet">${icon('terminal')}<div id="output" tabindex="0" aria-label="Canlı çıktı"></div></div>`
        : '')
    )
  const limits = i.kind === 'task' || i.kind === 'sprint' ? budget(s, i) : null
  const cp = setting(s, i.project, 'checkpoint')
  const branch = setting(s, i.id, 'branch')
  const design = setting(s, i.id, 'designBrief')
  const toolsBar = focusedRun
    ? ''
    : '<nav class="studio">' +
      button('navigator', 'Görev ara') +
      (trusted ? button('design', 'Tasarım · ' + designMode(s, i.project)) : '') +
      (trusted ? button('generate', 'AI planı üret') : '') +
      button('memory', 'Proje hafızası') +
      (limits
        ? button(
            'budget',
            limits.used.toLocaleString('tr') + ' / ' + (limits.limit || '∞') + ' token',
          )
        : '') +
      (trusted && i.kind === 'sprint' ? button('parallel', 'Paralel çalıştır') : '') +
      (!trusted
        ? ''
        : branch && setting(s, i.id, 'path')
          ? button('worktree', 'Görev dalını aç') +
            (i.status === 'done' && !setting(s, i.id, 'merged') ? button('merge', 'Birleştir') : '')
          : button('checkpoint', 'Git kontrol noktası')) +
      '</nav>' +
      (design
        ? '<details id="design"><summary>Onaylı tasarım</summary><pre>' +
          esc(design) +
          esc(
            setting(s, i.id, 'approvedAt')
              ? '\n' + setting(s, i.id, 'approvedAt') + '\n' + setting(s, i.id, 'sources')
              : '',
          ) +
          '</pre></details>'
        : '') +
      (trusted && i.kind === 'project'
        ? '<p class="meta">Planlama rehberleri · ' +
          (selected(s, i.project).join(' + ') || 'kapalı') +
          '</p>'
        : '') +
      (!trusted
        ? '<p class="meta restricted">Yerel planı düzenleyebilirsiniz. AI çalıştırma, test ve Git işlemleri için VS Code çalışma alanı güveni gerekir.</p>'
        : '') +
      (branch
        ? '<p class="meta">' +
          esc(branch) +
          ' · ' +
          (setting(s, i.id, 'merged')
            ? 'Birleştirildi'
            : 'Test ve commit için görev dalını açın.') +
          '</p>'
        : cp
          ? '<p class="meta">' + esc(cp) + '</p>'
          : '')
  if (i.kind !== 'task') {
    const tasks = s.list(i.project).filter((t) => t.parent === i.id && !t.archived)
    if (i.kind === 'project' && !tasks.length && !i.archived) {
      return (
        head +
        toolsBar +
        '<section class="onboarding"><h2>İlk planınızı oluşturun</h2><p>Faz ekleyerek başlayın veya mevcut Markdown planınızı içe aktarın.</p><ol><li><strong>Faz</strong><span>Projenin ana hedefi</span></li><li><strong>Sprint</strong><span>Bir çalışma dönemi</span></li><li><strong>Görev</strong><span>Test ve kabul kriterleri</span></li></ol></section>'
      )
    }
    const summary =
      i.kind === 'sprint' && tasks.length && tasks.every((t) => t.status === 'done')
        ? button('report', 'Sprint raporu')
        : ''
    return (
      head +
      toolsBar +
      summary +
      '<div class="workspace"><aside>' +
      children(s, i) +
      '</aside>' +
      board(s, i) +
      '</div>'
    )
  }
  const runs = s.all<{
    id: string
    session: string | null
    started: number
    result: string | null
    source: string
  }>(
    'SELECT * FROM runs WHERE task=? AND (? IS NULL OR id=?) ORDER BY started DESC,rowid DESC LIMIT 20',
    i.id,
    focusedRun ?? null,
    focusedRun ?? null,
  )
  const files = new Map<string, string>()
  const history = runs
    .map((r, n) => {
      const events = s.all<EventRow>(
        'SELECT * FROM (SELECT rowid AS seq,* FROM activity WHERE run=? ORDER BY coalesce(started,ended) DESC,rowid DESC LIMIT 200) ORDER BY coalesce(started,ended),seq',
        r.id,
      )
      const audit = setting(s, i.id, 'audit:' + r.id)
      const lines = events.map((e) => eventLine(e, files)).join('')
      const status = r.result ? (statuses[r.result as keyof typeof statuses] ?? r.result) : ''
      return `<details class="run" id="run-${esc(r.id)}" ${n ? '' : 'open'}>
      <summary title="Deneme ${esc(r.id)}">${icon('next')}<time>${stamp.format(r.started)}</time>
      <span class="source">${esc(r.source)}</span>
      ${status ? `<span class="outcome">${esc(status)}</span>` : ''}</summary>
      ${audit ? '<p class="meta">Görsel kabul · ' + esc(audit) + '</p>' : ''}
      ${lines ? `<ol>${lines}</ol>` : '<p class="empty">Henüz işlem yok.</p>'}</details>`
    })
    .join('')
  const output = !focusedRun && live && live.runId === runs[0]?.id && (live.connected || live.text)
  const checks = criteria(i),
    proofs = proof(s, i, focusedRun)
  const verified = checks.filter((c) => Object.hasOwn(proofs, c)).length
  const shared =
    checks.length > 1 &&
    verified === checks.length &&
    checks.every((c) => evidenceText(c, proofs[c]) === evidenceText(checks[0], proofs[checks[0]]))
      ? evidenceText(checks[0], proofs[checks[0]])
      : ''
  const list = checks
    .map((c) => {
      const ok = Object.hasOwn(proofs, c)
      return `<li>${mark(ok ? 'done' : 'pending')}<div><span class="sr">${ok ? 'Doğrulandı' : 'Bekliyor'} </span>${esc(c)}${ok && !shared ? `<p class="meta">${esc(evidenceText(c, proofs[c]))}</p>` : ''}</div></li>`
    })
    .join('')
  const outputBlock = output
    ? `<section class="console"><h2>${icon('terminal')}${live.connected ? 'Canlı çıktı' : 'Son çıktı'}</h2>
    <pre id="output" tabindex="0" aria-label="Codex çıktısı"></pre></section>`
    : ''
  const suggested =
    i.status === 'review'
      ? s.all<{ name: string; duration: number }>(
          'SELECT name,duration FROM checks WHERE passed=1 AND run=?',
          runs[0]?.id ?? '',
        )
      : []
  const proposal = suggested.length
    ? '<section><h2>Kabul önerisi</h2>' +
      suggested.map((x) => '<p>' + esc(x.name) + ' geçti · ' + x.duration + ' ms</p>').join('') +
      '</section>'
    : ''
  const criteriaBlock = checks.length
    ? `<section><h2>Kabul kriterleri <span class="fraction">${verified}/${checks.length}</span></h2><ul>${list}</ul>${shared ? `<p class="meta">Ortak kanıt · ${esc(shared)}</p>` : ''}</section>`
    : !focusedRun
      ? `<section>${button('edit', 'Kabul kriteri ekle', 'quiet')}</section>`
      : ''
  const historyBlock = history
    ? `<section><div class="section-title"><h2>Çalışma geçmişi</h2>${button('history', 'Geçmişte ara', 'icon-only quiet')}</div>${history}</section>`
    : ''
  const fileBlock = files.size
    ? `<section><h2>Dosyalar <span class="fraction">${files.size}</span></h2>
    ${Array.from(files, ([full, name]) => `<div class="file" title="${esc(full)}">${icon('file')}<code>${esc(name)}</code><span class="source">${esc(full.slice(0, full.indexOf(' · ')))}</span></div>`).join('')}</section>`
    : ''
  const connections = !trusted
    ? ''
    : `<details class="links" id="connections"><summary>${icon('links')}Bağlantılar${icon('next')}</summary>
    <p class="meta">Görev kimliği <code>${esc(i.id)}</code></p>
    <nav aria-label="Bağlantılar">${button('assign', 'Oturum ve tur bağla')}${button('bind', 'Sohbete bağla')}${button('diagnose', 'Bağlantıyı denetle')}</nav></details>`
  const tools = focusedRun
    ? ''
    : '<div class="pmtools">' +
      (trusted && runs.some((r) => r.session)
        ? button('openThread', 'Resmi Codex sohbetini aç')
        : '') +
      (trusted && runs.length ? button('conversation', 'Sohbet geçmişi') : '') +
      (trusted && i.status === 'failed' ? button('repair', 'Düzelt ve test et') : '') +
      button('projects', 'Projeler') +
      '</div>'
  const commands = output
    ? '<details id="commands" hidden><summary>Komut çıktısı</summary><pre id="terminal"></pre></details>'
    : ''
  return (
    head +
    toolsBar +
    tools +
    '<div class="reviewGrid"><div>' +
    commands +
    outputBlock +
    proposal +
    criteriaBlock +
    fileBlock +
    '</div><div>' +
    historyBlock +
    connections +
    '</div></div>'
  )
}
