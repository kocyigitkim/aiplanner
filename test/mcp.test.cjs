const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { execFileSync } = require('node:child_process')
const { Store, key } = require('../out/store'),
  { call, configure } = require('../out/mcp')
const { parsePlan, importPlan } = require('../out/import')
const { dependencies } = require('../out/tasks')
test('MCP CLI registration, stdio tools and explicit prompt binding', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-mcp-')),
    db = path.join(root, 'pm.db')
  const home = path.join(root, 'home'),
    workspace = path.join(root, 'workspace')
  for (const dir of [home, workspace]) fs.mkdirSync(dir)
  process.env.CODEX_HOME = home
  const s = new Store(db),
    p = s.project(workspace, 'dev')
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const script = path.resolve('out/mcp.js')
  const cli = (...args) => execFileSync('codex', ['mcp', ...args], { cwd: root, encoding: 'utf8' })
  cli('add', 'other', '--', 'true')
  configure('codex', process.execPath, script, db, true, root)
  assert.equal(JSON.parse(cli('list', '--json')).length, 2)
  const requests = [
    ['initialize', { protocolVersion: '2025-06-18' }],
    ['tools/list', {}],
    ['tools/call', { name: 'create_phase', arguments: { title: 'P' } }],
  ]
  const input =
    requests
      .map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', method, params, id }))
      .join('\n') + '\n'
  const out = execFileSync(process.execPath, [script, db], {
    cwd: workspace,
    encoding: 'utf8',
    input,
  })
    .trim()
    .split('\n')
    .map(JSON.parse)
  const names = out[1].result.tools.map((x) => x.name)
  assert.equal(names.filter((name) => name === 'test_evidence').length, 1)
  assert.equal(new Set(names).size, 31)
  assert.ok(!names.includes('complete_task'))
  for (const name of [
    'get_task',
    'save_handoff',
    'request_handoff',
    'report_progress',
    'submit_review',
    'analyze_impact',
    'get_task_memory',
    'submit_memory',
  ])
    assert.ok(names.includes(name))
  assert.equal(s.list(p.id).length, 2)
  configure('codex', process.execPath, script, db, false, root)
  assert.deepEqual(
    JSON.parse(cli('list', '--json')).map((x) => x.name),
    ['other'],
  )
  fs.mkdirSync(path.join(root, 'bindings'))
  fs.copyFileSync('media/capture.cjs', path.join(root, 'capture.cjs'))
  const file = path.join(root, 'bindings', key(p.id, 'a') + '.json')
  fs.writeFileSync(file, JSON.stringify({ context: 'Task A' }))
  const invoke = (id) =>
    execFileSync(process.execPath, ['capture.cjs'], {
      cwd: root,
      encoding: 'utf8',
      input: JSON.stringify({
        hook_event_name: 'UserPromptSubmit',
        cwd: workspace,
        session_id: id,
      }),
    })
  assert.equal(invoke('b'), '')
  assert.equal(JSON.parse(invoke('a')).hookSpecificOutput.additionalContext, 'Task A')
  fs.unlinkSync(file)
  assert.equal(invoke('a'), '')
})
test('project scope, stale version, concurrent starts, criteria, history, cycle and idempotent import', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'P'),
    q = s.project(os.tmpdir(), 'Q')
  const run = (name, args = {}) => call(s, p.id, name, args)
  const phase = run('create_phase', { title: 'P' }),
    sp = run('create_sprint', { title: 'S', parent: phase.id })
  assert.throws(() => run('create_sprint', { title: 'X', parent: q.id }))
  const task = run('create_task', {
    title: 'T',
    parent: sp.id,
    criteria: 'The search finds titles|The filter preserves records',
    scope: JSON.stringify(require('./planFixture.cjs')),
  })
  const { id } = task
  assert.equal(run('get_next_task').id, id)
  run('plan_manager.update_plan', { id, version: 1, title: 'New' })
  assert.throws(() => run('plan_manager.update_plan', { id, version: 1, title: 'Old' }))
  run('get_plan')
  run('get_task', { id })
  assert.throws(() => run('start_task', { id }), /analyze_impact/)
  run('analyze_impact', { id })
  const a = run('start_task', { id })
  assert.equal(run('start_task', { id }).id, a.id)
  run('add_task_note', { id, note: 'hello' })
  assert.throws(() => run('complete_task', { id, evidence: ['test', 'ok'] }), /human/i)
  assert.equal(s.get(p.id, id).status, 'running')
  assert.equal(run('get_task_history', { id }).length, 1)
  const b = s.create(sp, 'b'),
    c = s.create(sp, 'c')
  dependencies(s, b, [c.id])
  assert.throws(() => dependencies(s, c, [b.id]))
  run('get_task', { id: b.id })
  assert.throws(() => run('start_task', { id: b.id }))
  run('get_task', { id: c.id })
  run('start_task', { id: c.id })
  run('block_task', { id: c.id, note: 'blocked' })
  const draft = parsePlan(
    Array.from({ length: 7 }, (_, i) =>
      [
        '## ' + (i === 0 ? 'Faz' : 'Phase') + ' ' + (i + 1),
        '### Sprint ' + (i + 1),
        ...Array.from({ length: i < 4 ? 8 : 7 }, (_, n) => '- [ ] Task ' + i + '.' + n),
      ].join('\n'),
    ).join('\n'),
  )
  assert.equal(draft.length, 7)
  assert.equal(draft.flatMap((x) => x.sprints.flatMap((y) => y.tasks)).length, 53)
  assert.ok(importPlan(s, p, draft))
  assert.ok(!importPlan(s, p, draft))
})
