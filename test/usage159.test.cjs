const test = require('node:test'),
  assert = require('node:assert/strict')
const { measureCalls } = require('../out/tokenBenchmark')
test('Reconcile all calls with session totals', () => {
  const row = (input_tokens, cached_input_tokens, output_tokens) => ({
    input_tokens,
    cached_input_tokens,
    output_tokens,
  })
  const a = row(10, 2, 1),
    b = row(14, 10, 2),
    s = row(24, 12, 3)
  const r = measureCalls([a, b], s)
  assert.equal(r.rows[1].growth, 4)
  assert.equal(r.totals.cached, 12)
  assert.equal(r.totals.uncached, 12)
  for (const calls of [[a], [{}], [row(1, 2, 3)], [{ ...s, total_tokens: 29 }]])
    assert.throws(() => measureCalls(calls, s))
})
