import { designMode, selected } from './design'
import { budget, setting } from './studio'
import { board } from './board'
import { summarize, evidenceLinks } from './review'
import { active, proof, criteria, evidenceText, acceptanceText } from './tasks'
import { key, activityLabel, Item, Store, statuses, tree } from './store'
import { button, esc, heading, icon } from './screen'
import { planText } from './planTool'
import { tr } from './i18n'
import { regional } from './i18n/locale'
import { metric } from './usage'
import type { Live } from './server'

const labels = new Map(
  Object.entries({
    fileChange: 'File change',
    commandExecution: 'Command',
    agentMessage: 'Codex response',
    userMessage: 'Task sent',
    plan: 'Plan',
    completed: 'Complete',
    failed: 'Failed',
    declined: 'Declined',
    inProgress: 'In progress',
    interrupted: 'Interrupted',
    cancelled: 'Canceled',
    update_plan: 'Plan update',
    apply_patch: 'File change',
    Bash: 'Command',
  }),
)
const dates = (options: Intl.DateTimeFormatOptions) => {
  const formats = new Map<string, Intl.DateTimeFormat>()
  return () => {
    const code = regional()
    if (!formats.has(code)) formats.set(code, new Intl.DateTimeFormat(code, options))
    return formats.get(code)!
  }
}
const stamp = dates({
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const clock = dates({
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
  e = {
    ...e,
    source: activityLabel(e.source),
    tool: activityLabel(e.tool),
    result: e.result && activityLabel(e.result),
  }
  const names = JSON.parse(e.files) as string[]
  names.forEach((name) => files.set(e.source + ' · ' + name, name))
  const error =
    ['failed', 'declined', 'Failed', 'Interrupted', 'interrupted'].includes(e.result ?? '') ||
    (e.exitCode != null && e.exitCode !== 0)
  const waiting = e.result === 'Unknown' || (!!e.call && !e.result && !e.ended)
  const label = labels.get(e.tool) ?? e.tool
  const result = e.result ? (labels.get(e.result) ?? e.result) : waiting ? 'Waiting for result' : ''
  const duration =
    e.started != null && e.ended != null && e.ended > e.started ? metric(e.ended - e.started) + ' ms' : ''
  const metadata = [
    e.agent ? 'Subagent · ' + e.agent : '',
    result === 'Received' ? '' : tr(result),
    duration,
    e.exitCode == null ? '' : 'exit code ' + e.exitCode,
  ]
    .filter(Boolean)
    .join(' · ')
  let summary = e.tool === 'Acceptance' ? acceptanceText(e.summary) : e.summary
  if (e.tool === 'update_plan' && summary) {
    try {
      summary = planText(JSON.parse(summary))
    } catch {
      summary = 'Cannot read the plan.'
    }
  }
  const detail = [summary.slice(0, 2000), ...names].filter(Boolean).join('\n')
  return `<li>${mark(error ? 'failed' : waiting ? 'running' : 'done')}<div class="event">
    <div class="event-top"><b title="${esc(e.tool)}">${esc(tr(label))}</b><time>${clock().format(e.started ?? e.ended ?? 0)}</time></div>
    ${metadata ? `<div class="meta">${esc(metadata)}</div>` : ''}
    ${detail ? `<p>${esc(detail)}</p>` : ''}
    </div></li>`
}
function children(s: Store, i: Item) {
  const model = tree(s.list(i.project))
  const items = model.items.filter((x) => x.parent === i.id)
  const name = i.kind === 'project' ? 'Phases' : i.kind === 'phase' ? 'Sprints' : 'Tasks'
  const stats = i.kind === 'sprint' ? summarize(s, i) : undefined
  const summary = stats
    ? [
        stats.blocked ? `${stats.blocked} blocked` : '',
        stats.tests ? `${stats.passed}/${stats.tests} tests passed` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  if (!items.length)
    return `<p class="empty">${i.kind === 'project' ? 'Add a phase or import a plan.' : i.kind === 'phase' ? 'Add a sprint to this phase.' : 'Add the first task.'}</p>`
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
// A chat can start a task without changing the selection in the editor.
export function activityItem(s: Store, item: Item) {
  if (item.archived || (item.kind === 'task' && item.status !== 'done')) return item
  const running = tree(s.list(item.project)).items.filter(
    (t) => t.kind === 'task' && t.status === 'running',
  )
  if (running.length !== 1 || running[0].parent === item.id) return item
  return active(s, running[0])?.source === 'MCP' ? running[0] : item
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
        ? `<div class="snippet">${icon('terminal')}<div id="output" tabindex="0" aria-label="Live output"></div></div>`
        : '')
    )
  const limits = i.kind === 'task' || i.kind === 'sprint' ? budget(s, i) : null
  const cp = setting(s, i.project, 'checkpoint')
  const branch = setting(s, i.id, 'branch')
  const design = setting(s, i.id, 'designBrief')
  const toolsBar = focusedRun
    ? ''
    : '<details id="tools"><summary>Project tools</summary><nav class="studio">' +
      button('navigator', 'Find task') +
      (trusted ? button('design', 'Design · ' + designMode(s, i.project)) : '') +
      (trusted ? button('generate', 'Generate plan') : '') +
      button('memory', 'Project memory') +
      (limits
        ? button(
            'budget',
            metric(limits.used) + ' / ' + (limits.limit ? metric(limits.limit) : '∞') + ' ' + tr('tokens'),
          )
        : '') +
      (trusted && i.kind === 'sprint' ? button('parallel', 'Run in parallel') : '') +
      (!trusted
        ? ''
        : branch && setting(s, i.id, 'path')
          ? button('worktree', 'Open task branch') +
            (i.status === 'done' && !setting(s, i.id, 'merged') ? button('merge', 'Merge') : '')
          : button('checkpoint', 'Git checkpoint')) +
      '</nav></details>' +
      (limits?.limit
        ? `<div class="meter">Token budget <progress aria-label="Token budget" value="${Number(limits.used)}" max="${Number(limits.limit)}"></progress></div>`
        : '') +
      (design
        ? '<details id="design"><summary>Approved design</summary><pre>' +
          esc(design) +
          esc(
            setting(s, i.id, 'approvedAt')
              ? '\n' + setting(s, i.id, 'approvedAt') + '\n' + setting(s, i.id, 'sources')
              : '',
          ) +
          '</pre></details>'
        : '') +
      (trusted && i.kind === 'project'
        ? '<p class="meta">Planning guides · ' +
          (selected(s, i.project).join(' + ') || 'off') +
          '</p>'
        : '') +
      (!trusted
        ? '<p class="meta restricted">You can edit the local plan. AI, tests, and Git require a trusted workspace.</p>'
        : '') +
      (branch
        ? '<p class="meta">' +
          esc(branch) +
          ' · ' +
          (setting(s, i.id, 'merged') ? 'Merged' : 'Open the task branch to test and commit.') +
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
        '<section class="onboarding"><h2>Make your first plan</h2><p>Add a phase or import a Markdown plan.</p><ol><li><strong>Phase</strong><span>Main project objective</span></li><li><strong>Sprint</strong><span>Work period</span></li><li><strong>Task</strong><span>Tests and acceptance criteria</span></li></ol></section>'
      )
    }
    const summary =
      i.kind === 'sprint' && tasks.length && tasks.every((t) => t.status === 'done')
        ? button('report', 'Sprint report')
        : ''
    return (
      head +
      toolsBar +
      summary +
      (i.kind === 'sprint'
        ? '<div class="sprint">'
        : '<div class="workspace"><aside>' + children(s, i) + '</aside>') +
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
      return `<details class="run" id="run-${esc(r.id)}" ${n ? '' : 'open'}> <summary title="Run ${esc(r.id)}">${icon('next')}<time>${stamp().format(r.started)}</time>
      <span class="source">${esc(activityLabel(r.source))}</span>
      ${status ? `<span class="outcome">${esc(status)}</span>` : ''}</summary>
      ${audit ? '<p class="meta">Design approval · ' + esc(audit) + '</p>' : ''}
      ${lines ? `<ol>${lines}</ol>` : '<p class="empty">No activity yet.</p>'}</details>`
    })
    .join('')
  const output = !focusedRun && live && live.runId === runs[0]?.id && (live.connected || live.text)
  const links = evidenceLinks(s, i, focusedRun ?? runs[0]?.id)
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
    .map((c, index) => {
      const ok = Object.hasOwn(proofs, c)
      const linked = links.filter((row) => row.criterion === key(i.id, c))
      const sources = linked.map((row) =>
        [
          row.state,
          row.command,
          ...row.inputs.map((x) =>
            x.currentPath && x.currentPath !== x.path ? x.path + ' → ' + x.currentPath : x.path,
          ),
          row.outdated ? 'Run the test again.' : '',
          row.command ? 'Exit ' + (row.exitCode ?? 'unknown') + ' · ' + row.duration + ' ms' : '',
          'Run ' + row.run.slice(0, 8),
          'Digest ' + row.digest.slice(0, 12),
        ]
          .filter(Boolean)
          .join(' · '),
      )
      if (ok && !linked.some((row) => row.origin === 'Approval')) sources.push('Reported')
      const trace = sources.map((x) => '<p class="meta">' + esc(x) + '</p>').join('')
      return `<li>${mark(ok ? 'done' : 'pending')}<div><span class="sr">${ok ? 'Verified' : 'Pending'} </span>${esc(c)}${trace}${ok && !shared ? `<details id="evidence-${index}"><summary>Evidence</summary><p class="meta">${esc(evidenceText(c, proofs[c]))}</p></details>` : ''}</div></li>`
    })
    .join('')
  const outputBlock = output
    ? `<section class="console"><h2>${icon('terminal')}${live.connected ? 'Live output' : 'Last output'}</h2> <pre id="output" tabindex="0" aria-label="Codex output"></pre></section>`
    : ''
  const suggested =
    i.status === 'review'
      ? s.all<{ name: string; duration: number }>(
          'SELECT name,duration FROM checks WHERE passed=1 AND run=?',
          runs[0]?.id ?? '',
        )
      : []
  const proposal = suggested.length
    ? '<section><h2>Review recommendation</h2>' +
      suggested.map((x) => '<p>' + esc(x.name) + ' passed · ' + x.duration + ' ms</p>').join('') +
      '</section>'
    : ''
  const changePreview =
    trusted && !focusedRun && live?.diff && live.runId === runs[0]?.id
      ? `<section class="changes"><h2>Changes</h2><pre tabindex="0">${live.diff
          .slice(0, 6000)
          .split('\n')
          .slice(0, 32)
          .map(
            (line) =>
              '<span class="' +
              (line.startsWith('+') ? 'plus' : line.startsWith('-') ? 'minus' : 'context') +
              '">' +
              esc(line) +
              '</span>',
          )
          .join('\n')}</pre>${button('diff', 'Show changes')}</section>`
      : ''
  const criteriaBlock = checks.length
    ? `<section><h2>Acceptance criteria <span class="fraction">${verified}/${checks.length}</span></h2><ul>${list}</ul>${shared ? `<p class="meta">Shared evidence · ${esc(shared)}</p>` : ''}</section>`
    : !focusedRun
      ? `<section>${button('edit', 'Add acceptance criteria', 'quiet')}</section>`
      : ''
  const historyBlock = history
    ? `<section><div class="section-title"><h2>Run history</h2>${button('history', 'Search history', 'icon-only quiet')}</div>${history}</section>`
    : ''
  const fileBlock = files.size
    ? `<section><h2>Files <span class="fraction">${files.size}</span></h2>
    ${Array.from(files, ([full, name]) => `<div class="file" title="${esc(full)}">${icon('file')}<code>${esc(name)}</code><span class="source">${esc(full.slice(0, full.indexOf(' · ')))}</span></div>`).join('')}</section>`
    : ''
  const connections = !trusted
    ? ''
    : `<details class="links" id="connections"><summary>${icon('links')}Links${icon('next')}</summary> <p class="meta">Task ID <code>${esc(i.id)}</code></p> <nav aria-label="Links">${button('assign', 'Link session and turn')}${button('bind', 'Link to chat')}${button('diagnose', 'Check connection')}</nav></details>`
  const tools = focusedRun
    ? ''
    : '<div class="pmtools">' +
      (trusted && runs.some((r) => r.session)
        ? button('openThread', 'Open official Codex chat')
        : '') +
      (trusted && runs.length ? button('conversation', 'Chat history') : '') +
      (trusted && i.status === 'failed' ? button('repair', 'Correct errors and test') : '') +
      button('projects', 'Projects') +
      '</div>'
  const commands = output
    ? '<details id="commands" hidden><summary>Command output</summary><pre id="terminal"></pre></details>'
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
    changePreview +
    fileBlock +
    '</div><div>' +
    historyBlock +
    connections +
    '</div></div>'
  )
}
