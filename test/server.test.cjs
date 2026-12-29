const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Server, Live, record } = require('../out/server'),
  { Store } = require('../out/store')
const { start, finish } = require('../out/tasks'),
  { next, save, queue } = require('../out/queue')
const { ingest } = require('../out/activity'),
  { normalize } = require('../out/hooks')
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-server-'))
  process.env.CODEX_HOME = path.join(dir, 'home')
  fs.mkdirSync(process.env.CODEX_HOME)
  const ws = path.join(dir, 'ws')
  fs.mkdirSync(ws)
  const s = new Store(path.join(dir, 'data.db'))
  const p = s.project(ws, 'Demo'),
    parent = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return { ws, s, p, parent }
}
test('installed Codex CLI handshake, hooks/list, thread/start/read/resume without model turn', async (t) => {
  const { ws } = fixture(t)
  const { preview } = require('../out/hooks')
  const setup = preview(
    process.env.CODEX_HOME,
    path.resolve('media/capture.cjs'),
    process.execPath,
    true,
  )
  setup.apply()
  const server = new Server(
    'codex',
    ws,
    () => {},
    async () => false,
    () => {},
  )
  try {
    assert.match(await server.init(), /local_plan_manager/)
    const hooks = await server.request('hooks/list', { cwds: [ws] })
    assert.equal(hooks.data[0].errors.length, 0)
    assert.equal(hooks.data[0].hooks.length, 8)
    const { events, ...counts } = await server.hookStatus(setup.command)
    assert.equal(events.length, 8)
    assert.deepEqual(counts, {
      installed: 8,
      enabled: 8,
      trusted: 0,
      untrusted: 8,
      modified: 0,
      unknown: 0,
    })
    const id = await server.thread()
    assert.equal((await server.read(id, false)).thread.id, id)
    await server.request('thread/inject_items', {
      threadId: id,
      items: [
        { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'local test' }] },
      ],
    })
    assert.equal(await server.thread(id), id)
  } finally {
    server.close()
    await server.stopped
  }
})
test('plan streams, bounded deltas, double notifications, isolation, queue and evidence', (t) => {
  const { s, p, parent } = fixture(t)
  const a = s.create(parent, 'A', '', 'one|two'),
    b = s.create(parent, 'B')
  const q = { sprint: parent.id, state: 'running', tasks: [a.id, b.id] }
  save(s, q)
  assert.equal(next(s, parent, q).id, a.id)
  const r = start(s, a, 'App Server', 'thread', 't')
  assert.throws(() => start(s, a, 'App Server'))
  const live = new Live()
  const notify = (method, data) =>
    record(s, r, live, method, { threadId: 'thread', turnId: 't', ...data })
  notify('turn/plan/updated', { plan: [{ step: 'flat', status: 'inProgress' }] })
  notify('item/plan/delta', { delta: 'temp' })
  assert.ok(live.text.includes('temp'))
  notify('item/completed', { item: { id: 'a', type: 'plan', text: 'final' } })
  assert.ok(
    !live.text.includes('temp') && live.text.includes('final') && live.text.includes('flat'),
  )
  notify('item/commandExecution/outputDelta', { delta: 'X'.repeat(10000) })
  assert.equal(live.commands.length, 10000)
  assert.equal(live.output, '')
  notify('item/agentMessage/delta', { delta: 'Y'.repeat(10000) })
  assert.equal(live.output.length, 8192)
  assert.ok(!notify('item/agentMessage/delta', { turnId: 'other', delta: 'wrong' }))
  for (const m of ['item/started', 'item/completed', 'item/completed'])
    notify(m, {
      item: {
        type: 'commandExecution',
        id: 'op',
        command: 'SECRET',
        status: 'completed',
        exitCode: 0,
      },
    })
  ingest(
    s,
    normalize({
      event: 'PreToolUse',
      tool: 'Bash',
      roots: [p.id],
      time: new Date().toISOString(),
      session: 'thread',
      turn: 't',
      id: 'op',
    }),
  )
  const rows = s.all('SELECT * FROM activity')
  assert.equal(rows.length, 2)
  assert.ok(!JSON.stringify(rows).includes('SECRET'))
  assert.equal(next(s, parent, q), undefined)
  assert.equal(queue(s, parent).state, 'paused')
  finish(s, s.get(p.id, a.id), 'review')
  const review = finish(s, s.get(p.id, a.id), 'done', ['x'])
  assert.equal(review.status, 'review')
  finish(s, review, 'done', ['x', 'y'])
  q.state = 'running'
  assert.equal(next(s, parent, q).id, b.id)
})
test('synthetic JSON-RPC turn controls, approval rejection and disconnect', async (t) => {
  const { ws } = fixture(t),
    file = path.join(ws, 'mock')
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
 const send=m=>console.log(JSON.stringify(m))
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
   const {id,method,params,result}=JSON.parse(line)
   if(method==='initialize')send({id,result:{userAgent:'mock'}})
   if(method==='turn/start')send({id,result:{turn:{id:'T'}}})
   if(method==='turn/steer')send({id,result:params})
   if(method==='turn/interrupt')send({id,result:params})
   if(method==='ask')send({id:100,method:'item/commandExecution/requestApproval',params:{}})
   if(id===100)send({id:5,result})
   if(method==='quit')process.exit(0)
 })
 `,
    { mode: 0o700 },
  )
  let disconnected = false
  const server = new Server(
    file,
    ws,
    () => {},
    async () => false,
    () => {
      disconnected = true
    },
  )
  try {
    await server.init()
    assert.equal(await server.turn('S', 'Test'), 'T')
    assert.equal((await server.steer('S', 'T', 'input')).expectedTurnId, 'T')
    assert.equal((await server.interrupt('S', 'T')).turnId, 'T')
    assert.equal((await server.request('ask', {})).decision, 'decline')
    await assert.rejects(server.request('quit', {}))
    assert.ok(disconnected)
  } finally {
    server.close()
    await server.stopped
  }
})
test('permission timeout and late reply cannot approve a file change or command', async (t) => {
  const { ws } = fixture(t),
    file = path.join(ws, 'approval')
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
 const send=m=>console.log(JSON.stringify(m))
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,result}=JSON.parse(line)
 if(method)send({id:id+100,method,params:{threadId:'S',turnId:'T'}})
 else send({id:id-100,result})
 })
 `,
    { mode: 0o700 },
  )
  const reasons = []
  const server = new Server(
    file,
    ws,
    () => {},
    async (method) => {
      if (method.includes('commandExecution')) return false
      await new Promise((resolve) => setTimeout(resolve, 100))
      return true
    },
    () => {},
    (reason) => reasons.push(reason),
    25,
  )
  try {
    for (const kind of ['commandExecution', 'fileChange']) {
      const result = await server.request('item/' + kind + '/requestApproval', {})
      assert.equal(result.decision, 'decline')
    }
    await new Promise((resolve) => setTimeout(resolve, 110))
    assert.deepEqual(reasons, ['declined', 'timeout'])
  } finally {
    server.close()
    await server.stopped
  }
})
test('queue decisions, restart, late test results and scoped retry', (t) => {
  const { s, p, parent } = fixture(t)
  const { pause, decide } = require('../out/queue'),
    { check, testRun } = require('../out/review')
  const a = s.create(parent, 'A', '', 'proof'),
    b = s.create(parent, 'B')
  const q = { sprint: parent.id, state: 'running', tasks: [a.id, b.id] }
  save(s, q)
  const item = () => s.get(p.id, a.id)
  const r = start(s, a, 'App Server', 's', 't')
  pause(s, parent)
  const other = new Store(s.path)
  assert.equal(queue(other, parent).state, 'paused')
  assert.equal(next(other, parent, queue(other, parent)), undefined)
  assert.equal(other.all('SELECT * FROM runs WHERE ended IS NULL').length, 1)
  other.dispose()
  const review = finish(s, item(), 'review')
  assert.equal(testRun(s, review).id, r.id)
  save(s, q)
  check(s, r, 'npm test', 1, 52)
  assert.equal(item().status, 'failed')
  assert.equal(queue(s, parent).state, 'paused')
  decide(s, parent, item(), 'Try again')
  assert.equal(item().status, 'pending')
  const r2 = start(s, item(), 'App Server', 's2', 't2')
  assert.notEqual(r.id, r2.id)
  check(s, r, 'old check', 1, 20)
  assert.equal(item().status, 'running')
  finish(s, item(), 'blocked')
  const remaining = decide(s, parent, item(), 'Skip')
  assert.deepEqual(remaining.tasks, [b.id])
  remaining.state = 'running'
  save(s, remaining)
  assert.equal(next(s, parent, remaining).id, b.id)
  const br = start(s, b, 'Local')
  check(s, br, 'test', undefined, 101)
  assert.equal(decide(s, parent, s.get(p.id, b.id), 'Cancel queue').state, 'cancelled')
  assert.deepEqual(
    s.all("SELECT summary FROM activity WHERE tool='Queue' ORDER BY rowid").map((x) => x.summary),
    ['Try again', 'Skip', 'Cancel queue'],
  )
})

