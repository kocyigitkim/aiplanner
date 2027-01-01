const test = require('node:test'),
  a = require('node:assert/strict')
const {
  referenceContext,
  SprintContext,
  reviewPath,
  reviewBundle,
  modelForTask,
  verifiedChecks,
  summarizeChecks,
} = require('../out/tokenPolicy')
const { defaults, freezeProfiles } = require('../out/agentProfiles')
const { Budget } = require('../out/roleUsage')
const { activity } = require('../out/roleMonitor')
const input = {
  files: ['raf.js'],
  requirements: 'Preserve the book title.',
  diff: '+++ b/raf.js\n@@ -1 +1 @@\n+return book.title',
  checks: [{ name: 'test', ok: true }],
  risk: 'low',
  evidenceFormat: 'Include criteria.',
}
const answer = {
  pass: true,
  security: true,
  quality: true,
  reason: 'Verified the title.',
  criteria: ['The title remained visible.'],
}
test('PM-227 route by risk and preserve the independent verdict', async () => {
  for (const [risk, roles] of [
    ['low', ['reviewer']],
    ['normal', ['tester', 'reviewer']],
    ['high', ['security', 'quality', 'reviewer']],
  ]) {
    const calls = []
    const out = await reviewBundle(
      async (role, stage, prompt) => {
        if (role === 'security') a.match(prompt, /missing security evidence/)
        else a.match(prompt, /Reject a missing check/)
        calls.push(role)
        return { session: role, text: JSON.stringify(answer) }
      },
      { ...input, risk },
      new Set(['developer']),
      (raw) => a.deepEqual(JSON.parse(raw), answer),
    )
    a.deepEqual(calls, roles)
    a.ok(out.reason)
  }
  a.equal(reviewPath('critical', input.files, input.diff), 'full')
  a.equal(reviewPath('low', input.files, input.diff, ['Check duplicate code.']), 'full')
  a.throws(() => reviewPath('low', ['auth.ts'], input.diff), /security/)
  a.throws(() => reviewPath('low', input.files, '+console.log(password)'), /security/)
})
test('PM-227 refuse a missing result, a reused session and a failed security check', async () => {
  for (const checks of [
    [],
    [{ name: 'test', ok: false }],
    [{ name: 'test', ok: true, output: '# skipped 2' }],
  ])
    a.throws(() => verifiedChecks(checks))
  a.deepEqual(verifiedChecks([...input.checks, ...input.checks]), ['test'])
  a.equal(summarizeChecks('ok 1 - title\n# pass 1\n# fail 0'), '1 passed · title')
  for (const [session, values] of [
    ['developer', {}],
    ['new', { security: false }],
    ['other', { quality: undefined }],
    ['review', { pass: false }],
  ]) {
    let calls = 0
    await a.rejects(
      reviewBundle(
        async () => {
          calls++
          return { session, text: JSON.stringify({ ...answer, ...values }) }
        },
        input,
        new Set(['developer']),
        () => {},
        true,
      ),
    )
    a.equal(calls, 1)
  }
})
test('PM-227 retry only a malformed evidence list in a fresh session', async () => {
  const stages = []
  await reviewBundle(
    async (r, s) => {
      stages.push(s)
      return { session: s, text: JSON.stringify(answer) }
    },
    { ...input, risk: 'normal' },
    new Set(),
    () => {
      if (stages.length === 2) throw Error('Check the number of results.')
    },
    true,
  )
  a.deepEqual(stages, ['Evidence', 'Independent review', 'Correct review evidence'])
})
test('PM-227 reuse guide selections and invalidate edited inputs', () => {
  const c = new SprintContext(),
    g = { text: 'Keep the contract.', required: true }
  a.deepEqual(c.guides('1', [g, g, { text: 'x'.repeat(4096), required: false }], 'scope'), [g.text])
  a.deepEqual(c.guides('1', [{ ...g, text: 'New rule.' }], 'scope'), ['New rule.'])
  a.deepEqual(c.guides('2', [], 'scope'), [])
  const s =
    'function readBook(){return readTitle()}\nfunction readTitle(){return 1}\nfunction other(){/*' +
    'x'.repeat(5000) +
    '*/}'
  const refs = referenceContext(
    { 'source.js': s, 'edit.js': s },
    { 'edit.js': 'readBook()' },
    'Task',
  )
  a.deepEqual(Object.keys(refs), ['source.js'])
  a.deepEqual(refs['source.js'].omitted, ['other'])
  a.equal(referenceContext({ s }, {}, 'unknown').s, s)
})
test('PM-227 honor profile selection, actual limits and call accounting', () => {
  const x = defaults(),
    p = x.roles.frontend
  p.model = 'primary'
  p.routineModel = 'small'
  p.routineEffort = 'low'
  p.tokens = 100
  a.equal(modelForTask(p, 'normal', true).model, 'small')
  a.equal(modelForTask(p, 'low', true).effort, 'low')
  a.equal(modelForTask(p, 'critical', true), p)
  a.equal(modelForTask(p, 'low', false), p)
  const project = structuredClone(x)
  project.roles.frontend.routineModel = 'other'
  a.throws(() => freezeProfiles(x, project))
  const j = {
      calls: [
        {
          role: 'Development',
          provider: 'Codex',
          specialist: 'frontend',
          tokens: 101,
          input: 90,
          cached: 60,
          output: 11,
        },
      ],
    },
    session = { jobs: [j], profiles: x }
  a.throws(() => new Budget().check(session, 'frontend'), /budget/)
  a.match(activity(session, j).requests[0], /Uncached input 30/)
})
test('PM-229 keep measured totals before shortening test names', () => {
  const rows = Array.from(
    { length: 36 },
    (_, i) => 'ok ' + (i + 1) + ' - ' + ('title ' + i + ' ').repeat(15),
  )
  const output = rows.join('\n') + '\n# tests 36\n# pass 36\n# fail 0\n# skipped 0'
  const summary = summarizeChecks(output)
  a.match(summary, /^36 passed, 0 failed, 0 skipped/)
  a.ok(summary.length <= 1800)
  a.ok(summary.includes('title 35'))
  a.doesNotMatch(summarizeChecks(output.replace('skipped 0', 'skipped 1')), /0 skipped/)
})
