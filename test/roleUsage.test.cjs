const test = require('node:test'),
  a = require('node:assert/strict'),
  { charge, Budget } = require('../out/roleUsage'),
  { defaults } = require('../out/agentProfiles')
test('PM-219 separate provider totals and reserve remaining capacity', () => {
  const j = { attempts: 0 },
    x = { jobs: [j], profiles: defaults(), budget: 100 },
    b = new Budget()
  const add = (p, tokens) =>
    charge(j, { tokens, text: 'sensitive', session: 'a' }, p, 'Review', 10, 'reviewer')
  add('Codex', 20)
  add('Claude Code', 30)
  a.deepEqual(
    add('Codex', 10).map((r) => r.totalTokens),
    [30, 30],
  )
  a.equal(j.calls[0].text, undefined)
  const release = b.reserve(x, 'reviewer', 40)
  a.throws(() => b.reserve(x, 'frontend', 40), /budget/)
  release()
  b.reserve(x, 'frontend', 40)()
  add('Codex', undefined)
  a.throws(() => b.reserve(x, 'tester', 1), /missing/)
})
