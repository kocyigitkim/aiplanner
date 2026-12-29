import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Item, Store, statuses, tree } from './store'
import { active } from './tasks'
import { queue } from './queue'
import { stepProgress } from './planTool'
import type { Step } from './activity'
import type { Live } from './server'

export const esc = (s: unknown) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const asset = (name: string) => readFileSync(join(__dirname, '../media', name), 'utf8')
const css = asset('screen.css'),
  script = asset('screen.js')
export function documentHtml(compact: boolean) {
  const nonce = randomBytes(18).toString('base64')
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Codex Plan Manager</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">${css}</style></head><body class="${compact ? 'compact' : 'full'}"><main></main><script nonce="${nonce}">${script}</script></body></html>`
}
const paths: Record<string, string> = {
  navigator: 'M14 14l4 4M15 9A6 6 0 1 1 3 9a6 6 0 0 1 12 0',
  generate: 'M8 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM16 2v5m-2.5-2.5h5',
  memory: 'M4 3h12v14H4ZM7 3v14M10 7h3m-3 3h3',
  checkpoint:
    'M5 6v8m0-8a2 2 0 1 0 0-4 2 2 0 1 0 0 4Zm0 8a2 2 0 1 0 0 4 2 2 0 1 0 0-4Zm0 0q10 0 10-8m0 0a2 2 0 1 0 0-4 2 2 0 1 0 0 4Z',
  diff: 'M4 2h9v12H4ZM8 17h8V6M6 6h5M6 10h5M8.5 7.5v5',
  reconnect: 'M16 8a6 6 0 1 0 0 5M16 3v5h-5',
  develop: 'M6 3.5 16 10 6 16.5Z',
  queue: 'M3 4l9 6-9 6zM15 4v12',
  resume: 'M6 3.5 16 10 6 16.5Z',
  pause: 'M6 4v12M14 4v12',
  interrupt: 'M5 5h10v10H5z',
  steer: 'm3 9 14-6-6 14-2-6-6-2Zm6 2 8-8',
  test: 'M7 3h6M8 3v5l-5 8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1l-5-8V3M6 12h8',
  chat: 'M5 3h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2Z',
  complete: 'm4 10 4 4 8-9',
  add: 'M10 3v14M3 10h14',
  edit: 'M4 12 14 2l4 4L8 16l-5 1zM11 5l4 4',
  import: 'M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4',
  details: 'M4 16 16 4M6 4h10v10',
  next: 'm8 5 5 5-5 5',
  folder: 'M2 5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z',
  file: 'M4 2h8l4 4v12H4ZM11 2v5h5',
  terminal: 'm3 5 5 5-5 5m7 0h7',
  history: 'M9 3a6 6 0 1 0 .01 12A6 6 0 0 0 9 3Zm4.5 10.5L18 18',
  running: 'M10 3a7 7 0 1 0 7 7',
  pending: 'M10 3a7 7 0 1 1-.01 0',
  alert: 'M10 5v6m0 4v.1',
  links: 'M8 12l4-4m-2-2 2-2a3 3 0 1 1 4 4l-2 2m-4 4-2 2a3 3 0 1 1-4-4l2-2',
}
export const icon = (name: string) =>
  Object.hasOwn(paths, name)
    ? `<svg class="icon glyph-${name}" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
    : ''
export const button = (name: string, label: string, kind = '', id = '') =>
  `<button class="${kind}" data-action="${name}" data-target="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(name)}<span>${esc(label)}</span></button>`

function savedSteps(s: Store, task: Item, focusedRun?: string) {
  const row = s.all<{ summary: string }>(
    `SELECT summary FROM activity WHERE run=(
    SELECT id FROM runs WHERE task=? AND (? IS NULL OR id=?) ORDER BY started DESC,rowid DESC LIMIT 1
  ) AND tool='update_plan' AND summary!='' AND ((source IN ('App Server','MCP') AND result='completed') OR (source='Hook' AND ended IS NOT NULL AND coalesce(result,'')!='failed'))
    ORDER BY ended DESC,rowid DESC LIMIT 1`,
    task.id,
    focusedRun ?? null,
    focusedRun ?? null,
  )[0]
  if (!row) return
  try {
    return stepProgress(JSON.parse(row.summary) as Step[])
  } catch {
    return
  }
}

