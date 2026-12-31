const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const { Store } = require('../out/store'),
  { MemoryFiles } = require('../out/memoryFiles')
const { snapshot, gitChanges, symbolNames, changedLines, localFile } = require('../out/memoryGit')
const { scan, links, consumers, distinct } = require('../out/memoryGraph')
const { analyze, unexpected, forecast } = require('../out/memoryImpact')
const { reviewMemory, current } = require('../out/memoryReview')
const { contextFor, selectContext } = require('../out/memoryContext')
const { registerCapture, syncMemory } = require('../out/memoryCapture')
const {
  backup,
  readBackup,
  restore,
  componentRecords,
  importHistory,
} = require('../out/memoryTransfer')
const { call } = require('../out/mcp')
const { start, finish } = require('../out/tasks')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'impact-'))
  const write = (p, data) => fs.writeFileSync(path.join(root, p), data)
  const git = (...args) =>
    require('node:child_process').execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git('init', '-q')
  write('a.ts', "import './c'\nexport const a=1\n")
  write('b.ts', "import './a'\nimport './missing'")
  write('c.ts', "import './b'")
  write('old.ts', 'export const x=0')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Fixture')
  const s = new Store(':memory:'),
    p = s.project(root, 'Demo'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint'),
    task = s.create(sp, 'Change a.ts', '', 'Check')
  const files = new MemoryFiles(root, () => true)
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const sync = () => syncMemory(s, p.id, files)
  const invoke = (n, args = {}) => call(s, p.id, n, { ...args })
  return { s, p: p.id, root, files, write, git, task, sync, invoke }
}
test('PM-042 PM-048 Git rename, changed symbols, and baseline isolation', (t) => {
  const { root, git, write } = fixture(t)
  write('b.ts', 'pending')
  const base = snapshot(root)
  git('mv', 'old.ts', 'new.ts')
  write('a.ts', "import './c'\nexport const a=2\n")
  const r = gitChanges(root, base)
  assert.deepEqual(
    r.files
      .filter((f) => f.operation === 'renamed')
      .map((f) => f.path)
      .sort(),
    ['new.ts', 'old.ts'],
  )
  assert.ok(!r.files.some((f) => f.path === 'b.ts'))
  assert.deepEqual(
    symbolNames(
      [
        { name: 'a', start: 2, end: 2 },
        { name: 'z', start: 1, end: 1 },
      ],
      changedLines(root, base.head, 'a.ts'),
    ),
    ['a'],
  )
  assert.deepEqual(symbolNames([], []), [])
  assert.throws(() => localFile(root, '../secret'))
})
test('PM-046 PM-047 PM-049 PM-070 to PM-073 reverse paths, cycles, evidence and risk', (t) => {
  const { root, task } = fixture(t)
  const graph = scan(root, ['a.ts', 'b.ts', 'c.ts'])
  assert.deepEqual(graph.unresolved['b.ts'], ['./missing'])
  const routes = consumers(graph, ['a.ts'])
  assert.deepEqual(routes.get('c.ts'), ['a.ts', 'b.ts', 'c.ts'])
  assert.equal(routes.size, 3)
  const r = {
    revision: 1,
    task: 'other',
    state: 'Observed',
    run: 'r',
    id: 'id',
    files: [{ path: 'c.ts', operation: 'changed' }],
    evidence: ['Failed · npm test · 15 ms'],
  }
  assert.equal(distinct([r, r, { ...r, run: 'retry' }]).length, 2)
  assert.equal(links([r], 'c.ts')[0].task, 'other')
  assert.equal(links([r], undefined, task.id).length, 0)
  const report = analyze(task, [r], graph)
  assert.deepEqual(report.proposed, ['a.ts'])
  assert.deepEqual(report.observed, [])
  assert.equal(report.tests[0].source, 'id')
  assert.equal(report.risk, 'High')
  assert.deepEqual(report, analyze(task, [r], graph))
  const unknown = analyze({ ...task, title: 'No files' }, [], graph)
  assert.notEqual(unknown.risk, 'Low')
  assert.ok(
    unknown.factors.includes('Unknown change scope') &&
      unknown.factors.includes('No test evidence'),
  )
  assert.deepEqual(unexpected({ paths: ['a.ts'] }, ['a.ts', 'b.ts']), ['b.ts'])
})
test('PM-050 PM-051 PM-057 to PM-063 verified context, scoped MCP and stale decisions', (t) => {
  const { s, p, task, files, invoke, sync, write } = fixture(t)
  registerCapture(s)
  const id = task.id
  invoke('get_context')
  invoke('get_task', { id })
  assert.deepEqual(invoke('get_task_memory', { id }).records, [])
  const run = invoke('start_task', { id }).id
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,files) VALUES(?,?,?,'MCP','fileChange',?)",
    'file',
    p,
    run,
    '["a.ts"]',
  )
  const finding = {
    id,
    run,
    note: 'Change a.ts safely.',
    kind: 'Decision',
    reason: 'Keep callers.',
    alternative: 'Replace all.',
  }
  assert.throws(() => invoke('submit_memory', { ...finding, id: 'unknown' }))
  assert.throws(() => invoke('submit_memory', { ...finding, run: 'other' }))
  invoke('submit_memory', finding)
  assert.equal(sync().failed, 0)
  const r = files.list().find((r) => r.state === 'Inferred')
  assert.ok(r)
  assert.equal(contextFor(s, task), '')
  const verified = reviewMemory(s, p, files, r, 'Verify')
  assert.equal(invoke('get_task_memory', { id }).records[0].id, r.id)
  assert.ok(contextFor(s, task).includes(r.id))
  assert.deepEqual(selectContext([verified], task.title, id, 12), [])
  assert.throws(() => reviewMemory(s, p, files, r, 'Archive'))
  assert.throws(() => reviewMemory(s, p, files, { ...verified, evidence: [] }, 'Verify'))
  write('a.ts', 'changed')
  assert.equal(current(s, p, verified).state, 'Outdated')
  assert.ok(contextFor(s, task).includes(r.id))
  assert.ok(!contextFor(s, task).includes('Change a.ts safely.'))
  const edited = reviewMemory(s, p, files, current(s, p, verified), 'Edit', 'Change a.ts.')
  assert.equal(edited.state, 'Inferred')
  const rejected = reviewMemory(s, p, files, edited, 'Reject', 'No reference.')
  assert.throws(() => reviewMemory(s, p, files, rejected, 'Verify'))
  assert.equal(contextFor(s, task), '')
})
test('PM-064 to PM-067 PM-075 history, retry forecasts, scan cancellation, and recovery', async (t) => {
  const { s, p, task, files, root, sync, write } = fixture(t)
  const first = start(s, task, 'Local')
  finish(s, s.get(p, task.id), 'failed')
  assert.equal(importHistory(s, p, files).count, 1)
  assert.equal(importHistory(s, p, files).count, 0)
  const retry = start(s, s.get(p, task.id), 'Local')
  assert.notEqual(first.id, retry.id)
  write('extra.ts', 'new')
  finish(s, s.get(p, task.id), 'done', ['Test passed'])
  assert.equal(sync().failed, 0)
  const final = files.get('run-' + retry.id)
  assert.ok(final.evidence.includes('Outside scope · extra.ts'))
  assert.ok(!files.get('run-' + first.id).evidence.includes('Outside scope · extra.ts'))
  const raw = backup(files.list())
  await assert.rejects(componentRecords(root, p, () => true))
  assert.equal(backup(files.list()), raw)
  const components = await componentRecords(root, p, () => false)
  assert.ok(components.some((c) => c.evidence.includes('Imports · a.ts')))
  assert.throws(() => readBackup(raw.replace('Test passed', 'changed')))
  const restored = readBackup(raw)
  files.save({ ...final, revision: final.revision + 1, summary: 'Edited' })
  assert.throws(() => restore(root, restored, raw, () => true))
  restore(root, restored, backup(files.list()), () => true)
  assert.equal(backup(files.list()), raw)
})
test('PM-064 import preserves long acceptance evidence and rejects secret fields', (t) => {
  const { s, p, task, files } = fixture(t)
  start(s, task, 'Local')
  const proof = 'x'.repeat(663)
  finish(s, s.get(p, task.id), 'done', [proof])
  assert.equal(importHistory(s, p, files).count, 1)
  assert.ok(files.list()[0].evidence.includes('Check · ' + proof))
  assert.throws(() =>
    files.save({ ...files.list()[0], revision: 2, evidence: [proof + ' password=private'] }),
  )
})

