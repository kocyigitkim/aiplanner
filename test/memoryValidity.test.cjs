const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs')
const { MemoryFiles } = require('../out/memoryFiles'),
  { RevisionIndex } = require('../out/memoryIndex'),
  { current, reviewMemory } = require('../out/memoryReview'),
  { validity } = require('../out/memoryTrace')
test('Only the changed or missing source becomes stale. A conflict retains both sources and the previous value.', (t) => {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-source-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const store = new MemoryFiles(root, () => true),
    s = { all: (q) => (q.includes('projects') ? [{ root }] : []), run() {} }
  const make = (id) => {
    fs.writeFileSync(root + '/' + id, id)
    return store.save({
      version: 1,
      id,
      revision: 1,
      task: 'task',
      run: 'run',
      recorded: Date.now(),
      category: 'Decisions',
      summary: 'Engine: ' + id,
      state: 'Observed',
      files: [{ path: id, operation: 'changed' }],
      revisions: new RevisionIndex(root).capture([id]),
      evidence: ['source-' + id],
    })
  }
  const a = make('alpha'),
    b = make('beta')
  const edit = reviewMemory(s, 'p', store, a, 'Edit', 'Engine: third')
  assert.equal(edit.state, 'Inferred')
  const rows = new MemoryFiles(root, () => true).list(),
    report = validity(rows[0], rows).join('\n')
  for (const part of [
    'Review the conflict',
    'source-alpha',
    'source-beta',
    'Replaces alpha@1',
    'Engine: alpha',
    'Engine: third',
  ])
    assert.ok(report.includes(part), part)
  fs.writeFileSync(root + '/alpha', 'new')
  assert.equal(current(s, 'p', edit).state, 'Outdated')
  assert.equal(current(s, 'p', b).state, 'Observed')
  fs.unlinkSync(root + '/alpha')
  assert.match(current(s, 'p', edit).reviewReasons[0], /missing/)
})
