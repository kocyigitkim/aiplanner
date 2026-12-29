const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { execFileSync } = require('node:child_process')
const { Store } = require('../out/store')
const { preview, events, normalize, readLog } = require('../out/hooks')
const { ingest, assign, importSteps } = require('../out/activity')
const { details } = require('../out/details')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm 'test "))
  const workspace = path.join(root, 'workspace')
  fs.mkdirSync(path.join(workspace, 'child'), { recursive: true })
  const s = new Store(path.join(root, 'store.db'))
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const p = s.project(workspace, 'demo')
  const file = path.join(root, 'hooks.json'),
    log = path.join(root, 'plan-manager', 'events.jsonl')
  const setup = (install = true) =>
    preview(root, path.resolve('media/capture.cjs'), process.execPath, install)
  return { root, workspace, file, log, s, p, setup }
}
test('hook preview, conflict, invalid JSON, idempotent install, backup and uninstall', (t) => {
  const { file, root, setup } = fixture(t)
  const original = JSON.stringify({
    hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'true' }] }] },
  })
  fs.writeFileSync(file, original)
  const first = setup()
  assert.equal(fs.readFileSync(file, 'utf8'), original)
  fs.writeFileSync(file, '{')
  assert.throws(() => first.apply())
  assert.throws(() => setup())
  assert.equal(fs.readFileSync(file, 'utf8'), '{')
  fs.writeFileSync(file, original)
  setup().apply()
  setup().apply()
  assert.equal(setup(false).count, 8)
  assert.equal(setup(false).script, true)
  assert.equal(fs.readFileSync(path.join(root, 'plan-manager/hooks.before.json'), 'utf8'), original)
  setup(false).apply()
  assert.equal(fs.readFileSync(file, 'utf8'), original)
})
test('capture via installed command, synthetic lifecycle, privacy, session and turn isolation', (t) => {
  const { file, root, workspace, setup, s, p, log } = fixture(t)
  setup().apply()
  const hooks = JSON.parse(fs.readFileSync(file)).hooks
  const send = (event, session = 'a', tool = 'apply_patch') =>
    execFileSync('/bin/sh', ['-c', hooks[event][0].hooks[0].command], {
      env: { CODEX_HOME: root },
      cwd: workspace,
      input: JSON.stringify({
        hook_event_name: event,
        cwd: path.join(workspace, 'child'),
        tool_name: tool,
        session_id: session,
        turn_id: 't',
        tool_use_id: 'call',
        tool_input: { patch: '*** Add File: file.js\n+SECRET', command: 'echo SECRET' },
        tool_response: { exit_code: 0, output: 'SECRET' },
      }),
    })
  send('PreToolUse')
  send('PreToolUse', 'b')
  assert.equal(
    readLog(s, log, (e) => ingest(s, e)),
    2,
  )
  const task = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const id = assign(s, task, 'a', 't')
  send('PostToolUse')
  for (const name of events.slice(2)) send(name)
  assert.equal(
    readLog(s, log, (e) => ingest(s, e)),
    7,
  )
  assert.equal(s.all('select * from activity').length, 8)
  assert.equal(s.all('select * from activity where run=?', id).length, 7)
  assert.equal(s.all("select * from activity where session='b'")[0].result, null)
  assert.equal(s.all('select * from runs')[0].ended, null)
  assert.ok(details(s, task).includes('file.js'))
  assert.ok(!fs.readFileSync(log, 'utf8').includes('SECRET'))
  assert.equal(
    s.all("select exitCode from activity where session='a' and tool='apply_patch'")[0].exitCode,
    0,
  )
})
test('JSONL partial UTF-8, duplicated rows, corrupt data, rotation, restart and import', (t) => {
  const { root, s, p } = fixture(t)
  const log = path.join(root, 'test.jsonl')
  const row = {
    time: new Date().toISOString(),
    tool: 'update_plan',
    event: 'PreToolUse',
    plan: ['pending', 'inProgress', 'in_progress', 'completed'].map((status, n) => ({
      step: 'İş ' + n,
      status,
    })),
  }
  const line = JSON.stringify(row) + '\n',
    read = () => readLog(s, log, (e) => ingest(s, e))
  fs.writeFileSync(log, line.slice(0, -5))
  assert.equal(read(), 0)
  fs.appendFileSync(log, line.slice(-5) + 'bad\n' + line)
  assert.equal(read(), 1)
  assert.equal(read(), 0)
  fs.renameSync(log, log + '.old')
  fs.writeFileSync(log, line + JSON.stringify({ ...row, tool: 'exec_command' }) + '\n')
  assert.equal(read(), 1)
  const second = new Store(s.path)
  assert.equal(
    readLog(second, log, () => assert.fail()),
    0,
  )
  second.dispose()
  assert.equal(s.all('select * from activity where project is null').length, 2)
  const parent = s.create(s.create(p, 'phase'), 'sprint')
  const { plan } = normalize(row)
  assert.deepEqual(
    plan.map((x) => x.status),
    ['pending', 'running', 'running', 'done'],
  )
  importSteps(s, parent, plan)
  importSteps(s, parent, plan)
  assert.equal(s.list(p.id).length, 7)
  assert.equal(s.list(p.id).find((i) => i.title === 'İş 3').status, 'review')
  const existing = s.list(p.id).find((i) => i.title === 'İş 0')
  const duplicate = s.create(parent, existing.title)
  assert.throws(() => importSteps(s, parent, [plan[0]]))
  importSteps(
    s,
    parent,
    [{ ...plan[0], status: 'running' }],
    new Map([[existing.title, duplicate.id]]),
  )
  assert.equal(s.get(p.id, existing.id).status, 'pending')
  assert.equal(s.get(p.id, duplicate.id).status, 'running')
  assert.throws(() => importSteps(s, parent, [plan[0], plan[0]]))
})
test('8 MiB rotation and bounded log reader keep the final event exactly once', (t) => {
  const { root, workspace, setup, log, s } = fixture(t)
  assert.equal(
    readLog(s, log, () => assert.fail()),
    0,
  )
  setup().apply()
  const row =
    JSON.stringify({
      time: new Date().toISOString(),
      event: 'PreToolUse',
      tool: 'Bash',
      id: 'first',
      padding: 'x'.repeat(8000),
    }) + '\n'
  fs.writeFileSync(log, row.repeat(1100))
  execFileSync(process.execPath, [path.join(root, 'plan-manager', 'capture.cjs')], {
    cwd: workspace,
    env: { CODEX_HOME: root },
    input: JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      cwd: workspace,
      tool_use_id: 'last',
    }),
  })
  assert.ok(fs.statSync(log + '.1').size > 8388608)
  assert.ok(fs.statSync(log).size < 1024)
  const ids = []
  let offset = 0
  for (let i = 0; i < 12; i++) {
    readLog(s, log + '.1', (e) => ids.push(e.call))
    const next = s.all('select offset from cursors')[0].offset
    assert.ok(next - offset <= 1048576)
    offset = next
  }
  readLog(s, log, (e) => ids.push(e.call))
  assert.deepEqual(ids, ['first', 'last'])
})
test('timeline updates during runs and keeps file, duration and exit code isolated by attempt', (t) => {
  const { s, p } = fixture(t)
  const { finish } = require('../out/tasks')
  const item = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const current = () => s.get(item.project, item.id)
  const ids = []
  for (const [turn, exitCode] of [
    ['first', 2],
    ['retry', 0],
  ]) {
    const id = assign(s, current(), 'same-session', turn)
    ids.push(id)
    const push = (event, time) =>
      ingest(
        s,
        normalize({
          time: new Date(time).toISOString(),
          event,
          tool: 'apply_patch',
          roots: [p.id],
          session: 'same-session',
          turn,
          id: 'same-call',
          files: [turn + '.js'],
          exitCode,
        }),
      )
    push('PreToolUse', 10000)
    assert.match(details(s, current(), undefined, id), /Waiting for result/)
    push('PostToolUse', 10275)
    const html = details(s, current(), undefined, id)
    assert.match(html, /275 ms/)
    assert.ok(html.includes('exit code ' + exitCode))
    assert.ok(html.includes(turn + '.js'))
    assert.ok(!html.includes('Waiting for result'))
    finish(s, current(), exitCode ? 'failed' : 'review')
  }
  assert.doesNotMatch(details(s, current(), undefined, ids[0]), /retry\.js/)
  assert.doesNotMatch(details(s, current(), undefined, ids[1]), /first\.js/)
  assert.equal(s.all('SELECT * FROM activity').length, 2)
})