test('Follow local HTML and CSS dependencies without collecting URL parameters', (t) => {
  const { root, write, task } = fixture(t)
  write(
    'index.html',
    `<!-- <script src="unused.js"></script> -->
 <script defer src="./raf.js?v=3#section"></script>
 <script src="https://host.example/third.js"></script>
 <link rel="stylesheet" href="/raf.css">`,
  )
  write('raf.css', '@import "./colors.css";')
  for (const file of ['raf.js', 'unused.js', 'colors.css', 'other.js']) write(file, '')
  const graph = scan(root, [
    'index.html',
    'raf.css',
    'colors.css',
    'raf.js',
    'unused.js',
    'other.js',
  ])
  assert.deepEqual(graph.imports['index.html'], ['raf.js', 'raf.css'])
  assert.deepEqual(graph.unresolved['index.html'], [])
  assert.deepEqual(consumers(graph, ['colors.css']).get('index.html'), [
    'colors.css',
    'raf.css',
    'index.html',
  ])
  const report = analyze({ ...task, title: 'Check raf.js and another.js' }, [], graph)
  assert.deepEqual(report.proposed, ['raf.js'])
  assert.deepEqual(report.chains, [['raf.js'], ['raf.js', 'index.html']])
})

test('Change requests link direct and indirect tasks without editing the plan', (t) => {
  const { s, p, task, files } = fixture(t)
  const { affected, requestLines, trace } = require('../out/memoryTrace')
  const sprint = s.get(p, task.parent),
    a = s.create(sprint, 'Consumer'),
    b = s.create(sprint, 'Dependencies'),
    c = s.create(sprint, 'Export')
  s.run('INSERT INTO dependencies VALUES(?,?)', b.id, a.id)
  s.run('INSERT INTO dependencies VALUES(?,?)', c.id, b.id)
  const targets = affected(s, task, [
    { item: task, field: 'criteria', after: 'Pass tests', related: [a.id, 'unknown'] },
  ])
  const entry = {
    version: 1,
    id: 'entry-test',
    run: 'entry',
    task: task.id,
    revision: 1,
    state: 'Observed',
    category: 'Change requests',
    summary: 'Update the checks.',
    request: { ref: 'CR-23', targets },
    files: [],
    evidence: [task.id],
  }
  files.save(entry)
  const read = () => requestLines(s, p, trace(s, c, files.list()).requests).join('\n')
  assert.match(read(), /CR-23/)
  assert.match(read(), /Before · Check/)
  assert.match(read(), /Proposed value · Pass tests/)
  assert.match(read(), /Review only · Depends on · Dependencies/)
  assert.equal(targets.length, 4)
  assert.equal(s.get(p, task.id).criteria, 'Check')
  s.edit(task, { criteria: 'Other' })
  assert.match(read(), /Task changed since/)
  s.edit(s.get(p, task.id), { criteria: 'Pass tests' })
  assert.match(read(), /Matches proposal/)
  assert.throws(() =>
    require('../out/memory').parseMemory({
      ...entry,
      request: { ref: 'CR', targets: [{ ...targets[0], after: 'password=bad' }] },
    }),
  )
})
test('Task snapshots keep the original design criteria and exclude rejected decisions', (t) => {
  const { s, p, task, files, sync } = fixture(t)
  registerCapture(s)
  const { set } = require('../out/studio')
  const { impact } = require('../out/memoryImpact')
  set(s, p, 'designRules', 'Use native controls.')
  const rule = files.save({
    version: 1,
    id: 'entry-rule',
    task: task.id,
    run: 'entry',
    revision: 1,
    state: 'Observed',
    category: 'Task rules',
    summary: 'Keep focus.',
    files: [],
    evidence: [task.id],
  })
  reviewMemory(s, p, files, rule, 'Verify')
  files.save({
    ...rule,
    id: 'entry-choice',
    category: 'Decisions',
    summary: 'Use tabs.\nReason · Space.',
  })
  files.save({ ...rule, id: 'entry-old', category: 'Decisions', state: 'Rejected' })
  const run = start(s, task, 'Local')
  set(s, p, 'designRules', 'Use icons.')
  sync()
  const saved = files.get('run-' + run.id).snapshot.join('\n')
  assert.match(saved, /Use native controls/)
  assert.match(saved, /Task rule · Verified · Keep focus/)
  const report = impact(s, task)
  assert.match(report.requirements.join('\n'), /Use icons/)
  assert.equal(report.decisions.length, 1)
  assert.match(report.decisions[0], /Reason · Space/)
})

