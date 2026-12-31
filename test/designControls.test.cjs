const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { Store } = require('../out/store')
const { registry, defaults, saveDefinition } = require('../out/designRegistry')
const { planningData } = require('../out/planInputs')
const { taskDesign } = require('../out/design')
const { setting } = require('../out/studio')

function fixture(t) {
  const root = fs.mkdtempSync(join(require('node:os').tmpdir(), 'design-controls-'))
  fs.mkdirSync(join(root, 'other'))
  const db = join(root, 'test.sqlite')
  const s = new Store(db)
  const p = s.project(root, 'One').id
  const other = s.project(join(root, 'other'), 'Two').id
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { s, p, other, root, db }
}

test('PM-100 Keep the same revision in the planner and task after a reload', (t) => {
  const { s, p, other, root, db } = fixture(t)
  fs.writeFileSync(join(root, 'button.ts'), '')
  const first = saveDefinition(
    s,
    p,
    JSON.stringify({
      ...defaults,
      spacing: [8],
      components: [{ name: 'Button', source: 'button.ts', usage: 'Confirm', variants: [] }],
    }),
    '',
  )
  const next = new Store(db)
  try {
    const data = planningData(next, p)
    assert.equal(data.designRevision, first.revision)
    assert.ok(data.design.includes('button.ts'))
    assert.ok(taskDesign(next, { project: p, id: 'task' }).includes(data.designRevision))
    assert.deepEqual(registry(next, other).definition, defaults)
    assert.notEqual(data.designRevision, registry(next, other).revision)
  } finally {
    next.dispose()
  }
})
test('PM-100 Reject external sources and stale updates. Restore the previous system.', (t) => {
  const { s, p } = fixture(t)
  const save = (changes, old = '') =>
    saveDefinition(s, p, JSON.stringify({ ...defaults, ...changes }), old)
  const a = save({ radius: [4] })
  assert.throws(() =>
    save(
      { components: [{ name: 'Button', source: process.execPath, usage: 'Save', variants: [] }] },
      a.raw,
    ),
  )
  assert.throws(() => save({ radius: [8] }), /changed/)
  assert.equal(registry(s, p).revision, a.revision)
  const b = save({ radius: [8] }, a.raw)
  assert.notEqual(b.revision, a.revision)
  assert.equal(saveDefinition(s, p, setting(s, p, 'previousSystem'), b.raw).revision, a.revision)
})

const { designFindings } = require('../out/standards')
const { newFiles } = require('../out/designCompliance')
test('PM-101 Flag the three new violations without saving CSS text', () => {
  const diff = '+++ b/view.css\n+.view{color:#abacde;padding: 4px 13px;border-radius:17px;}'
  const r = designFindings(diff, defaults, 'Strict')
  assert.equal(r.issues.length, 3)
  assert.ok(r.issues.every((f) => f.startsWith('view.css · ')))
  assert.deepEqual(
    r.issues.map((f) => f.split(' · ')[1].split(' ')[0]),
    ['Color', 'Spacing', 'Corner'],
  )
  assert.doesNotMatch(JSON.stringify(r), /abacde|13px|17px/)
})
test('PM-101 Skip removed declarations and check protected paths and new files', (t) => {
  const { root } = fixture(t)
  const diff =
    '+++ b/view.css\n-color:red;\n+.box { color: var(--vscode-foreground);gap:4px 8px; border-radius:8px }'
  assert.deepEqual(designFindings(diff, defaults, 'Strict').issues, [])
  assert.deepEqual(
    designFindings('+++ b/keep/x.json', { ...defaults, protectedAreas: ['keep'] }, 'Strict').issues,
    ['Protected area · keep/x.json'],
  )
  fs.writeFileSync(join(root, 'panel.css'), '.view {padding: 3px;}')
  assert.match(
    designFindings(newFiles(root, ['panel.css']), defaults, 'Strict').issues[0],
    /panel.css · Spacing/,
  )
  assert.throws(() => newFiles(root, ['../outside.css']))
})

