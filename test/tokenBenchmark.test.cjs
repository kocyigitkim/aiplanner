const test = require('node:test'),
  assert = require('node:assert/strict'),
  { compareUsage } = require('../out/tokenBenchmark'),
  { compareContext } = require('./tokenComparison.cjs')
test('Only comparable observations support a token claim', () => {
  const baseline = {
      task: 'a',
      model: 'fixture',
      revision: '1',
      provider: 'Codex',
      passed: true,
      tokens: 100,
    },
    optimized = { ...baseline, tokens: 80 }
  assert.equal(compareUsage([{ baseline, optimized }]).reductionPercent, 20)
  const excluded = [
    { model: 'other' },
    { provider: 'other' },
    { tokens: undefined },
    { passed: false },
    { task: 'b' },
    { revision: '2' },
  ].map((changes) => ({ baseline, optimized: { ...optimized, ...changes } }))
  excluded.push({ baseline: { ...baseline, tokens: 0 }, optimized })
  const result = compareUsage(excluded)
  assert.equal(result.unmatched, 7)
  assert.equal(result.reductionPercent, null)
  const c = compareContext()
  assert.ok(c.sameTask && c.repeatBytes < c.compactBytes && c.compactBytes < c.fullBytes)
})
