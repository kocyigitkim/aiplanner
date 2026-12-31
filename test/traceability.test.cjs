const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store, key } = require('../out/store')
const { start, finish, proof } = require('../out/tasks')
const { captureTest, check, evidenceLinks } = require('../out/review')
const { details } = require('../out/details')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-proof-'))
  const s = new Store(path.join(root, 'db'))
  const p = s.project(root, 'Project').id
  const task = s.create(
    s.create(s.create(s.get(p, p), 'Phase'), 'Sprint'),
    'Check inputs',
    '',
    'First criterion|Second criterion',
  )
  const r = start(s, task, 'Local')
  const get = () => s.get(p, task.id)
  const write = (file, text) => fs.writeFileSync(path.join(root, file), text)
  for (const name of ['a.js', 'b.js', 'test.cjs']) write(name, '// ' + name)
  function link(n) {
    return captureTest(
      s,
      get(),
      r,
      n === 1 ? 'First criterion' : 'Second criterion',
      [n === 1 ? 'a.js' : 'b.js', 'test.cjs'],
      'node --test test.cjs',
    )
  }
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { s, p, root, r, get, write, link }
}
test('PM-117 Preserve two local links across a restart without Git', (t) => {
  const { s, r, get, link } = fixture(t)
  check(s, r, 'First test', 0, 25, link(1))
  check(s, r, 'Second test', 0, 30, link(2))
  const reopened = new Store(s.path)
  try {
    const rows = evidenceLinks(reopened, get(), r.id)
    assert.deepEqual(
      rows.map((x) => x.duration),
      [30, 25],
    )
    assert.equal(rows[0].criterion, key(r.task, 'Second criterion'))
    assert.notEqual(rows[0].digest, rows[1].digest)
    assert.ok(
      rows.every(
        (x) =>
          x.run === r.id &&
          x.state === 'Locally verified' &&
          x.exitCode === 0 &&
          x.command === 'node --test test.cjs' &&
          x.inputs.length === 2,
      ),
    )
    assert.match(details(reopened, get()), /Locally verified/)
  } finally {
    reopened.dispose()
  }
  finish(s, get(), 'done', ['First result', 'Second result'])
  assert.equal(evidenceLinks(s, get()).filter((x) => x.state === 'Approved').length, 2)
})
test('PM-117 Keep provider text separate from local verification', (t) => {
  const { s, r, get, link } = fixture(t)
  assert.throws(() => check(s, r, 'Test', 0, 2, { ...link(1), run: 'old' }))
  assert.throws(() => captureTest(s, get(), r, 'First criterion', ['a.js'], 'token=SECRET'))
  assert.equal(s.all('SELECT * FROM checks').length, 0)
  s.run('INSERT INTO proofs VALUES(?,?,?,?)', r.task, 'First criterion', 'Agent report', r.id)
  assert.equal(proof(s, get())['First criterion'], 'Agent report')
  assert.match(details(s, get()), /Reported/)
  assert.deepEqual(evidenceLinks(s, get()), [])
  check(s, r, 'Failure', 1, 25, link(2))
  assert.equal(evidenceLinks(s, get())[0].state, 'Failed')
})

const { impact } = require('../out/memoryImpact')
test('PM-118 Mark only the changed proof and keep both runs of the test', (t) => {
  const { s, r, get, link, write } = fixture(t)
  check(s, r, 'First', 0, 10, link(1))
  check(s, r, 'Second', 0, 12, link(2))
  write('a.js', '// changed')
  assert.deepEqual(
    impact(s, get()).outdated.map((x) => x.criterion),
    ['First criterion'],
  )
  assert.equal(evidenceLinks(s, get()).filter((x) => x.outdated).length, 1)
  assert.match(details(s, get()), /Outdated/)
  check(s, r, 'First', 0, 9, link(1))
  const rows = evidenceLinks(s, get())
  assert.equal(rows.length, 3)
  assert.equal(rows[0].state, 'Locally verified')
  assert.equal(rows[2].state, 'Outdated')
  assert.deepEqual(impact(s, get()).outdated, [])
  finish(s, get(), 'done', ['First result', 'Second result'])
  write('test.cjs', '// changed test')
  assert.equal(impact(s, get()).outdated.length, 2)
  assert.equal(get().status, 'done')
})
test('PM-118 Follow a moved input and detect a deletion', (t) => {
  const { s, r, root, get, link, write } = fixture(t)
  check(s, r, 'First', 0, 10, link(1))
  fs.mkdirSync(path.join(root, 'lib'))
  fs.renameSync(path.join(root, 'a.js'), path.join(root, 'lib/moved.js'))
  assert.equal(evidenceLinks(s, get())[0].inputs[0].currentPath, 'lib/moved.js')
  assert.deepEqual(impact(s, get()).outdated, [])
  write('lib/moved.js', '// revised')
  assert.deepEqual(impact(s, get()).outdated[0].paths, ['lib/moved.js'])
  fs.unlinkSync(path.join(root, 'lib/moved.js'))
  assert.equal(evidenceLinks(s, get())[0].state, 'Outdated')
  assert.match(details(s, get()), /Run the test again/)
})