test('Capture a planned new file without a Git index', (t) => {
  const { s, p, files, task, root, write, sync } = fixture(t)
  fs.rmSync(path.join(root, '.git'), { recursive: true })
  registerCapture(s)
  const item = s.edit(task, {
    description:
      'Expected files · New file: tests/filter-reset.test.cjs. Read a.ts. Ignore ../escape.js and .env.local.',
  })
  const report = require('../out/memoryImpact').impact(s, item)
  assert.deepEqual(report.proposed, ['tests/filter-reset.test.cjs', 'a.ts'])
  const run = start(s, item, 'Local')
  fs.mkdirSync(path.join(root, 'tests'))
  write('tests/filter-reset.test.cjs', '// test')
  finish(s, s.get(p, item.id), 'review')
  sync()
  const comparison = files.get('run-' + run.id).comparison.join('\n')
  assert.match(comparison, /Comparison unavailable/)
  assert.doesNotMatch(comparison, /Matches|Missed files|Extra predictions/)
  assert.deepEqual(files.get('run-' + run.id).files, [
    { path: 'tests/filter-reset.test.cjs', operation: 'created' },
  ])
})

test('Use the original requirements to check incomplete forecasts', (t) => {
  const { s, p, task, files, sync } = fixture(t)
  const { set } = require('../out/studio')
  registerCapture(s)
  const item = s.edit(task, {
    description:
      'Objective · Check filters.\nExpected files · New file: tests/new.cjs. Read-only references: tests/shelf.cjs.',
  })
  const run = start(s, item, 'Local')
  set(s, item.id, 'forecast:' + run.id, JSON.stringify({ risk: 'High', paths: [] }))
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,started,summary,files) VALUES('fixture',?,?,'Local','Edit',1,'Check',?)",
    p,
    run.id,
    JSON.stringify(['tests/new.cjs', 'tests/shelf.cjs']),
  )
  finish(s, s.get(p, item.id), 'review')
  sync()
  const row = files.get('run-' + run.id)
  assert.deepEqual(
    row.evidence.filter((e) => e.startsWith('Outside scope')),
    ['Outside scope · tests/shelf.cjs'],
  )
})

