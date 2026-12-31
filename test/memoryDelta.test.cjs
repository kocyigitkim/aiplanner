const test = require('node:test'),
  assert = require('node:assert/strict'),
  { memoryDelta } = require('../out/memoryContext')
test('Memory cursors isolate projects and recover after restart', () => {
  const s = {},
    rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i), revision: 1 }))
  const a = memoryDelta(s, 'a', rows)
  rows[3].revision++
  const b = memoryDelta(s, 'a', rows, a.cursor)
  assert.deepEqual(b.records, [rows[3]])
  assert.equal(memoryDelta(s, 'a', rows, b.cursor).records.length, 0)
  assert.deepEqual(memoryDelta(s, 'a', rows.slice(1), b.cursor).removed, ['0'])
  const foreign = memoryDelta(s, 'b', [{ id: 'other' }], b.cursor)
  assert.deepEqual(foreign.records, [{ id: 'other' }])
  assert.deepEqual(foreign.removed, [])
  assert.equal(foreign.full, true)
  assert.equal(memoryDelta({}, 'a', rows, b.cursor).records.length, 10)
})
