const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  { execFileSync } = require('node:child_process')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp')
function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pm-hand-')))
  const root = path.join(dir, 'repo')
  fs.mkdirSync(root)
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git('init', '-b', 'main')
  const write = (value) => fs.writeFileSync(path.join(root, 'file.txt'), value)
  write('base')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-m', 'base')
  const s = new Store(path.join(dir, 'db')),
    p = s.project(root, 'Project')
  const sprint = s.create(s.create(p, 'Phase'), 'Sprint'),
    a = s.create(sprint, 'Edit file', '', 'Check first|Check second'),
    b = s.create(sprint, 'Independent task')
  const other = new Store(s.path)
  t.after(() => {
    other.dispose()
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const ask = (db, name, args = {}) =>
    call(db, p.id, name, name === 'get_context' ? {} : { id: a.id, ...args })
  const read = (db) => {
    ask(db, 'get_context')
    return ask(db, 'get_task')
  }
  read(s)
  const run = ask(s, 'start_task', { session: 'original' }).id
  const progress = (n) => ({
    run,
    steps: JSON.stringify(
      ['Edit the file', 'Check the file'].map((step, k) => ({
        step,
        status: k < n ? 'completed' : k === n ? 'in_progress' : 'pending',
      })),
    ),
  })
  ask(s, 'report_progress', progress(0))
  ask(s, 'report_progress', progress(1))
  return { s, p, a, b, root, other, git, write, ask, read, run, progress }
}
test('PM-119 Both offline clients read the same bounded handoff', (t) => {
  const { s, a, root, other, write, ask, run } = fixture(t)
  write('PRIVATE FILE CONTENT')
  ask(s, 'submit_memory', {
    run,
    kind: 'Decision',
    note: 'Keep CSV.',
    reason: 'Preserve compatibility.',
    alternative: 'Use XML.',
  })
  const saved = ask(s, 'save_handoff', { run })
  assert.deepEqual(saved.decisions, ['Keep CSV.'])
  assert.deepEqual(saved.changed, ['file.txt'])
  assert.equal(saved.next, 2)
  assert.equal(saved.steps[0].status, 'done')
  assert.equal(saved.outstanding.length, 2)
  assert.ok(!JSON.stringify(saved).includes('PRIVATE FILE CONTENT'))
  assert.deepEqual(ask(other, 'get_task').handoff.data, saved)
  const args = require('../out/claude').claudeArgs(
    process.execPath,
    require.resolve('../out/mcp'),
    s.path,
    a.id,
  )
  const scoped = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.plan_manager.args
  for (const cli of [scoped, scoped.slice(0, 2)]) {
    const result = JSON.parse(
      execFileSync(process.execPath, cli, {
        cwd: root,
        input:
          JSON.stringify({
            id: 1,
            method: 'tools/call',
            params: { name: 'get_task', arguments: { id: a.id } },
          }) + '\n',
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      }),
    )
    assert.deepEqual(JSON.parse(result.result.content[0].text).handoff.data, saved)
  }
})
test('PM-119 Reject branch, content and revision drift', (t) => {
  const { s, p, a, git, write, ask, other, run } = fixture(t)
  ask(s, 'save_handoff', { run })
  const stale = () =>
    assert.deepEqual(ask(other, 'get_task').handoff, { status: 'Review required' })
  git('switch', '-c', 'feature')
  stale()
  git('switch', 'main')
  write('modified')
  stale()
  write('base')
  assert.equal(ask(other, 'get_task').handoff.status, 'Current')
  s.edit(s.get(p.id, a.id), { title: 'New title' })
  stale()
})

test('PM-120 Transfer one run after explicit approval and refuse late writes', (t) => {
  const { s, p, a, b, other, ask, read, run, progress } = fixture(t)
  const { confirmTransfer } = require('../out/ownership')
  read(other)
  ask(other, 'analyze_impact')
  assert.throws(() => ask(other, 'start_task', { session: 'original' }), /owns/)
  const request = ask(other, 'request_handoff', { run, session: 'new' })
  assert.throws(() => ask(other, 'report_progress', progress(2)), /owns/)
  assert.equal(s.all('SELECT * FROM runs WHERE ended IS NULL').length, 1)
  assert.throws(() => confirmTransfer(s, a, 'stale'))
  confirmTransfer(s, a, request.request)
  assert.equal(ask(other, 'request_handoff', { run, session: 'new' }).status, 'Owner')
  assert.throws(() => ask(s, 'report_progress', progress(2)), /owns/)
  assert.throws(() => ask(s, 'submit_review', { run, note: 'Ready' }), /owns/)
  assert.throws(() => ask(s, 'block_task', { note: 'Stop' }), /owns/)
  ask(other, 'report_progress', progress(2))
  call(s, p.id, 'get_context', {})
  call(s, p.id, 'get_task', { id: b.id })
  assert.ok(call(s, p.id, 'start_task', { id: b.id }).id)
})
test('PM-120 Two connections race to start an independent task', async (t) => {
  const { s, p, b } = fixture(t)
  const { Worker } = require('node:worker_threads')
  const gate = new SharedArrayBuffer(4)
  const results = await Promise.all(
    [1, 2].map(
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(
            `
 const {workerData:d,parentPort}=require('node:worker_threads')
 const store=new (require(d.store).Store)(d.path),call=require(d.mcp).call
 call(store,d.p,'get_context',{})
 call(store,d.p,'get_task',{id:d.id})
 const gate=new Int32Array(d.gate)
 if(Atomics.add(gate,0,1)===0)Atomics.wait(gate,0,1,3000)
 else Atomics.notify(gate,0)
 try{parentPort.postMessage(call(store,d.p,'start_task',{id:d.id}).id)}
 catch{parentPort.postMessage(null)}finally{store.dispose()}
 `,
            {
              eval: true,
              workerData: {
                path: s.path,
                store: require.resolve('../out/store'),
                mcp: require.resolve('../out/mcp'),
                p: p.id,
                id: b.id,
                gate,
              },
            },
          )
          worker.on('message', resolve)
          worker.on('error', reject)
        }),
    ),
  )
  assert.equal(results.filter(Boolean).length, 1)
  assert.equal(s.all('SELECT * FROM runs WHERE task=? AND ended IS NULL', b.id).length, 1)
})
