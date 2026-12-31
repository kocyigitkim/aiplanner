const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { Store } = require('../out/store')
const { set } = require('../out/studio')
const { taskSnapshot } = require('../out/memoryTrace')
const { taskDesign } = require('../out/design')
const { sourceContext } = require('../out/sourceContext')

function fixture(t) {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-context-'))
  const s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const project = s.project(root, 'Books')
  const sprint = s.create(s.create(project, 'Phase'), 'Sprint')
  const item = s.create(
    sprint,
    'Filter records',
    'Expected files · view.js\nDesign criteria · Keep all controls unchanged.',
  )
  return { s, item: s.get(project.id, item.id), root }
}

test('Keep Strict limits without loading optional design guides for behavior changes', (t) => {
  const { s, item } = fixture(t)
  const snapshot = (i) => taskSnapshot(s, i, []).join('\n')
  assert.doesNotMatch(snapshot(item), /Design skills/)
  assert.match(snapshot(item), /Design limits · Strict/)
  assert.match(taskDesign(s, item), /Skip optional design/)
  for (const title of ['Change the layout', 'Verify contrast', 'Use impeccable', 'Edit view.css']) {
    assert.match(snapshot({ ...item, title }), /Design skills/)
  }
  set(s, item.id, 'designBrief', 'Keep the heading.')
  assert.match(snapshot(item), /Design skills/)
  assert.match(taskDesign(s, item), /Keep the heading/)
})

test('Reuse only complete retained batches from the same file revision and task', (t) => {
  const { s, root, item } = fixture(t)
  const read = (names, saved, task = item) => sourceContext(s, task, 'view.js', names, saved)
  const file = root + '/view.js'
  fs.writeFileSync(file, 'function a(){return b()}\nfunction b(){return 2}')
  const batch = read('a,b')
  assert.equal(read('b', batch.digest).unchanged, true)
  assert.equal(read('b,a', batch.digest).unchanged, true)
  assert.ok(read('a').text)
  assert.ok(read('a', batch.digest, { ...item, id: 'new' }).text)
  assert.ok(read('a', read('a,missing').digest).text)
  fs.writeFileSync(file, 'function a(){return b()}\nfunction b(){return 3}')
  assert.match(read('b', batch.digest).text, /return 3/)
})

test('Apply a shared UTF-8 byte limit without cutting a character', (t) => {
  const { s, root, item } = fixture(t)
  const text = 'function a(){return "🌿é"}\nfunction b(){}'
  fs.writeFileSync(root + '/view.js', text)
  for (const size of [22, 23, 24, 25, 26, 30, 40]) {
    const data = sourceContext(s, item, 'view.js', 'a,b', undefined, size)
    const value = data.functions.map((f) => f.text).join('')
    assert.ok(Buffer.byteLength(value) <= size)
    assert.ok(!value.includes('�'))
    assert.ok(data.functions.some((f) => f.truncated))
  }
})
