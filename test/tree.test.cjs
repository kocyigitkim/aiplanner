const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Store, tree } = require('../out/store')
const { activityItem, details } = require('../out/details')
test('Codex Activity follows one MCP task when the editor still shows an earlier sprint', (t) => {
  const { start } = require('../out/tasks')
  const { call } = require('../out/mcp')
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const project = s.project(process.cwd(), 'Shelf')
  const phase = s.create(project, 'Search')
  const previous = s.create(phase, 'Previous sprint')
  const sprint = s.create(phase, 'Current sprint')
  const task = s.create(sprint, 'Check the search')
  const second = s.create(sprint, 'Check the results')
  assert.equal(activityItem(s, previous).id, previous.id)
  call(s, project.id, 'get_context', {})
  call(s, project.id, 'get_task', { id: task.id })
  call(s, project.id, 'start_task', { id: task.id })
  assert.equal(activityItem(s, previous).id, task.id)
  assert.equal(activityItem(s, project).id, task.id)
  assert.equal(activityItem(s, sprint).id, sprint.id)
  assert.equal(activityItem(s, second).id, second.id)
  start(s, second, 'App Server')
  assert.equal(activityItem(s, previous).id, previous.id)
  call(s, project.id, 'block_task', { id: task.id, note: 'The test fixture is missing.' })
  assert.equal(activityItem(s, previous).id, previous.id)
})
test('20 tasks, filter, reorder, archive, history and markup escaping', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Proje'),
    a = s.create(p, 'Faz'),
    b = s.create(a, 'Sprint'),
    c = s.create(a, 'Boş')
  let item
  for (let n = 0; n < 20; n++) {
    item = s.create(b, 'Madde ' + n)
    if (n < 12) s.edit(item, { status: 'done' })
  }
  const data = tree(s.list(p.id), { sprint: b.id, text: 'Madde 19', status: 'pending' })
  assert.equal(data.progress(p.id).label, '12/20 · 60%')
  assert.equal(data.progress(c.id).label, '0/0')
  assert.deepEqual(data.items.map((i) => i.id).sort(), [p, a, b, item].map((i) => i.id).sort())
  assert.equal(tree(s.list(p.id), { text: item.id }).items.length, 4)
  s.run("INSERT INTO runs(id,task,source,started) VALUES('r',?,'manual',1)", item.id)
  s.move(item, c)
  assert.equal(s.get(p.id, item.id).parent, c.id)
  assert.equal(s.all('select task from runs')[0].task, item.id)
  const other = s.create(c, 'Başka')
  s.move(other, s.get(p.id, item.id))
  assert.equal(s.list(p.id).find((i) => i.parent === c.id).id, other.id)
  const edited = s.edit(s.get(p.id, item.id), { title: '<script>', criteria: 'A', archived: 1 })
  assert.equal(tree(s.list(p.id)).progress(p.id).total, 20)
  assert.equal(tree(s.list(p.id), { archives: true }).items.length, 25)
  assert.ok(details(s, edited).includes('&lt;script&gt;'))
  s.edit(edited, { archived: 0 })
  assert.equal(tree(s.list(p.id)).progress(p.id).total, 21)
})
test('Codex panel renders only the active run controls and separates history and streamed text', (t) => {
  const { documentHtml } = require('../out/screen')
  const { Live } = require('../out/server')
  const { start, finish } = require('../out/tasks')
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Demo')
  const a = s.create(
    s.create(s.create(p, 'F'), 'S'),
    'Task',
    '<img src=x onerror="alert(1)">',
    'Dosya kaydı',
  )
  const current = () => s.get(p.id, a.id)
  assert.match(details(s, a), /class="primary" data-action="native"/)
  assert.match(details(s, a), /Run with App Server/)
  const run = start(s, a, 'App Server', 'thread', 'turn')
  const live = new Live()
  live.runId = run.id
  live.update('turn/started', {})
  live.update('item/agentMessage/delta', { delta: '<live text>' })
  const html = details(s, current(), live)
  assert.match(html, /Codex live/)
  assert.match(html, /data-action="openThread"/)
  assert.match(html, /data-action="steer"/)
  assert.match(html, /data-action="interrupt"/)
  assert.doesNotMatch(html, /<img|<live text>|data-action="develop"/)
  assert.match(details(s, current(), undefined), /data-action="reconnect"/)
  const old = details(s, current(), live, run.id)
  assert.doesNotMatch(old, /id="output"|data-action="steer"|Codex live/)
  live.update('turn/completed', {})
  finish(s, current(), 'review')
  assert.match(details(s, current(), live), /data-action="complete"/)
  assert.doesNotMatch(details(s, current(), live), /Codex live/)
  assert.notEqual(documentHtml(false), documentHtml(false))
  assert.doesNotMatch(documentHtml(true), /unsafe-inline|unsafe-eval/)
})
test('responsive panel keeps accessible labels, scoped progress and optional details', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const root = s.project(process.cwd(), 'Demo')
  const phase = s.create(root, 'Faz')
  const sprint = s.create(phase, 'Sprint')
  const task = s.create(sprint, 'Seçili')
  s.edit(s.create(sprint, 'Tamamlanan'), { status: 'done' })
  s.edit(s.create(sprint, 'Archive'), { archived: 1 })
  s.create(s.create(phase, 'Başka sprint'), 'Ek görev')
  const html = details(s, task)
  assert.match(html, /role="progressbar"[^>]+aria-valuenow="1"[^>]+aria-valuemax="2"/)
  assert.match(html, /50%/)
  assert.ok(!html.split('id="connections"')[0].includes(task.id))
  assert.ok(html.split('id="connections"')[1].includes(task.id))
  assert.doesNotMatch(html, /Run history|No activity|<h2>Files/)
  const summary = details(s, sprint)
  assert.doesNotMatch(summary, /0\/0|0 blocked|Archive|Additional task/)
  assert.match(summary, /1\/2 tasks complete/)
  const compact = details(s, task, undefined, undefined, true, true)
  assert.match(compact, /aria-label="Open details"/)
  assert.match(compact, /aria-label="Open Codex chat"/)
  assert.doesNotMatch(compact, /Links|Task ID/)
})
test('task and sprint show live step progress without crediting unverified work or mixing retries', (t) => {
  const { start, finish } = require('../out/tasks')
  const { Live, record } = require('../out/server')
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const root = s.project(process.cwd(), 'Project'),
    sprint = s.create(s.create(root, 'Phase'), 'Sprint')
  const task = s.create(sprint, 'A')
  const get = () => s.get(task.project, task.id)
  s.create(sprint, 'B')
  const live = new Live()
  const run = start(s, task, 'App Server', 'session', 'turn')
  live.runId = run.id
  const emit = (method, data) =>
    record(s, run, live, method, { threadId: run.session, turnId: run.turn, ...data })
  emit('turn/started', {})
  const plan = [
    { step: 'a', status: 'inProgress' },
    { step: 'b', status: 'pending' },
    { step: 'c', status: 'pending' },
  ]
  emit('turn/plan/updated', { plan })
  assert.match(details(s, get(), live), /Step 1 in progress/)
  live.pendingApprovals = 1
  assert.match(details(s, get(), live), /Waiting for permission/)
  live.pendingApprovals = 0
  plan[0].status = 'completed'
  plan[1].status = 'in_progress'
  emit('item/completed', {
    item: {
      id: 'plan',
      type: 'dynamicToolCall',
      tool: 'update_plan',
      status: 'completed',
      success: true,
      arguments: { plan },
    },
  })
  for (const i of [get(), sprint])
    for (const compact of [true, false]) {
      const html = details(s, i, live, undefined, true, compact)
      assert.match(html, /33%/)
      assert.match(html, /1\/3 steps complete/)
      assert.match(html, /Sprint 0\/2/)
      assert.match(html, /aria-valuenow="1"[^>]+aria-valuemax="3"/)
    }
  assert.equal(tree(s.list(root.id)).progress(sprint.id).done, 0)
  finish(s, get(), 'review')
  assert.match(details(s, get()), /33%/)
  start(s, get(), 'App Server', 'second', 'new')
  assert.doesNotMatch(details(s, get(), live), /33%/)
  assert.match(details(s, get(), undefined, run.id), /33%/)
})
test('restricted workspace retains editing and hides unavailable external actions', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Plan'),
    sp = s.create(s.create(p, 'Faz'), 'Sprint'),
    task = s.create(sp, 'Test')
  for (const item of [p, sp, task]) {
    const html = details(s, item, undefined, undefined, false)
    assert.match(html, /Restricted mode/)
    assert.match(html, /data-action="(edit|add)"/)
    assert.doesNotMatch(
      html,
      /data-action="(generate|checkpoint|parallel|queue|native|develop|chat|test)"/,
    )
  }
})
test('empty project guidance and first sprint calendar', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Plan')
  assert.match(details(s, p), /class="onboarding"/)
  const sp = s.create(s.create(p, 'Faz'), 'Sprint')
  assert.doesNotMatch(details(s, p), /class="onboarding"/)
  assert.match(details(s, sp), /class="pmboard"><details id="gantt"/)
})
test('workspace trust also applies to sprint inline controls and palette', () => {
  const { menus, commands } = require('../package.json').contributes
  for (const command of ['pm.queue', 'pm.test', 'pm.develop']) {
    assert.equal(commands.find(c => c.command === command).enablement, 'isWorkspaceTrusted')
    for (const key of ['view/item/context', 'commandPalette'])
      assert.match(menus[key].find(c => c.command === command).when, /isWorkspaceTrusted/)
  }
})
