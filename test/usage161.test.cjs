const test = require('node:test'),
  assert = require('node:assert/strict')
const { compareTrials } = require('../out/tokenBenchmark')
test('Require complete evidence for two reversed pairs', () => {
  const trials = Array.from('ABBA', (variant, i) => {
    const session = {
      input_tokens: variant === 'A' ? 10 : 8,
      cached_input_tokens: 6,
      output_tokens: 2,
    }
    return {
      id: String(i),
      variant,
      session,
      calls: [session],
      task: 'Filter',
      revision: 'v1',
      model: 'Same',
      provider: 'Codex',
      passed: true,
      browser: true,
      evidence: true,
    }
  })
  assert.equal(compareTrials(trials).baseline, 24)
  assert.equal(compareTrials(trials).optimizedCached, 12)
  for (const change of [
    { passed: false },
    { browser: false },
    { evidence: false },
    { revision: 'v2' },
    { calls: [] },
    { variant: 'B' },
    { id: '1' },
  ])
    assert.throws(() => compareTrials([{ ...trials[0], ...change }, ...trials.slice(1)]))
  assert.throws(() => compareTrials(trials.slice(1)))
})

test('Keep test evidence separate from approval and preserve the active run', (t) => {
  const { Store } = require('../out/store'),
    { call } = require('../out/mcp')
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Books'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  t.after(() => s.dispose())
  const { id } = s.create(
    sp,
    'Search',
    require('../out/planScope').taskDescription(
      require('./planFixture.cjs'),
      '',
      'Show one result.|Keep the count.',
    ),
    'Show one result.|Keep the count.',
  )
  const context = (sections) => call(s, p.id, 'get_context', { work: id, sections })
  const first = context('new')
  assert.equal(context(first.task.sections).task.memory.unchanged, true)
  assert.doesNotMatch(first.task.executionInstructions, /request_handoff/)
  const run = call(s, p.id, 'start_task', { id, progress: 'compact' }).id
  const read = (args) => call(s, p.id, 'test_evidence', { id, run, ...args })
  assert.match(context('new').task.executionInstructions, /request_handoff/)
  const { evidenceId } = read({ log: 'Failure', exitCode: '1' })
  assert.equal(read({ evidenceId }).text, 'Failure')
  assert.throws(() => read({ evidenceId, run: 'other' }))
  assert.equal(s.get(p.id, id).status, 'running')
})
