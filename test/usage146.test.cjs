const test = require('node:test'),
  assert = require('node:assert/strict')
const { codexUsage, compareUsage } = require('../out/tokenBenchmark')
test('Count input and output once and exclude incomplete sessions', () => {
  const event = {
    type: 'turn.completed',
    usage: {
      input_tokens: 100,
      cached_input_tokens: 70,
      output_tokens: 15,
      reasoning_output_tokens: 5,
    },
  }
  assert.deepEqual(codexUsage([event]), {
    input: 100,
    cached: 70,
    uncached: 30,
    output: 15,
    tokens: 115,
  })
  for (const events of [
    [],
    [event, event],
    [event, { type: 'turn.failed' }],
    ...[undefined, 101, -1, '10', 1.5].map((cached_input_tokens) => [
      { ...event, usage: { ...event.usage, cached_input_tokens } },
    ]),
  ]) {
    const result = codexUsage(events)
    assert.equal(result, undefined)
    const a = {
      provider: 'Codex',
      model: 'fixture',
      task: 'Audit',
      revision: 'revision',
      passed: true,
      tokens: 115,
    }
    assert.equal(
      compareUsage([{ baseline: a, optimized: { ...a, tokens: result?.tokens } }]).matched,
      0,
    )
  }
})
test('Exclude repeated sessions and revisions that do not match', () => {
  const { liveUsage } = require('./liveUsage.cjs')
  const run = (id, revision = 'v1') => ({
    task: 'Edit',
    revision,
    model: 'test',
    passed: true,
    events: [
      { type: 'thread.started', thread_id: id },
      {
        type: 'turn.completed',
        usage: { input_tokens: 50, cached_input_tokens: 25, output_tokens: 4 },
      },
    ],
  })
  const report = liveUsage([
    { baseline: run('a'), optimized: run('b') },
    { baseline: run('a'), optimized: run('c') },
    { baseline: run('d'), optimized: run('e', 'v2') },
  ])
  assert.equal(report.summary.matched, 1)
  assert.equal(report.summary.unmatched, 2)
  assert.equal(report.rows[0].optimized.uncached, 25)
})