test('Show each criterion on a separate line and keep literal pipes in requirements', () => {
  const { reportRequirements } = require('../out/memoryTrace')
  const fields = [
    'Requirements · Objective · Test A | B',
    'Acceptance criteria · First| Second\nThird',
  ]
  assert.deepEqual(reportRequirements(fields), [
    'Objective · Test A | B',
    '',
    'Acceptance criteria',
    '  1. First',
    '  2. Second',
    '  3. Third',
    '',
  ])
  assert.equal(fields[1], 'Acceptance criteria · First| Second\nThird')
})

test('PM-084 Compare the final task diff once and exclude unrelated changes', (t) => {
  const { s, p, root, write, files, task, git, sync } = fixture(t)
  registerCapture(s)
  const item = s.edit(task, {
    title: 'Compare isolated paths',
    description: 'Expected files · old.ts, matched.ts, unused.ts',
  })
  const head = git('rev-parse', 'HEAD').toString().trim()
  write('b.ts', 'dirty')
  const run = start(s, item, 'Local')
  git('mv', 'old.ts', 'new.ts')
  write('matched.ts', 'export const found=1')
  fs.unlinkSync(path.join(root, 'c.ts'))
  write('separate.ts', 'unrelated')
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,started,summary,files) VALUES('owned',?,?,'Local','Edit',1,'Check',?)",
    p,
    run.id,
    JSON.stringify(['new.ts', 'matched.ts', 'c.ts']),
  )
  const staged = git('diff', '--cached', '--name-status')
  finish(s, s.get(p, item.id), 'review')
  write('unused.ts', 'late')
  assert.equal(sync().failed, 0)
  const row = files.get('run-' + run.id)
  assert.deepEqual(row.comparison, [
    'Base · ' + head,
    'Matches · 2 · Missed files · 1 · Extra predictions · 1',
    'Match · matched.ts',
    'Match · old.ts → new.ts',
    'Missed · c.ts',
    'Extra · unused.ts',
    'Excluded changes without a task event · 1',
  ])
  assert.ok(row.files.some((f) => f.path === 'c.ts' && f.operation === 'deleted'))
  assert.ok(!row.files.some((f) => ['separate.ts', 'b.ts', 'unused.ts'].includes(f.path)))
  finish(s, s.get(p, item.id), 'done', ['Verified'])
  assert.equal(sync().failed, 0)
  assert.deepEqual(files.get(row.id).comparison, row.comparison)
  assert.deepEqual(git('diff', '--cached', '--name-status'), staged)
})

