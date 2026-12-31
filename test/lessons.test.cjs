const test = require('node:test'),
  assert = require('node:assert/strict'),
  { rankLessons } = require('../out/memoryContext'),
  { fitPlan } = require('../out/planInputs')
test('Only three distinct failed runs produce a warning', () => {
  const rows = [1, 2, 3].map((n) => ({
    category: 'Lessons learned',
    state: 'Verified',
    id: 'm' + n,
    task: 't' + n,
    run: 'r' + n,
    revisions: [['src/a.ts', 'hash']],
    summary: 'Reset the filter.',
  }))
  const s = {
    all: (q) =>
      rows.map((r) =>
        q.includes('checks')
          ? { run: r.run, name: 'filter' }
          : { id: r.run, task: r.task, result: 'failed' },
      ),
  }
  const check = (a) => rankLessons(s, 'p', a, 'src/a.ts', true)
  assert.equal(check(rows.slice(1)).length, 0)
  assert.equal(check([rows[0], rows[0], rows[0]]).length, 0)
  assert.equal(check(rows).length, 1)
  assert.deepEqual(check(rows)[0].sources, [
    ['r1', 'm1'],
    ['r2', 'm2'],
    ['r3', 'm3'],
  ])
  rows[0].state = 'Outdated'
  assert.equal(check(rows).length, 0)
})
test('UTF-8 limits keep mandatory rules', () => {
  const input = { rule: 'Keep IDs.', lessons: ['📚'.repeat(20), 'OK'], warnings: [] }
  const result = fitPlan(input, 60)
  assert.ok(Buffer.byteLength(result) <= 60)
  assert.deepEqual(JSON.parse(result), { ...input, lessons: ['OK'] })
  assert.throws(() => fitPlan(input, 10), /Required bytes/)
})