const { decodeCapture, compareScreens, saveBaseline } = require('../out/visualRegression')
function png(width, red, filter = 0) {
  const { deflateSync, crc32 } = require('node:zlib')
  function chunk(tag, data) {
    const b = Buffer.alloc(data.length + 12)
    b.writeUInt32BE(data.length)
    b.write(tag, 4)
    data.copy(b, 8)
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4)
    return b
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(1, 4)
  header[8] = 8
  header[9] = 2
  const raw = Buffer.alloc(1 + width * 3)
  raw[0] = filter
  raw[1] = red
  if (filter === 1) raw[4] = 256 - red
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
test('PM-102 Compare pixels across different PNG filters and isolate each screen', (t) => {
  const { s, p, other } = fixture(t)
  const matrix = ['light', 'dark', 'hc'].flatMap((theme) =>
    [320, 480, 1024].map((width) => ({ theme, width, ...decodeCapture(png(width, 3), width) })),
  )
  const first = compareScreens(s, p, 'home', matrix)
  assert.ok(first.changes.every((c) => c.result === 'No reference'))
  saveBaseline(s, p, first)
  const after = matrix.map(({ width, theme }) => ({
    width,
    theme,
    ...decodeCapture(png(width, theme === 'dark' && width === 480 ? 4 : 3, 1), width),
  }))
  const result = compareScreens(s, p, 'home', after)
  assert.deepEqual(
    result.changes.filter((c) => c.result !== 'Equal'),
    [{ theme: 'dark', width: 480, result: 'Changed' }],
  )
  for (const [id, name] of [
    [other, 'home'],
    [p, 'other'],
  ])
    assert.ok(compareScreens(s, id, name, after).changes.every((c) => c.result === 'No reference'))
  assert.throws(() => saveBaseline(s, p, first), /reference changed/)
})
test('PM-102 Reject a damaged image and retain the approved pixels', (t) => {
  const { s, p, root } = fixture(t)
  const { inspectAudit } = require('../out/standards')
  const screen = { theme: 'dark', width: 320, ...decodeCapture(png(320, 1), 320) }
  const before = compareScreens(s, p, 'home', [screen])
  saveBaseline(s, p, before)
  const bytes = png(320, 1)
  bytes[42] ^= 1
  fs.writeFileSync(join(root, 'bad.png'), bytes)
  const row = {
    theme: 'light',
    width: 320,
    overflow: false,
    trap: false,
    keyboard: true,
    focus: true,
    motion: true,
    contrast: 5,
    changed: false,
    file: 'bad.png',
    hash: require('../out/store').key(bytes.toString('base64')),
  }
  fs.writeFileSync(join(root, 'audit.json'), JSON.stringify({ screens: Array(9).fill(row) }))
  assert.throws(() => inspectAudit(root, 'audit.json', 'Strict'), /image changed/)
  assert.equal(compareScreens(s, p, 'home', [screen]).changes[0].result, 'Equal')
})

const { registerCapture, syncMemory } = require('../out/memoryCapture')
const { MemoryFiles } = require('../out/memoryFiles')
const { start, finish } = require('../out/tasks')
const { recordDesign } = require('../out/designMemory')
function reviewFixture(t) {
  const a = fixture(t),
    { s, p, root } = a
  registerCapture(s)
  const files = new MemoryFiles(root, () => true)
  const task = s.create(
    s.create(s.create(s.get(p, p), 'Phase'), 'Sprint'),
    'Keep the panel',
    '',
    'Check',
  )
  const run = start(s, task, 'Local')
  return { ...a, task, run, files, sync: () => assert.equal(syncMemory(s, p, files).failed, 0) }
}
test('PM-103 Keep review reasons and isolate projects. Ignore a missing source.', (t) => {
  const { s, p, other, task, run, files, sync } = reviewFixture(t)
  recordDesign(s, task, run.id, 'panel', 'rejected', 'The label is too small.')
  sync()
  finish(s, s.get(p, task.id), 'done', ['Checked'])
  recordDesign(s, task, run.id, 'panel', 'accepted', 'The label fits at 320 px.')
  sync()
  s.run('INSERT OR REPLACE INTO pm_memory_pending VALUES(?,1)', run.id)
  sync()
  const records = files.list().filter((r) => r.category === 'Design rules')
  assert.equal(records.length, 2)
  assert.ok(
    records.every(
      (r) =>
        r.task === task.id &&
        r.run === run.id &&
        r.evidence.includes('Design system revision · ' + registry(s, p).revision),
    ),
  )
  const data = planningData(s, p)
  assert.deepEqual(
    data.designDecisions.map((d) => [d.outcome, d.reason]),
    [
      ['accepted', 'The label fits at 320 px.'],
      ['rejected', 'The label is too small.'],
    ],
  )
  assert.equal(data.records.length, 0)
  assert.deepEqual(planningData(s, other).designDecisions, [])
  s.run("DELETE FROM activity WHERE tool='Design rejected'")
  assert.equal(planningData(s, p).designDecisions.length, 1)
  saveDefinition(s, p, JSON.stringify({ ...defaults, radius: [4] }), '')
  assert.equal(planningData(s, p).designDecisions.length, 0)
})
test('PM-103 Reject a blank reason and keep sensitive text out of memory', (t) => {
  const { s, p, task, run, sync } = reviewFixture(t)
  for (const reason of ['  ', 'password=sample'])
    assert.throws(() => recordDesign(s, task, run.id, 'view', 'rejected', reason))
  sync()
  assert.equal(s.all("SELECT id FROM activity WHERE source='Design review'").length, 0)
  assert.deepEqual(planningData(s, p).designDecisions, [])
})

const { sources, approve, currentDesign, verifySkillChecks } = require('../out/standards')
const { requireSkillCriteria } = require('../out/design')
function guidesFixture(t) {
  const a = fixture(t)
  const { s, p, root } = a
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = root
  t.after(() => {
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
  })
  const dir = join(root, 'skills')
  for (const name of ['interface-design', 'impeccable']) {
    fs.mkdirSync(join(dir, name, 'reference'), { recursive: true })
    fs.writeFileSync(
      join(dir, name, 'SKILL.md'),
      'name: ' + name + '\n## Controls\nKeep the native controls.',
    )
  }
  const guide = join(dir, 'impeccable/reference/audit.md')
  fs.writeFileSync(guide, '### 1. Contrast\nCheck the ratio.')
  const task = s.create(
    s.create(s.create(s.get(p, p), 'Phase'), 'Sprint'),
    'Review the panel',
    '',
    'Test',
  )
  return { ...a, guide, task, guides: sources(s, p) }
}
test('PM-104 Match approved guide versions to planning, task and audit evidence', (t) => {
  const { s, p, task, guides, guide } = guidesFixture(t)
  require('../out/studio').set(s, task.id, 'designBrief', 'Keep the panel.')
  approve(s, task)
  const plan = JSON.parse(require('../out/planInputs').planInput(s, p, 'Keep the panel.', guides))
  assert.equal(plan.skillChecks.length, 2)
  const rows = [
    { ui: true, criteria: ['Check one', 'Check two'] },
    { ui: false, criteria: [] },
  ]
  requireSkillCriteria(rows, guides)
  requireSkillCriteria(rows, guides)
  assert.equal(rows[0].criteria.length, 4)
  assert.equal(rows[1].criteria.length, 0)
  for (const c of plan.skillChecks) {
    assert.ok(taskDesign(s, task).includes(c.hash))
    assert.ok(rows[0].criteria.includes(c.criterion))
  }
  const screens = [{ theme: 'dark', width: 320, contrast: 5 }]
  const skillChecks = plan.skillChecks.map((c) => ({
    ...c,
    element: 'Save button',
    theme: 'dark',
    width: 320,
    value: c.check === 'spacing' ? 8 : 5,
  }))
  const verify = (checks) => verifySkillChecks(guides, defaults, { screens, skillChecks: checks })
  assert.equal(verify(skillChecks).length, 2)
  for (const invalid of [
    undefined,
    skillChecks.slice(1),
    [skillChecks[0], skillChecks[0]],
    [{ ...skillChecks[0], hash: 'old' }, skillChecks[1]],
    [{ ...skillChecks[0], value: 9 }, skillChecks[1]],
    [skillChecks[0], { ...skillChecks[1], value: 6 }],
  ]) {
    assert.throws(() => verify(invalid))
  }
  fs.appendFileSync(guide, ' New instructions.')
  assert.throws(() => currentDesign(s, task), /approval/)
})
test('PM-104 Keep ordinary tasks independent of the design checks', (t) => {
  const { s, p, task } = guidesFixture(t)
  assert.ok(!taskDesign(s, task).includes('skillChecks'))
  start(s, task, 'Local')
  assert.equal(finish(s, s.get(p, task.id), 'done', ['Test passed']).status, 'done')
})
