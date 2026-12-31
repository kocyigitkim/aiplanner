const test = require('node:test'),
  assert = require('node:assert/strict'),
  { skillMetrics, outcomeReport } = require('../out/skillEvidence')
test('Four matched attempts show three first passes with separate denominators', () => {
  const base = { hash: 'one', domain: 'web', provider: 'Codex', selected: true, expected: true }
  const rows = [true, true, true, false].map((firstPass) => ({ ...base, firstPass }))
  rows[0].tokens = 0
  const metrics = skillMetrics([...rows, { ...base, hash: 'two' }, { ...base, selected: false }])
  assert.equal(metrics.length, 3)
  assert.deepEqual(metrics[0].firstPass, { value: 75, n: 4 })
  assert.equal(metrics[1].tokens.value, undefined)
  assert.equal(metrics[0].tokens.value, 0)
  assert.equal(metrics[2].accuracy.value, 0)
})
test('The offline report matches attempts by task and leaves the catalog unchanged', () => {
  const s = {
    all: (q, t, k) =>
      k === 'guides:r2'
        ? [
            {
              value: JSON.stringify([{ id: 'test#frontend-design', hash: 'one', required: false }]),
            },
          ]
        : [],
  }
  const lines = outcomeReport(
    s,
    ['r1', 'r2'].map((id, i) => ({
      id,
      task: 't',
      ended: 2,
      started: i,
      source: 'App Server',
      result: i ? 'done' : 'failed',
    })),
  )
  assert.equal(lines.length, 2)
  assert.match(lines[0], /Without guide.*Mean tokens Unavailable/)
  assert.match(lines[1], /With guide.*Rework 100%/)
})