test('PM-084 Discard totals if two runs share a folder or the Git base is missing', (t) => {
  for (const overlap of [true, false]) {
    const { s, p, root, task, sync, files, write } = fixture(t)
    registerCapture(s)
    const run = start(s, task, 'Local')
    if (overlap) {
      const other = s.create(s.get(p, task.parent), 'Other work', '', 'Check')
      s.run(
        "INSERT INTO runs(id,task,source,started) VALUES('other',?,'Local',?)",
        other.id,
        Date.now(),
      )
    } else fs.rmSync(path.join(root, '.git'), { recursive: true })
    write('a.ts', 'changed')
    finish(s, s.get(p, task.id), 'review')
    assert.equal(sync().failed, 0)
    const row = files.get('run-' + run.id)
    assert.equal(row.comparison.length, 1)
    assert.match(row.comparison[0], /^Comparison unavailable/)
    assert.deepEqual(row.files, [])
  }
})

test('PM-084 Identify a unique move before staging and keep ambiguous paths separate', (t) => {
  const { root, git, write } = fixture(t)
  const base = snapshot(root)
  fs.renameSync(path.join(root, 'old.ts'), path.join(root, 'replacement.ts'))
  const status = git('status', '--porcelain')
  assert.deepEqual(gitChanges(root, base).renames, [['old.ts', 'replacement.ts']])
  assert.deepEqual(git('status', '--porcelain'), status)
  write('duplicate.ts', 'export const x=0')
  assert.deepEqual(gitChanges(root, base).renames, [])
})
