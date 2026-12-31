const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { start } = require('../out/tasks'),
  { saveUsage, parseRates, usageSummary } = require('../out/usage'),
  { report } = require('../out/board'),
  { set } = require('../out/studio')
test('The report excludes unmeasured runs from totals and separates cached input', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const runs = ['A', 'B', 'C'].map((title) => start(s, s.create(sp, title), 'Local'))
  for (const r of runs.slice(0, 2))
    saveUsage(s, r, {
      provider: 'Codex',
      model: 'fixture',
      inputTokens: 80,
      cachedInputTokens: 20,
      outputTokens: 20,
      totalTokens: 100,
    })
  assert.equal(usageSummary(s, [...runs, runs[0]]).total, 200)
  assert.match(report(s, p), /2\/3 runs · Missing reports · 1/)
  assert.match(report(s, p), /Estimated cost · Unavailable/)
  const raw = JSON.stringify({ 'Codex/fixture': { input: 2, cached: 1, output: 4 } })
  set(s, p.id, 'tokenRates', raw)
  assert.match(report(s, p), /USD 0\.000440/)
  assert.throws(() => parseRates('{"Codex/a":{}}'))
})