function dial(done: number, total: number, task: boolean, steps = false, current = 0) {
  if (!total) return ''
  const percent = Math.round((100 * done) / total)
  const label = steps
    ? `Görev planı · ${done}/${total} adım tamamlandı`
    : `${task ? 'Sprintte ' : ''}${total} görevden ${done} tanesi tamamlandı`
  const value = !done && current ? `${current}/${total}` : '%' + percent
  const ticks = Array.from(
    { length: 40 },
    (_, n) => `<path d="M40 1v${n % 5 === 0 ? 4 : 2}" transform="rotate(${n * 9} 40 40)"/>`,
  ).join('')
  return `<div class="dial" role="progressbar" aria-label="${label}" title="${label}" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${total}">
  <svg viewBox="0 0 80 80" aria-hidden="true" fill="none">
    <defs><linearGradient id="sweep" x1="0" y1="0" x2="1" y2="1"><stop stop-color="var(--iris)"/><stop offset=".5" stop-color="var(--sky)"/><stop offset="1" stop-color="var(--mint)"/></linearGradient></defs>
    <g class="ticks" stroke="currentColor">${ticks}</g>
    <g stroke-width="6" transform="rotate(-90 40 40)">
      <circle cx="40" cy="40" r="30" stroke="var(--track)"/>
      ${done ? `<circle class="trace" cx="40" cy="40" r="30" stroke="url(#sweep)" pathLength="100" stroke-dasharray="${(done * 100) / total} 100" stroke-linecap="round"/>` : ''}
    </g></svg><b>${value}</b></div>`
}
export function heading(
  s: Store,
  i: Item,
  live?: Live,
  compact = false,
  trusted = true,
  focusedRun?: string,
) {
  const history = !!focusedRun
  const rows = s.list(i.project),
    model = tree(rows)
  const task = i.kind === 'task',
    { done, total } = model.progress(task ? i.parent! : i.id)
  const run = task ? active(s, i) : undefined
  const connected = !!run && live?.connected && live.runId === run.id
  const app = run?.source === 'App Server'
  const waiting = connected && live.pendingApprovals > 0
  const target = task
    ? i
    : i.kind === 'sprint'
      ? model.items.find((t) => t.parent === i.id && t.status === 'running')
      : undefined
  const targetRun = task ? run : target && active(s, target)
  const steps =
    !target || (!history && ['pending', 'done'].includes(target.status))
      ? undefined
      : !history && live && live.runId === targetRun?.id && live.plan.length
        ? stepProgress(live.plan)
        : savedSteps(s, target, focusedRun)
  const current = targetRun && !history ? steps?.current : 0
  const visible = model.items.some((x) => x.id === i.id)
  const q = i.kind === 'sprint' ? queue(s, i) : undefined
  const status = history
    ? 'Geçmiş'
    : !visible
      ? 'Arşiv'
      : !trusted
        ? 'Kısıtlı mod'
        : waiting
          ? 'İzin bekleniyor'
          : connected
            ? 'Codex canlı'
            : app
              ? live?.connecting
                ? 'Bağlanıyor'
                : 'Bağlantı kesildi'
              : task
                ? statuses[i.status]
                : q
                  ? {
                      running: 'Kuyruk etkin',
                      paused: 'Duraklatıldı',
                      done: 'Kuyruk bitti',
                      cancelled: 'İptal edildi',
                    }[q.state]
                  : ''
  const activeRun = connected && !waiting && trusted && visible && !history
  const signal = activeRun
    ? '<i class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></i>'
    : ''
  const tone = activeRun
    ? 'live'
    : history || !visible
      ? ''
      : !trusted || app
        ? 'review'
        : task
          ? i.status
          : ''
  const badge = status
    ? `<span class="status ${tone}" role="status">${signal}${esc(status)}</span>`
    : ''
  const trail: string[] = []
  for (let p = i.parent; p;) {
    const a = s.get(i.project, p)
    trail.unshift(a.title)
    p = a.parent
  }
  const crumb =
    !compact && trail.length
      ? `<div class="crumb">${icon('folder')}${trail.map((x) => `<span>${esc(x)}</span>`).join(icon('next'))}</div>`
      : ''
  const intro = compact || !i.description.trim() ? '' : `<p>${esc(i.description)}</p>`
  const count = steps
    ? `<span class="count"><strong>${!steps.done && current ? current + '. adım çalışıyor' : steps.done + '/' + steps.total + ' adım tamamlandı'}</strong> · Sprint ${done}/${total}</span>`
    : !task && total
      ? `<span class="count">${done}/${total} görev tamamlandı</span>`
      : ''
  const gauge = steps
    ? dial(steps.done, steps.total, false, true, current)
    : (app || run?.source === 'MCP') && !history
      ? ''
      : dial(done, total, task)
  let actions = ''
  if (history) actions = button('details', 'Güncel göreve dön', 'primary')
  else if (!visible) actions = button('archives', 'Arşivi göster')
  else if (!trusted && i.kind === 'task')
    actions = compact ? '' : button('edit', 'Düzenle', 'primary')
  else if (i.kind === 'task') {
    if (app)
      actions = connected
        ? button('steer', 'Yönlendir', 'primary') + button('interrupt', 'Durdur', 'danger')
        : live?.connecting
          ? ''
          : button('reconnect', 'Yeniden bağlan', 'primary')
    else if (!run && i.status !== 'review')
      actions =
        i.status === 'done'
          ? button('develop', 'App Server ile yeniden çalıştır')
          : button('native', 'Resmi Codex sohbetinde çalış', 'primary')
    else if (run?.source !== 'MCP') actions = button('complete', 'Kanıtla tamamla', 'primary')
    if (!compact) {
      if (!app && i.status !== 'done') actions += button('edit', 'Düzenle')
      if (run || i.status === 'review') actions += button('test', 'Test çalıştır')
      if (live?.diff) actions += button('diff', 'Farkı gör')
      if (!run && i.status !== 'done' && i.status !== 'review')
        actions += button('claude', 'Claude Code ile çalıştır')
      if (!run && i.status !== 'done') actions += button('develop', 'App Server ile çalıştır')
    }
  } else {
    actions = button(
      'add',
      { project: 'Faz ekle', phase: 'Sprint ekle', sprint: 'Görev ekle' }[i.kind],
      'primary',
    )
    if (i.kind === 'project') actions += button('import', 'İçe aktar')
    if (trusted && i.kind === 'sprint' && total > done)
      actions +=
        q?.state === 'running'
          ? button('pause', 'Duraklat')
          : q?.state === 'paused'
            ? button('resume', 'Sürdür')
            : button('queue', 'Sprinti otomatik çalıştır')
  }
  if (compact) actions += button('details', 'Ayrıntıları aç', 'icon-only')
  else if (!history && trusted) actions += button('chat', 'Codex’i aç', 'chat-action')
  return `<header><div class="hero"><div class="title">
    ${crumb || badge ? `<div class="mast">${crumb}${badge}</div>` : ''}
    <h1>${esc(i.title)}</h1>${count}${intro}
  </div>${gauge}</div>
  <nav aria-label="İşlemler">${actions}</nav></header>`
}

export function designPreview(
  previous: string,
  brief: string,
  components: { type: string; label: string }[],
) {
  const nonce = randomBytes(18).toString('base64')
  const render = components
    .map(({ type, label }) => {
      const text = esc(label)
      switch (type) {
        case 'heading':
          return '<h2>' + text + '</h2>'
        case 'button':
          return '<button disabled>' + text + '</button>'
        case 'ticket':
          return '<button class="ticket pending" disabled>' + text + '</button>'
        case 'label':
          return '<p>' + text + '</p>'
        default:
          throw Error('Bilinmeyen bileşen.')
      }
    })
    .join('')
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'"><style nonce="${nonce}">${css} pre{white-space:pre-wrap;overflow-wrap:anywhere}#narrow:checked~section{max-width:320px}</style></head><body><main><h1>Tasarım karşılaştırması</h1><p>Kapatınca plan önizlemesine dönersiniz.</p><input type="checkbox" id="narrow"><label for="narrow">320 px</label><section><details open><summary>Mevcut</summary><pre>${esc(previous)}</pre></details><h2>Öneri</h2>${render}<pre>${esc(brief)}</pre></section></main></body></html>`
}