test('dynamic plan tool rejects foreign turns, malformed plans and failed updates; replay is idempotent', (t) => {
  const { s, parent } = fixture(t)
  const task = s.create(parent, 'Task')
  const run = start(s, task, 'App Server', 'thread', 'turn')
  const live = new Live()
  const client = Object.create(Server.prototype)
  client.notify = () => {}
  client.scope = { threadId: run.session, turnId: run.turn }
  const args = {
    plan: [
      { step: 'A', status: 'in_progress' },
      { step: 'B', status: 'pending' },
    ],
  }
  const params = {
    threadId: run.session,
    turnId: run.turn,
    tool: 'update_plan',
    callId: 'p',
    arguments: args,
  }
  const send = (extra) => {
    let result
    client.send = (m) => {
      result = m.result.success
    }
    client.receive({ id: 3, method: 'item/tool/call', params: { ...params, ...extra } })
    return result
  }
  assert.equal(send({}), true)
  for (const extra of [
    { threadId: 'other' },
    { turnId: 'other' },
    { namespace: 'other' },
    { tool: 'other' },
    { arguments: { plan: [] } },
    { arguments: { plan: [args.plan[0], args.plan[0]] } },
    { arguments: { plan: [{ step: ' ', status: 'pending' }] } },
    { arguments: { plan: [{ step: 'A', status: 'done' }] } },
  ])
    assert.equal(send(extra), false)
  const item = {
    type: 'dynamicToolCall',
    id: 'p',
    tool: params.tool,
    arguments: args,
    status: 'completed',
    success: true,
  }
  const notify = (method, data) =>
    record(s, run, live, method, {
      threadId: run.session,
      turnId: run.turn,
      item: { ...item, ...data },
    })
  notify('item/completed', { id: 'invalid', status: 'failed', success: false })
  assert.equal(live.failed, true)
  assert.equal(live.steps, '')
  notify('item/started', { status: 'inProgress' })
  assert.equal(live.steps, '')
  notify('item/completed')
  notify('item/completed')
  notify('item/started', { status: 'inProgress' })
  assert.equal(live.failed, false)
  notify('item/completed', { type: 'mcpToolCall', id: 'other', status: 'failed' })
  notify('item/completed')
  assert.equal(live.failed, true)
  assert.equal(live.steps, 'In progress · A\nPending · B')
  const rows = s.all("SELECT summary FROM activity WHERE tool='update_plan' AND summary!=''")
  assert.equal(rows.length, 1)
  assert.deepEqual(JSON.parse(rows[0].summary), [
    { step: 'A', status: 'running' },
    { step: 'B', status: 'pending' },
  ])
  client.receive({
    method: 'turn/completed',
    params: { threadId: run.session, turn: { id: run.turn } },
  })
  assert.equal(send({}), false)
})
test('hook diagnosis refreshes trust and separates disabled, modified and unrelated entries', async () => {
  const entries = ['trusted', 'untrusted', 'modified', 'unknown'].map((trustStatus) => ({
    command: 'pm',
    enabled: true,
    eventName: 'stop',
    trustStatus,
  }))
  const server = Object.create(Server.prototype)
  server.request = async () => ({
    data: [
      {
        errors: [],
        hooks: [...entries, { ...entries[0], enabled: false }, { ...entries[0], command: 'other' }],
      },
    ],
  })
  const { events, ...counts } = await server.hookStatus('pm')
  assert.equal(events.length, 5)
  assert.deepEqual(counts, {
    installed: 5,
    enabled: 4,
    trusted: 1,
    modified: 1,
    untrusted: 1,
    unknown: 1,
  })
  entries[1].trustStatus = 'trusted'
  assert.equal((await server.hookStatus('pm')).trusted, 2)
  assert.equal((await server.hookStatus('missing')).installed, 0)
})