test('sanitized live aliases survive malformed JSON and unknown tools', (t) => {
  const { s, p, log } = fixture(t)
  const row = {
    time: '2026-01-01T00:00:00Z',
    event: 'PreToolUse',
    session: 'session',
    turn: 'turn',
    id: 'patch',
    tool: 'apply_patch',
    inputKeys: ['command'],
    roots: [p.id],
  }
  const post = {
    timestamp: row.time,
    hookEventName: 'postToolUse',
    sessionId: 'session',
    turnId: 'turn',
    toolUseId: 'patch',
    toolName: 'apply_patch',
    responseKeys: 'string',
    roots: [p.id],
  }
  const task = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const run = assign(s, task, 'session', 'turn')
  fs.mkdirSync(path.dirname(log), { recursive: true })
  fs.writeFileSync(
    log,
    [
      JSON.stringify(row),
      'broken',
      JSON.stringify({ ...row, tool: 'unknown' }),
      JSON.stringify(post),
      '',
    ].join('\n'),
  )
  assert.equal(
    readLog(s, log, (e) => ingest(s, e)),
    2,
  )
  const rows = s.all('select * from activity where run=?', run)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].call, 'patch')
  assert.equal(rows[0].turn, 'turn')
  assert.ok(rows[0].ended)
  assert.equal(s.get(p.id, task.id).status, 'running')
})
test('subagent and interrupt are observations, never parent completion', (t) => {
  const { s, p } = fixture(t)
  const task = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const r = require('../out/tasks').start(s, task, 'App Server', 'session', 'turn')
  const send = (event, agent) =>
    ingest(
      s,
      normalize({
        time: '2026-01-01',
        event,
        agent,
        session: 'session',
        turn: 'turn',
        roots: [p.id],
      }),
    )
  send('SubagentStart', 'child')
  send('SubagentStop', 'child')
  send('Interrupt')
  assert.equal(s.all('select ended from runs where id=?', r.id)[0].ended, null)
  assert.equal(s.all("select result from activity where tool='Interrupt'")[0].result, 'Interrupted')
  assert.equal(s.all("select * from activity where agent='child'").length, 2)
  assert.match(details(s, s.get(p.id, task.id)), /Subagent · child/)
})
