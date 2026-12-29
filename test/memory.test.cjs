const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseMemory } = require('../out/memory')
const record = {
  version: 1,
  id: 'finding-1',
  revision: 1,
  task: 'task-1',
  run: 'run-1',
  category: 'Decisions',
  state: 'Verified',
  summary: 'Use relative paths.',
  files: [{ path: 'src/store.ts', operation: 'changed' }],
  evidence: ['commit-1'],
}
test('PM-034 retains task and run IDs', () => assert.deepEqual(parseMemory(record), record))
test('PM-034 rejects invalid paths and states', () => {
  for (const path of ['../x', 'a/../b', '/foo', 'C:/x', 'a\\b', './z', 'a//b'])
    assert.throws(() => parseMemory({ ...record, files: [{ path, operation: 'read' }] }))
  assert.throws(() => parseMemory({ ...record, state: 'Auto-approved' }))
})
test('PM-034 requires evidence for verified records', () =>
  assert.throws(() => parseMemory({ ...record, evidence: [] })))
const { MemoryFiles } = require('../out/memoryFiles')
const fs = require('node:fs'),
  { join } = require('node:path')
function project(t) {
  const root = fs.mkdtempSync(join(require('node:os').tmpdir(), 'pm-memory-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, store: new MemoryFiles(root, () => true), dir: join(root, '.aiplanner', 'memory') }
}
test('PM-035 reopens the saved JSON in a new reader', (t) => {
  const { root, store } = project(t)
  store.save(record)
  assert.deepEqual(new MemoryFiles(root, () => true).list(), [record])
})
test('PM-035 preserves the original after an invalid update', (t) => {
  const { store } = project(t)
  store.save(record)
  assert.throws(() => store.save({ ...record, revision: 2, id: record.id, summary: '' }))
  assert.deepEqual(store.get(record.id), record)
})
test('PM-035 refuses untrusted writes before creating files', (t) => {
  const { root } = project(t)
  assert.throws(() => new MemoryFiles(root, () => false).save(record), /trusted/)
  assert.deepEqual(fs.readdirSync(root), [])
})
const legacy = {
  version: 0,
  id: record.id,
  taskId: record.task,
  runId: record.run,
  category: record.category,
  summary: record.summary,
  evidence: record.evidence,
}
test('PM-036 preserves draft source IDs and evidence', () => {
  assert.deepEqual(parseMemory(legacy), { ...record, state: 'Observed', files: [] })
})
test('PM-036 converts the draft format only once', () => {
  const current = parseMemory(legacy)
  assert.deepEqual(parseMemory(current), current)
})
test('PM-036 leaves a future version unchanged', (t) => {
  const { store, dir } = project(t)
  store.save(record)
  const file = join(dir, record.id + '.json'),
    raw = JSON.stringify({ ...record, version: 9 })
  fs.writeFileSync(file, raw)
  assert.throws(() => store.get(record.id))
  assert.throws(() => store.save({ ...record, revision: 2 }))
  assert.equal(fs.readFileSync(file, 'utf8'), raw)
})
test('PM-038 rejects a directory link outside the project', (t) => {
  const { store, root } = project(t),
    other = project(t)
  fs.symlinkSync(other.root, join(root, '.aiplanner'), 'dir')
  assert.throws(() => store.save(record))
  assert.deepEqual(fs.readdirSync(other.root), [])
})
test('PM-038 prevents a second writer from replacing the same revision', (t) => {
  const { store, root, dir } = project(t),
    other = new MemoryFiles(root, () => true)
  store.save(record)
  const second = { ...record, revision: 2 }
  const lock = join(dir, record.id + '.json.lock')
  fs.writeFileSync(lock, '')
  assert.throws(() => other.save(second), /EEXIST/)
  fs.unlinkSync(lock)
  store.save(second)
  assert.throws(() => other.save({ ...second, summary: 'Stale' }), /changed/)
  assert.deepEqual(other.get(record.id), second)
})
test('PM-038 releases the lock on a revision error', (t) => {
  const { store, dir } = project(t)
  assert.throws(() => store.save({ ...record, revision: 9 }))
  assert.deepEqual(fs.readdirSync(dir), [])
  store.save(record)
})
const { MemoryIndex } = require('../out/memoryIndex')
function indexFor(t) {
  const db = new MemoryIndex()
  t.after(() => db.dispose())
  return db
}
test('PM-037 rebuild preserves task, path, and text search results', (t) => {
  const db = indexFor(t)
  const rows = [record, { ...record, id: 'other', task: 'other', files: [] }]
  for (const data of [rows, [...rows].reverse()]) {
    db.rebuild(data)
    for (const filter of [
      { task: record.task },
      { file: 'src/store.ts' },
      { text: 'RELATIVE', task: record.task },
    ])
      assert.deepEqual(db.search(filter), [record.id])
  }
})
test('PM-037 removes deleted records on rebuild', (t) => {
  const db = indexFor(t)
  db.rebuild([record])
  db.rebuild([])
  assert.deepEqual(db.search({ file: record.files[0].path }), [])
})
test('PM-037 measures text search across 10000 records', (t) => {
  const db = indexFor(t)
  db.rebuild(
    Array.from({ length: 10000 }, (_, i) => ({
      ...record,
      id: 'entry-' + i,
      summary: 'File number ' + i,
    })),
  )
  const start = performance.now()
  assert.deepEqual(db.search({ text: 'number 9999' }), ['entry-9999'])
  const duration = performance.now() - start
  t.diagnostic('Search time in ms ' + duration.toFixed(2))
  assert.ok(duration < 200)
})
test('PM-039 excludes credentials and private files from JSON and SQLite', (t) => {
  const { store, dir } = project(t),
    db = indexFor(t)
  for (const row of [
    { summary: 'password=sample' },
    { summary: '-----BEGIN RSA PRIVATE KEY-----' },
    { evidence: ['Bearer someValue'] },
    { files: [{ path: 'config/.env.local', operation: 'read' }] },
    { files: [{ path: 'private.key', operation: 'read' }] },
  ]) {
    const data = { ...record, ...row }
    assert.throws(() => store.save(data))
    assert.throws(() => db.rebuild([data]))
  }
  assert.equal(fs.existsSync(dir), false)
  assert.deepEqual(db.search(), [])
})
test('PM-039 retains safe evidence and discards raw chat fields', (t) => {
  const { store } = project(t)
  store.save({ ...record, conversation: 'private chat', messages: ['private'] })
  assert.deepEqual(store.get(record.id), record)
})
test('PM-039 excludes the detected secret from errors', () => {
  assert.throws(
    () => parseMemory({ ...record, summary: 'apiKey=secret_value' }),
    (e) => e.message === 'Invalid project memory record.',
  )
})
const { Store } = require('../out/store')
const { start, finish } = require('../out/tasks')
const { registerCapture, syncMemory } = require('../out/memoryCapture')
function scenario(t) {
  const { root, store, dir } = project(t)
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  registerCapture(s)
  const p = s.project(root, 'Memory')
  const task = s.create(s.create(s.create(p, 'Phase'), 'Sprint'), 'Build index', '', 'Test')
  const current = () => s.get(p.id, task.id)
  const run = start(s, current(), 'Local')
  return { s, p, task, run, current, dir, store, sync: () => syncMemory(s, p.id, store) }
}
test('PM-040 keeps separate attempts and tracks review and acceptance', (t) => {
  const { s, run, current, store, sync } = scenario(t)
  sync()
  assert.match(store.list()[0].summary, /In progress/)
  finish(s, current(), 'failed')
  sync()
  const retry = start(s, current(), 'Local')
  finish(s, current(), 'review')
  sync()
  assert.match(store.get('run-' + retry.id).summary, /In review/)
  finish(s, current(), 'done', ['Passed'])
  sync()
  assert.match(store.get('run-' + retry.id).summary, /Complete/)
  assert.match(store.get('run-' + run.id).summary, /Failed/)
  assert.equal(store.list().length, 2)
})
test('PM-040 replay does not duplicate an observation', (t) => {
  const { s, run, store, sync } = scenario(t)
  sync()
  s.run('UPDATE runs SET result=result WHERE id=?', run.id)
  sync()
  assert.deepEqual(
    store.list().map((x) => x.revision),
    [1],
  )
})
test('PM-040 a write failure leaves task state intact and permits a retry', (t) => {
  const { s, p, current, store, sync } = scenario(t)
  finish(s, current(), 'review')
  assert.equal(syncMemory(s, p.id, new MemoryFiles('.', () => false)).failed, 1)
  assert.equal(current().status, 'review')
  assert.equal(sync().count, 1)
  assert.equal(store.list().length, 1)
})
test('PM-052 registers Project Memory immediately after Development plan', () => {
  const views = require('../package.json').contributes.views.planManager
  const n = views.findIndex((x) => x.id === 'pm.tree')
  assert.ok(n >= 0)
  assert.equal(views[n + 1].name, 'Project Memory')
})
test('PM-052 switches the selected root and clears a removed project', () => {
  const selection = new (require('../out/memory').MemorySelection)()
  const roots = new Map([
    ['a', 'first'],
    ['b', 'second'],
  ])
  assert.equal(selection.current(roots), 'a')
  selection.select('b')
  assert.equal(selection.current(roots), 'b')
  roots.delete('b')
  assert.equal(selection.current(roots), 'a')
  roots.clear()
  assert.equal(selection.current(roots), undefined)
})
function fileEvent({ s, p, run }, tool, path) {
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,files) VALUES(?,?,?,'Hook',?,?)",
    require('node:crypto').randomUUID(),
    p.id,
    run.id,
    tool,
    JSON.stringify([path]),
  )
}
test('PM-041 scopes paths to the run and excludes files outside the project', (t) => {
  const a = scenario(t)
  a.sync()
  fileEvent(a, 'Read', 'src/code.ts')
  fileEvent(a, 'fileChange', 'src/code.ts')
  fileEvent(a, 'fileChange', '/private/outside')
  fileEvent(a, 'Read', '.env')
  a.sync()
  const row = a.store.list()[0]
  assert.equal(row.run, a.run.id)
  assert.deepEqual(row.files, [
    { path: 'src/code.ts', operation: 'read' },
    { path: 'src/code.ts', operation: 'changed' },
  ])
})
test('PM-041 does not invent a read when operation data is missing', (t) => {
  const a = scenario(t)
  fileEvent(a, 'commandExecution', 'example.js')
  a.sync()
  assert.equal(a.store.list()[0].files[0].operation, 'unknown')
})
test('PM-043 retains the test name, failure, and duration', (t) => {
  const a = scenario(t)
  a.sync()
  a.s.run('INSERT INTO checks VALUES(?,?,?,?)', a.run.id, 'smoke', 0, 18)
  a.sync()
  assert.ok(a.store.list()[0].evidence.includes('Failed · smoke · 18 ms'))
})
test('PM-043 a retry cannot inherit earlier evidence', (t) => {
  const { s, run, current, store, sync } = scenario(t)
  s.run('INSERT INTO checks VALUES(?,?,?,?)', run.id, 'smoke', 1, 18)
  finish(s, current(), 'failed')
  const retry = start(s, current(), 'Local')
  finish(s, current(), 'done', ['New result'])
  sync()
  assert.deepEqual(store.get('run-' + retry.id).evidence, [
    retry.id,
    'Previous attempt · ' + run.id,
    'Test · New result',
    'Git evidence unavailable',
    'Forecast · High',
  ])
})
function inference(t) {
  const a = scenario(t)
  const { call } = require('../out/mcp')
  finish(a.s, a.current(), 'failed')
  call(a.s, a.p.id, 'get_context', {})
  call(a.s, a.p.id, 'get_task', { id: a.task.id })
  const run = call(a.s, a.p.id, 'start_task', { id: a.task.id })
  const add = (changes = {}) =>
    call(a.s, a.p.id, 'add_task_note', {
      id: a.task.id,
      run: run.id,
      kind: 'Decision',
      note: 'Use the index.',
      reason: 'Reduce file reads.',
      alternative: 'Scan JSON.',
      ...changes,
    })
  return { ...a, add, run }
}
test('PM-044 links the decision and reason to the task, run, and event', (t) => {
  const a = inference(t)
  a.add()
  a.sync()
  const d = a.store.list().find((x) => x.category === 'Decisions')
  assert.equal(d.task, a.task.id)
  assert.equal(d.run, a.run.id)
  assert.match(d.summary, /Reduce file reads.[\s\S]*Scan JSON/)
  assert.equal(a.s.all('SELECT run FROM activity WHERE id=?', d.evidence[1])[0].run, a.run.id)
})
test('PM-044 prevents self-approval and rejects a stale run', (t) => {
  const a = inference(t)
  assert.throws(() => a.add({ state: 'Verified' }))
  assert.throws(() => a.add({ run: 'stale' }))
  a.add({ kind: 'Lesson' })
  a.sync()
  assert.equal(a.store.list().find((x) => x.category === 'Lessons learned').state, 'Inferred')
})
test('PM-045 links a failed attempt to a retry, its proposed correction, and the later test', (t) => {
  const a = inference(t)
  a.add({ kind: 'Lesson' })
  a.s.run('INSERT INTO checks VALUES(?,?,?,?)', a.run.id, 'later check', 1, 24)
  a.sync()
  const rows = a.store.list()
  const first = rows.find((r) => r.run !== a.run.id)
  const current = rows.find((r) => r.run === a.run.id && r.category === 'Task history')
  const lesson = rows.find((r) => r.category === 'Lessons learned')
  assert.match(first.summary, /Failed/)
  assert.ok(current.evidence.includes('Previous attempt · ' + first.run))
  assert.ok(current.evidence.includes('Proposed correction · ' + lesson.evidence[1]))
  assert.ok(current.evidence.includes('Passed · later check · 24 ms'))
})
test('PM-045 leaves an unconfirmed cause unknown', (t) => {
  const a = scenario(t)
  finish(a.s, a.current(), 'failed')
  a.sync()
  assert.ok(a.store.list()[0].evidence.includes('Cause · Unknown'))
})

test('A finding made before the first file change receives the final run paths', (t) => {
  const a = inference(t)
  a.add()
  a.sync()
  const decision = () => a.store.list().find((r) => r.category === 'Decisions')
  assert.deepEqual(decision().files, [])
  fileEvent(a, 'fileChange', 'raf.js')
  a.sync()
  assert.deepEqual(decision().files, [{ path: 'raf.js', operation: 'changed' }])
  assert.equal(decision().revision, 2)
})
