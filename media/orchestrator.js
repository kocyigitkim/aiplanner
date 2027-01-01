const checkLabel = (name) => (name.startsWith('node --test ') ? name : 'npm run ' + name)
const api = acquireVsCodeApi(),
  app = document.getElementById('app')
let data,
  tab = 'Overview',
  selected = '',
  filter = '',
  offset = 0
const send = (action, extra = {}) => api.postMessage({ action, run: data?.x?.id, ...extra })
const node = (tag, parent, text = '', cls = '') => {
  const el = document.createElement(tag)
  if (parent) parent.append(el)
  el.textContent = (tag === 'h2' && cls !== 'user-title') || parent?.classList?.contains('welcome') || parent?.classList?.contains('policy')
    ? textFor(text) : text
  if (tag === 'h2' || tag === 'summary') el.dataset.original = text
  el.className = cls
  return el
}
const textFor = (key, args) => window.pmI18n?.text(key, args) ??
  key.replace(/\{(\w+)\}/g, (token, name) => args && Object.hasOwn(args, name) ? String(args[name]) : token)
const viewKeys = ['Overview', 'Execution', 'Agents', 'Reviews', 'Tests', 'Usage', 'History']
function button(parent, text, fn, cls = '') {
  const el = node('button', parent, cls === 'file' ? text : textFor(text), cls)
  el.dataset.control = cls === 'reviewLink' ? 'Review tasks' : text
  el.onclick = fn
  return el
}
function activityText(value = '') {
  const labels = {
    userMessage: 'Task instructions received.',
    commandExecution: 'Run a command.',
    fileChange: 'Update a file.',
    agentMessage: 'Agent response received.',
    mcpToolCall: 'Call an MCP tool.',
    dynamicToolCall: 'Call a tool.',
    reasoning: 'Analyze the task.',
    plan: 'Update the plan.',
  }
  const part = value.split(' · ').at(-1)
  if (Object.hasOwn(labels, part)) return value.slice(0, -part.length) + labels[part]
  return value.replace(/(^| · )Run npm run /, '$1Check with npm run ')
}

