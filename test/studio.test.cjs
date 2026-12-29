const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Store, transaction } = require('../out/store')
const { parseDraft, applyDraft, guard, set } = require('../out/studio')
const { snapshot, board } = require('../out/board')
const { git, checkpoint, isolate, mergeInfo } = require('../out/git')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'))
  const s = new Store(path.join(dir, 'data'))
  t.after(() => {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { s, dir, p: s.project(dir, 'demo') }
}
test('generated plan validation, dependencies, budget and escaping', (t) => {
  const { s, p } = fixture(t)
  const r = {
    phase: 'Faz',
    sprint: 'Sprint',
    title: '<script>',
    criteria: ['ok'],
    tests: 'run',
    minutes: 5,
    after: [],
  }
  assert.throws(() => parseDraft(JSON.stringify([{ ...r, after: [0] }])))
  applyDraft(s, p, parseDraft(JSON.stringify([r, { ...r, title: 'second', after: [0] }])))
  const snap = snapshot(s, p)
  assert.equal(snap.links.length, 1)
  assert.ok(!board(s, p).includes('<script>'))
  const i = snap.rows[0]
  set(s, i.parent, 'tokens', '10')
  s.run("INSERT INTO runs(id,task,source,started) VALUES('r',?,'test',0)", i.id)
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,summary) VALUES('a',?,'r','test','Tokens','10')",
    p.id,
  )
  assert.throws(() => guard(s, snap.rows[1]), /budget/)
})
for (const count of [1000, 10000])
  test('snapshot ' + count, (t) => {
    const { s, p } = fixture(t)
    const sprint = s.create(s.create(p, 'a'), 'b')
    transaction(s.db, () => {
      const stmt = s.db.prepare(
        "INSERT INTO items(id,project,parent,kind,title,created,updated,position) VALUES(?,?,?,'task','t',0,0,?)",
      )
      for (let n = 0; n < count; n++) stmt.run(String(n), p.id, sprint.id, n)
    })
    const before = performance.now()
    assert.equal(snapshot(s, sprint).rows.length, count)
    t.diagnostic(Math.round(performance.now() - before) + ' ms')
  })
test('checkpoint, clean worktree and merge conflict', async (t) => {
  const { dir } = fixture(t)
  const root = path.join(dir, 'repo')
  fs.mkdirSync(root)
  await git(root, 'init', '-q')
  await git(root, 'config', 'user.email', 'test@example.invalid')
  await git(root, 'config', 'user.name', 'Test')
  const write = async (d, value) => {
    fs.writeFileSync(path.join(d, 'file'), value)
    await git(d, 'add', 'file')
    await git(d, 'commit', '-qm', value)
  }
  await write(root, 'base')
  const cp = await checkpoint(root)
  const a = await isolate(root, dir, 'one', cp.head)
  await write(a.path, 'A')
  assert.ok((await mergeInfo(root, a.path, a.branch)).diff.includes('file'))
  await write(root, 'B')
  await assert.rejects(mergeInfo(root, a.path, a.branch))
})
test('calendar validation, graph revisions, cycle rejection and background report', async (t) => {
  const { s, p } = fixture(t)
  const { saveDates, editEdge } = require('../out/roadmap')
  const { backgroundReport } = require('../out/reportWorker')
  const { report } = require('../out/board')
  const sp = s.create(s.create(p, 'Phase'), 'Sprint')
  const a = s.create(sp, 'First'),
    b = s.create(sp, 'Second')
  assert.throws(() => saveDates(s, sp, '2027-02-29', '2027-03-01', ''))
  assert.throws(() => saveDates(s, sp, '2027-03-02', '2027-03-01', ''))
  saveDates(s, sp, '2027-03-01', '2027-03-05', '')
  assert.throws(() => saveDates(s, sp, '', '', ''))
  assert.match(board(s, p), /2027-03-05/)
  editEdge(s, p, a.id, b.id, b.version, false)
  assert.throws(() => editEdge(s, p, b.id, a.id, a.version, false), /Circular dependency/)
  assert.throws(() => editEdge(s, p, a.id, b.id, b.version, true))
  assert.equal(snapshot(s, p).links.length, 1)
  editEdge(s, p, a.id, b.id, s.get(p.id, b.id).version, true)
  assert.equal(snapshot(s, p).links.length, 0)
  assert.equal(await backgroundReport(s, sp), report(s, sp))
})
test('change service notices a second SQLite connection', async (t) => {
  const { s, p } = fixture(t)
  const { Changes } = require('../out/events')
  const bus = new Changes(s),
    other = new Store(s.path)
  t.after(() => {
    bus.dispose()
    other.dispose()
  })
  const changes = []
  bus.subscribe((e) => changes.push(e.kind))
  bus.emit({ kind: 'local', project: p.id })
  other.create(p, 'external')
  for (let n = 0; n < 40 && !changes.includes('external'); n++)
    await new Promise((r) => setTimeout(r, 50))
  assert.deepEqual(changes, ['local', 'external'])
})
test('design guidance is opt-in per plan and approved scope stays on UI tasks', (t) => {
  const { s, p, dir } = fixture(t)
  const {
    designMode,
    selected,
    guidance,
    parseDesign,
    taskDesign,
    designPrompt,
  } = require('../out/design')
  const { setting } = require('../out/studio')
  assert.equal(designMode(s, p.id), 'Strict')
  assert.throws(() => guidance(['impeccable'], dir), /impeccable/)
  set(s, p.id, 'designSkills', 'interface-design')
  const folder = path.join(dir, 'interface-design')
  fs.mkdirSync(folder)
  fs.writeFileSync(
    path.join(folder, 'SKILL.md'),
    '---\nname: interface-design\n---\n## Controls\nUse native components.',
  )
  const guide = guidance(selected(s, p.id), dir)
  assert.match(designPrompt(s, p.id, 'panel', guide), /Use native components/)
  const row = {
    phase: 'F',
    sprint: 'S',
    title: 'a',
    objective: 'goal',
    technical: 'technical',
    ui: true,
    criteria: ['one', 'two'],
    tests: 'test',
    minutes: 10,
    after: [],
  }
  const obj = {
    design: 'palette',
    wireframe: '<svg onload=bad()>',
    tasks: [row, { ...row, title: 'b', ui: false, after: [0] }],
  }
  assert.throws(() => parseDesign(JSON.stringify({ ...obj, wireframe: '' })))
  const { rows, brief } = parseDesign(JSON.stringify(obj))
  applyDraft(s, p, rows, brief)
  const [a, b] = snapshot(s, p).rows
  assert.match(taskDesign(s, a), /palette/)
  assert.match(a.description, /technical/)
  assert.equal(setting(s, b.id, 'designBrief'), '')
  assert.doesNotMatch(require('../out/details').details(s, a), /<svg onload=bad/)
  set(s, p.id, 'designSkills', 'off')
  assert.deepEqual(selected(s, p.id), [])
})