function log(parent, x) {
  const section = node('section', parent),
    bar = node('div', section, '', 'line logbar')
  node('h2', bar, 'Live activity')
  const input = node('input', bar)
  input.placeholder = textFor('Filter activity')
  input.setAttribute('aria-label', input.placeholder)
  input.value = filter
  button(bar, 'Clear view', () => {
    offset = x.eventCount ?? x.events.length
    show()
  })
  const list = node('div', section, '', 'logs')
  const show = () => {
    list.replaceChildren()
    for (const line of x.events
      .slice(Math.max(0, offset - ((x.eventCount ?? x.events.length) - x.events.length)))
      .reverse()
      .map(activityText)
      .filter((v) => v.toLowerCase().includes(filter.toLowerCase()))) {
      const row = node('div', list)
      if (/^\d{2}:\d{2}:\d{2}  /.test(line)) node('time', row, line.slice(0, 8))
      const message = line.replace(/^\d{2}:\d{2}:\d{2}  /, '')
      const notice = ['Review pending decisions, approvals and prerequisites.', 'Paused. Active tasks can finish.', 'Resumed.']
      node('span', row, notice.includes(message) ? textFor(message) : message)
    }
  }
  input.oninput = () => {
    filter = input.value
    show()
  }
  show()
}
window.addEventListener('message', (e) => {
  if (e.data.kind === 'checks' && data?.x && data.x.id === e.data.id) {
    data.live = e.data.live
    showLive()
    return
  }
  if (e.data.kind !== 'snapshot') return
  if (data?.x?.id !== e.data.x?.id) {
    tab = 'Overview'
    offset = 0
    selected = ''
  }
  const oldPercent = data?.progress?.percent
  const previous = data?.x
  data = e.data
  const x = data.x
  const same = previous && x && x.id === previous.id
  const change =
    same &&
    (leadJob(previous)?.id !== leadJob(x)?.id ||
      previous.phase !== x.phase ||
      leadJob(previous)?.status !== leadJob(x)?.status)
  const event =
    same && (previous.eventCount !== x.eventCount || previous.events.at(-1) !== x.events.at(-1))
  const moved = same && oldPercent !== data.progress.percent
  render(moved ? '' : change ? 'task' : event ? 'event' : '', same)
  if (moved) {
    const fill = app.querySelector('.fill')
    fill.style.setProperty('--start', oldPercent + '%')
    fill.classList.add('advance')
  }
})
function leadJob(x) {
  for (const status of ['running', 'review', 'merge', 'blocked', 'failed', 'pending']) {
    const job = x.jobs.find((j) => j.status === status)
    if (job) return job
  }
}
function summary(root, x) {
  const { done, total, percent } = data.progress
  const lead = leadJob(x)
  const status = x.ended ? x.phase.toLowerCase() : lead?.status || x.phase.toLowerCase()
  const band = node('div', root, '', 'runSummary')
  const line = node('div', band, '', 'line headline')
  const mark = node('span', line, '', 'marker ' + status)
  mark.setAttribute('aria-hidden', 'true')
  const info = node('div', line, '', 'subject')
  const title = x.ended
    ? x.phase === 'Complete'
      ? 'Run complete'
      : 'Run stopped'
    : lead?.title || (total ? 'Final checks' : 'No tasks')
  node('h2', info, title, !x.ended && lead?.title ? 'user-title' : '')
  const label = {
    review: 'Review required',
    merge: 'Merge required',
    failed: 'Task failed',
    blocked: 'Task blocked',
    pending: 'Pending',
  }
  node(
    'div',
    info,
    x.ended
      ? data.title
      : (label[status] && textFor(label[status])) ||
          [
            lead?.agent || x.provider,
            lead?.recovery?.active?.role || activityText(lead?.events?.at(-1)),
          ]
            .filter(Boolean)
            .join('  /  '),
    'muted',
  )
  const reviews = x.jobs.filter((j) => j.status === 'review').length
  if (reviews && tab !== 'Reviews')
    button(
      line,
      textFor('Review tasks') + ' (' + reviews + ')',
      () => {
        tab = 'Reviews'
        render()
        app.querySelector('nav [aria-pressed=true]')?.focus()
      },
      'reviewLink',
    )
  const count = node('div', line, '', 'count')
  node('strong', count, percent + '%')
  node('div', count, done + ' ' + textFor('of') + ' ' + total + ' ' + textFor('tasks'), 'muted')
  const track = node('div', band, '', 'track')
  const meter = node('progress', track)
  meter.max = 100
  meter.value = percent
  meter.setAttribute('aria-label', textFor('Project progress'))
  const fill = node('div', track, '', 'fill')
  fill.style.width = percent + '%'
  if (total && !x.ended) {
    const cursor = node('span', fill, '', 'cursor ' + status)
    cursor.setAttribute('aria-hidden', 'true')
  }
  const live = node('div', band, '', 'liveSteps')
  live.setAttribute('aria-label', textFor('Current activity'))
  showLive()
  const bar = node('div', band, '', 'metrics')
  const checks = x.jobs.flatMap((j) => j.checks).concat(x.finalChecks || [])
  const passed = checks.filter((c) => c.ok).length
  for (const [k, v, cls] of [
    [
      'Checks passed',
      passed + ' / ' + checks.length,
      checks.length ? (passed === checks.length ? 'done' : 'failed') : '',
    ],
    ['Active tasks', x.jobs.filter((j) => j.status === 'running').length + ' / ' + x.limit],
    ['Retries', x.jobs.reduce((a, j) => a + j.attempts, 0)],
    ['Tokens', format(data.tokens)],
    ['Elapsed', duration(x.started, x.ended), 'elapsed'],
    [
      'Time left',
      done && (!x.ended || done === total)
        ? duration(0, (((x.ended || Date.now()) - x.started) * (total - done)) / done)
        : 'Unavailable',
      'remaining',
    ],
  ]) {
    const item = node('div', bar)
    node('span', item, textFor(k))
    node('strong', item, textFor(String(v)), cls)
  }
}
function showLive() {
  const area = app.querySelector('.liveSteps')
  if (!area) return
  const x = data.x
  const steps = Object.entries(data.live || {})
  for (const job of x.jobs) {
    const active = job.recovery?.active
    if (job.status === 'running' && active && !data.live?.[job.id]) {
      steps.push([job.id, { stage: active.role, command: job.agent, started: active.started }])
    }
  }
  const keep = new Set()
  if (!x.ended)
    for (const [id, step] of steps) {
      keep.add(id)
      let row = [...area.children].find((r) => r.dataset.job === id)
      if (!row) {
        row = node('div', area, '', 'liveStep')
        row.dataset.job = id
        const bars = node('span', row, '', 'signal')
        bars.setAttribute('aria-hidden', 'true')
        for (let i = 0; i < 4; i++) node('i', bars)
        node('strong', row)
        node('span', row, '', 'liveResult').setAttribute('role', 'status')
        node('time', row)
      }
      row.title = [x.jobs.find((j) => j.id === id)?.title, step.command].filter(Boolean).join(' · ')
      row.querySelector('strong').textContent = textFor(step.stage)
      const result = row.querySelector('.liveResult')
      const value =
        step.passed == null
          ? step.command
          : [step.passed + ' ' + textFor('passed'), step.failed + ' ' + textFor('failed'), step.skipped + ' ' + textFor('skipped')].join('  ·  ')
      if (result.textContent !== value) {
        result.textContent = value
        result.classList.toggle('failed', !!(step.failed || step.skipped))
        result.classList.remove('countIn')
        void result.offsetWidth
        result.classList.add('countIn')
      }
      const timer = row.querySelector('time')
      timer.dataset.start = step.started
      timer.textContent = duration(step.started)
    }
  for (const row of [...area.children]) if (!keep.has(row.dataset.job)) row.remove()
}
function taskList(parent, x) {
  const section = node('section', parent, '', 'tasks')
  node('h2', section, 'Execution plan')
  for (const id of new Set(x.jobs.map((j) => j.sprintId))) {
    const jobs = x.jobs.filter((j) => j.sprintId === id),
      sprint = jobs[0].sprint
    node(
      'h3',
      section,
      sprint + ' · ' + jobs.filter((j) => j.status === 'done').length + '/' + jobs.length,
    )
    for (const j of jobs) taskButton(section, j)
  }
}
function taskButton(parent, j) {
  const status = {
    merge: '◇ Merge required',
    done: '✓ Complete',
    pending: '○ Pending',
    running: '● Running',
    review: '◇ Review',
    blocked: '⊘ Blocked',
    failed: '× Failed',
    cancelled: '– Canceled',
  }
  const el = button(
    parent,
    '',
    () => {
      selected = j.id
      if (!['Execution', 'Overview'].includes(tab)) tab = 'Overview'
      render()
    },
    'task ' + ((selected || leadJob(data.x)?.id) === j.id ? 'chosen' : ''),
  )
  el.dataset.job = j.id
  node('span', el, j.title)
  node('small', el, (status[j.status] || j.status).replace(/^(. )(.+)$/, (_, icon, label) => icon + textFor(label)), j.status)
}
function graph(parent, x) {
  const section = node('section', parent, '', 'tasks')
  node('h2', section, 'Dependencies')
  for (const j of x.jobs) {
    const row = node('div', section, '', 'edge')
    for (const dep of data.edges.filter((e) => e.task === j.id)) {
      if (x.jobs.some((t) => t.id === dep.prerequisite))
        button(
          row,
          dep.title + ' →',
          () => {
            selected = dep.prerequisite
            render()
          },
          dep.status,
        )
      else node('span', row, dep.title + ' · ' + dep.status + ' →')
    }
    taskButton(row, j)
  }
}
function header(root, x) {
  const bar = node('header', root, '', 'line')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'branch')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '1.6')
  path.setAttribute(
    'd',
    'M4 6.5v7M6 15c5-4 10 1 10-5.5M1.5 4a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M1.5 16a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13.5 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  )
  svg.append(path)
  bar.append(svg)
  node('h1', bar, textFor('Orchestrator'))
  node('span', bar, data.title, 'muted')
  if (x) {
    node('strong', bar, textFor(x.phase), 'phase ' + x.phase.toLowerCase())
    if (x.ended) node('span', bar, textFor('Run policy') + ' · ' + textFor(x.policy), 'muted')
  }
  const controls = node('div', bar, '', 'line controls')
  button(controls, 'Agent profiles', () => send('profiles'))
  if (!x || ['Complete', 'Stopped'].includes(x.phase)) {
    const mode = node('select', controls)
    mode.setAttribute('aria-label', textFor('Execution policy'))
    for (const policy of ['Supervised', 'Assisted', 'Autonomous']) node('option', mode, textFor(policy)).value = policy
    mode.value = api.getState()?.policy || x?.policy || 'Assisted'
    mode.onchange = () => api.setState({ policy: mode.value })
    button(controls, 'Start…', () => send('start', { policy: mode.value }), 'primary')
  } else {
    node('span', controls, textFor(x.policy))
    const running = x.phase === 'Running'
    button(
      controls,
      running ? 'Pause' : 'Resume',
      () => send(running ? 'pause' : 'resume'),
      running ? 'pause' : 'primary',
    )
    button(controls, 'Stop', () => send('stop'), 'stop')
  }
}
function actions(parent, j) {
  const row = node('div', parent, '', 'line')
  row.dataset.job = j.id
  button(row, 'Open task', () => send('details', { id: j.id }))
  if (j.status === 'review')
    button(row, 'Review and accept', () => send('accept', { id: j.id }), 'primary')
  if ((j.status === 'merge' || j.status === 'done') && j.branch && !j.integrated)
    button(row, 'Merge…', () => send('merge', { id: j.id }))
  if (['failed', 'blocked', 'cancelled'].includes(j.status))
    button(row, 'Retry…', () => send('retry', { id: j.id }))
}
function format(n) {
  return n == null ? textFor('Unavailable') : n.toLocaleString(document.documentElement.lang === 'tr' ? 'tr-TR' : 'en-US')
}
function duration(start, end) {
  const sec = Math.floor(((end ?? Date.now()) - start) / 1000)
  return start == null
    ? 'Unavailable'
    : [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
}
function agents(parent, x, all = false) {
  const section = node('section', parent)
  node('h2', section, all ? 'Agent sessions' : 'Active agents')
  const jobs = x.jobs.filter((j) => (all ? j.started : j.status === 'running'))
  if (!jobs.length) node('p', section, textFor('No active sessions.'), 'muted')
  for (const j of jobs) {
    const active = j.status === 'running'
    const label = active
      ? j.agent || x.provider
      : j.calls?.find((c) => c.role === 'Development')?.provider || x.provider
    node('strong', section, label, active ? 'provider running' : 'provider')
    taskButton(section, j)
    const line = node('p', section)
    node('span', line, activityText(j.events.at(-1)) + ' · ')
    const clock = node('time', line, duration(j.started, j.ended))
    if (active && j.started) clock.dataset.start = j.started
    node(
      'span',
      line,
      ' · ' + (j.usage == null ? textFor('Tokens unavailable') : format(j.usage) + ' ' + textFor('tokens')),
    )
    const a = data.roles?.[j.id]
    if (all && a) {
      const group = node('div', section, '', 'work-order')
      group.dataset.job = j.id
      node('strong', group, [a.owner, a.next].filter(Boolean).join(' · '))
      for (const order of a.orders) node('p', group, order)
      for (const request of a.requests) node('p', group, request)
      button(group, textFor('Open checks for {name}', {name: a.owner || j.title}), () => {
        tab = 'Tests'
        render()
        Array.from(app.querySelectorAll('.check-heading'))
          .find((h) => h.dataset.job === j.id)
          ?.focus()
      })
      continue
    }
    for (const call of all ? j.calls || [] : [])
      node('p', section, call.provider + ' · ' + call.role + ' · ' + call.session)
  }
  if (!all)
    for (const j of x.jobs.filter((j) => ['review', 'blocked', 'failed'].includes(j.status)))
      taskButton(section, j)
}
function details(parent, j) {
  const section = node('section', parent)
  if (!j) return
  section.dataset.job = j.id
  node('h2', section, 'Task activity')
  node('h3', section, j.title)
  actions(section, j)
  if (j.error) node('p', section, j.error, 'failed')
  const timeline = node('ol', section, '', 'timeline ' + j.status)
  for (const line of j.events.slice(-6)) {
    if (line === j.error) continue
    const item = node('li', timeline)
    const match = data.x.events.findLast((v) => v.endsWith('  ' + j.title + ' · ' + line))
    if (match && j.events.indexOf(line) === j.events.lastIndexOf(line))
      node('time', item, match.slice(0, 8))
    node('span', item, activityText(line))
  }
  if (j.proof) for (const c of j.proof) node('p', section, c, 'done')
  if (j.files.length) node('h3', section, textFor('File changes'))
  for (const file of j.files) {
    const link = button(section, file, () => send('diff', { id: j.id, file }), 'file')
    link.disabled = !j.commit
  }
  if (j.branch || j.cwd) {
    const location = node('details', section)
    location.dataset.job = j.id
    node('summary', location, textFor('Worktree details'), 'muted')
    if (j.branch) node('p', location, j.branch, 'muted')
    if (j.cwd) node('p', location, j.cwd, 'muted')
  }
}
function results(parent, x, reviews) {
  if (!reviews && x.finalChecks?.length) {
    const section = node('section', parent)
    node('h2', section, 'Final project checks')
    for (const c of x.finalChecks) {
      node(
        'p',
        section,
        [textFor(c.ok ? 'Passed' : 'Failed'), checkLabel(c.name), c.ms + ' ms'].join(' · '),
        c.ok ? 'done' : 'failed',
      )
      if (c.output) node('pre', section, c.output)
    }
  }
  for (const j of x.jobs) {
    const section = node('section', parent)
    taskButton(section, j)
    const a = data.roles?.[j.id]
    if (a) {
      const h = node('h3', section, [a.owner, a.next].filter(Boolean).join(' · '), 'check-heading')
      h.dataset.job = j.id
      h.tabIndex = -1
      if (j.error) node('p', section, j.error, 'failed')
      else if (j.events.length) node('p', section, activityText(j.events.at(-1)))
    }
    if (reviews) {
      node('p', section, j.review || textFor('No review yet.'))
      if (j.summary?.length) {
        const details = node('details', section)
        details.dataset.job = j.id
        node('summary', details, textFor('Acceptance report'))
        for (const line of j.summary) node('p', details, line)
        for (const file of j.files) {
          const link = button(details, file, () => send('diff', { id: j.id, file }), 'file')
          link.disabled = !j.commit
        }
      }
      for (const result of j.proof || []) node('p', section, result, 'done')
      actions(section, j)
    } else {
      if (!j.checks.length) node('span', section, textFor('No checks yet.'), 'muted')
      for (const c of j.checks) {
        const row = node('div', section, '', 'line')
        node('strong', row, textFor(c.ok ? 'Passed' : 'Failed'), c.ok ? 'done' : 'failed')
        node('span', row, textFor(c.stage || 'Task'))
        node('code', row, checkLabel(c.name))
        node('span', row, c.ms + ' ms')
        if (c.output) node('pre', section, c.output)
      }
    }
  }
}
function usageView(root, x) {
  node('h2', root, textFor('Tokens') + ' · ' + format(data.tokens) + ' / ' + (x.budget ? format(x.budget) : textFor('No limit')))
  if (x.budget)
    node(
      'p',
      root,
      textFor('Remaining') + ' · ' + format(data.tokens == null ? null : Math.max(0, x.budget - data.tokens)),
    )
  for (const j of x.jobs.filter((j) => j.started)) {
    const section = node('section', root)
    taskButton(section, j)
    node('p', section, (j.calls || []).length + ' ' + textFor('requests') + ' · ' + format(j.usage) + ' ' + textFor('tokens'))
    for (const line of data.roles?.[j.id]?.requests || []) node('p', section, line)
    for (const c of j.calls || [])
      node(
        'p',
        section,
        [
          c.provider,
          c.role,
          textFor('Input') + ' ' + format(c.input),
          textFor('Cached') + ' ' + format(c.cached),
          textFor('Output') + ' ' + format(c.output),
          textFor('Total') + ' ' + format(c.tokens),
        ].join(' · '),
      )
  }
}
function historyView(root) {
  if (!data.reports.length) node('p', root, textFor('No saved runs.'))
  for (const r of data.reports) {
    const section = node('details', root)
    node(
      'summary',
      section,
      new Date(r.started).toLocaleString(document.documentElement.lang === 'tr' ? 'tr-TR' : 'en-US') +
        ' · ' +
        textFor(r.phase) +
        ' · ' +
        r.done +
        '/' +
        r.total +
        ' · ' +
        format(r.tokens) +
        ' ' + textFor('tokens'),
    )
    for (const j of r.results) {
      node('p', section, [j.title, textFor(j.status.charAt(0).toUpperCase() + j.status.slice(1)), j.review, j.error].filter(Boolean).join(' · '))
      for (const line of j.activity?.requests || []) node('p', section, line)
    }
  }
}
function controlKey(el) {
  if (!el || !['BUTTON', 'SELECT', 'SUMMARY'].includes(el.tagName)) return null
  return JSON.stringify([
    el.tagName,
    el.closest('[data-job]')?.dataset.job,
    el.closest('section')?.querySelector('h2')?.dataset.original,
    el.tagName === 'SELECT' ? 'policy' : el.dataset.control || el.dataset.original || el.textContent,
  ])
}
window.addEventListener('pm-language', () => {
  if (!data) return
  const { scrollX, scrollY } = window
  const position = app.querySelector('.logs')?.scrollTop
  render()
  const log = app.querySelector('.logs')
  if (log && position != null) log.scrollTop = position
  window.scrollTo(scrollX, scrollY)
})
function render(motion = '', retain = true) {
  const active = document.activeElement
  const input = active?.tagName === 'INPUT'
  const focus = retain && controlKey(active)
  const oldLog = app.querySelector('.logs')
  const logTop = oldLog?.scrollTop || 0
  const logHeight = oldLog?.scrollHeight || 0
  const opened = new Set([...app.querySelectorAll('details[open] summary')].map(controlKey))
  const start = input ? active.selectionStart : 0
  const end = input ? active.selectionEnd : 0
  const scroll = retain ? app.querySelector('.tasks')?.scrollTop || 0 : 0
  app.replaceChildren()
  const x = data.x
  header(app, x)
  if (!x) {
    const welcome = node('section', app, '', 'welcome')
    node('h2', welcome, 'Start a development run')
    node(
      'p',
      welcome,
      'Select an execution policy. Select Start to choose a task, one or more sprints, or the project.',
    )
    for (const [title, description] of [
      ['Supervised', 'Review each change. Start repairs manually.'],
      ['Assisted', 'Allow repairs. You can enable automatic acceptance for low-risk tasks.'],
      [
        'Autonomous',
        'Continue across sprints. You can enable acceptance for verified low-risk and normal-risk tasks.',
      ],
    ]) {
      const row = node('div', welcome, '', 'policy')
      node('strong', row, title)
      node('span', row, description)
    }
    node(
      'p',
      welcome,
      'High-risk tasks require your approval. Use a clean Git repository with an initial commit. Select an npm script or Node.js tests.',
      'muted',
    )
    node('h2', app, 'Recent runs')
    historyView(app)
    if (focus)
      Array.from(app.querySelectorAll('button, select, summary'))
        .find((b) => controlKey(b) === focus)
        ?.focus({ preventScroll: true })
    return
  }
  summary(app, x)
  const nav = node('nav', app)
  nav.setAttribute('aria-label', textFor('Run views'))
  for (const name of viewKeys) {
    const b = button(nav, name, () => {
      const changed = tab !== name
      tab = name
      render()
      if (changed) app.querySelector('nav + *')?.classList.add('arrive')
    })
    b.setAttribute('aria-pressed', String(tab === name))
  }
  const current =
    x.jobs.find((j) => j.id === selected) ||
    leadJob(x) ||
    x.jobs.find((j) => j.status !== 'done') ||
    x.jobs.at(-1)
  if (tab === 'Overview' || tab === 'Execution') {
    const grid = node('div', app, '', tab === 'Overview' ? 'grid' : 'grid execution')
    if (tab === 'Overview') taskList(grid, x)
    else graph(grid, x)
    details(grid, current)
    if (tab === 'Overview') agents(grid, x)
    log(app, x)
  } else if (tab === 'Agents') agents(app, x, true)
  else if (tab === 'Tests' || tab === 'Reviews') results(app, x, tab === 'Reviews')
  else if (tab === 'Usage') usageView(app, x)
  else historyView(app)
  for (const item of app.querySelectorAll('details summary'))
    if (opened.has(controlKey(item))) item.parentElement.open = true
  const logList = app.querySelector('.logs')
  if (retain && logTop && logList) logList.scrollTop = logTop + logList.scrollHeight - logHeight
  if (motion === 'task') app.querySelector('.headline')?.classList.add('arrive')
  if (motion === 'event') {
    const latest = app.querySelector('.logs > div:first-child')
    const target = latest || app.querySelector('.marker')
    if (!latest || (!logTop && !filter)) target?.classList.add('arrive')
  }
  const list = app.querySelector('.tasks')
  if (list) list.scrollTop = scroll
  if (input) {
    const el = app.querySelector('input')
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(start, end)
  } else if (focus)
    Array.from(app.querySelectorAll('button, select, summary'))
      .find((b) => controlKey(b) === focus)
      ?.focus({ preventScroll: true })
}
setInterval(() => {
  const x = data?.x
  if (!x || x.ended) return
  const elapsed = app.querySelector('.elapsed')
  if (elapsed) elapsed.textContent = duration(x.started)
  for (const el of app.querySelectorAll('time[data-start]')) {
    el.textContent = duration(Number(el.dataset.start))
    const signal = el.parentElement.querySelector('.signal')
    if (signal) signal.classList.toggle('beat')
  }
  const remaining = app.querySelector('.remaining')
  const { done, total } = data.progress
  if (remaining && done)
    remaining.textContent = duration(0, ((Date.now() - x.started) * (total - done)) / done)
}, 1000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) send('sync')
})
window.addEventListener('focus', () => send('sync'))
send('sync')
