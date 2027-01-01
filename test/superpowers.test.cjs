const test = require('node:test'),
  assert = require('node:assert/strict')
const { redact } = require('../out/securityReview')
const { workflow, superpowers, specification, finalReview } = require('../out/superpowers')
const { develop, independent } = require('../out/roleScheduler')
const o = require('../out/orchestrator')
const { defaults } = require('../out/agentProfiles')
const { isolated } = require('../out/agentIsolation')
const { DatabaseSync } = require('node:sqlite')
const reply = (session, data) => ({ session, text: JSON.stringify(data) })
test('PM-223 retain the default and stop on missing implementation context', async () => {
  assert.equal(o.session('p', [], 'Autonomous', defaults()).superpowers, false)
  for (const status of ['BLOCKED', 'NEEDS_CONTEXT', 'DONE_WITH_CONCERNS']) {
    const call = superpowers(async () => reply('a', { status, summary: 'Missing context' }))
    await assert.rejects(call('frontend', 'Development', 'task'), /Missing context/)
  }
})
test('PM-223 reject a reused session and stop before quality on a mismatch', async () => {
  for (const [session, pass] of [
    ['writer', true],
    ['review', false],
    ['review', 'true'],
  ]) {
    const stages = []
    const call = superpowers(async (r, stage) => {
      stages.push(stage)
      return reply(session, { pass, reason: 'Check line 1.' })
    })
    await assert.rejects(async () => {
      await specification(call, 'Keep the label.', '-label', new Set(['writer']))
      await independent(call, 'quality', '-label')
    }, /separate specification|rejected/)
    assert.deepEqual(stages, ['Specification review'])
  }
})
const cases = [
  {
    role: 'database',
    file: 'latest.sql',
    before: 'SELECT id FROM records;',
    task: 'Return one SQLite SELECT statement for records(id INTEGER PRIMARY KEY, active INTEGER, score INTEGER). Return only id. Select active = 1. Exclude null scores. Order by descending score and then ascending id. Return at most two rows.',
    inputs: [
      [],
      [[1, 0, 9]],
      [[1, 1, null]],
      [
        [2, 1, 5],
        [1, 1, 5],
      ],
      [
        [1, 1, 2],
        [2, 1, 4],
        [3, 1, 3],
      ],
      [
        [1, 0, 9],
        [2, 1, -1],
        [3, 1, null],
      ],
    ],
    expected: [[], [], [], [1, 2], [2, 3], [2]],
  },
  {
    role: 'database',
    file: 'totals.sql',
    before: 'SELECT id FROM records;',
    task: 'Return one SQLite SELECT statement for records(id INTEGER PRIMARY KEY, active INTEGER, score INTEGER). Return one column named total. Sum the positive scores of active = 1 rows. Return zero if there are no positive scores.',
    inputs: [
      [],
      [[1, 0, 5]],
      [[1, 1, null]],
      [
        [1, 1, -2],
        [2, 1, 4],
      ],
      [
        [1, 1, 2],
        [2, 1, 2],
      ],
      [
        [1, 0, 4],
        [2, 1, 8],
        [3, 1, 3],
      ],
    ],
    expected: [[0], [0], [0], [4], [4], [11]],
  },
]
function score(c, sql) {
  if (
    !/^\s*SELECT\s+[\w\s(),.*=<>+-]+;?\s*$/i.test(sql) ||
    /\b(?:with|join|randomblob|zeroblob|load_extension|pragma|sqlite_schema)\b/i.test(sql) ||
    sql.length > 500
  )
    return 0
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE records(id INTEGER PRIMARY KEY,active INTEGER,score INTEGER)')
    const q = db.prepare(sql)
    const col = c.file === 'latest.sql' ? 'id' : 'total'
    if (q.columns().length !== 1 || q.columns()[0].name !== col) return 0
    return c.inputs.filter((rows, k) => {
      db.exec('DELETE FROM records')
      for (const row of rows) db.prepare('INSERT INTO records VALUES(?,?,?)').run(...row)
      return JSON.stringify(q.all().map((r) => r[col])) === JSON.stringify(c.expected[k])
    }).length
  } catch {
    return 0
  } finally {
    db.close()
  }
}
test('PM-223 detect incomplete filters and aggregates', () => {
  assert.equal(
    score(
      cases[0],
      'SELECT id FROM records WHERE active=1 AND score IS NOT NULL ORDER BY score DESC,id LIMIT 2',
    ),
    6,
  )
  assert.equal(
    score(
      cases[1],
      'SELECT COALESCE(SUM(score),0) AS total FROM records WHERE active=1 AND score>0',
    ),
    6,
  )
  for (const c of cases) assert.ok(score(c, c.before) < 6)
})
async function compare(c, enabled) {
  const runs = [],
    start = Date.now(),
    profiles = defaults()
  const request = async (role, stage, text) => {
    const t = Date.now()
    const r = await isolated(
      { bin: 'codex', signal: AbortSignal.timeout(90000), text },
      profiles.roles[role],
    )
    assert.ok(r.tokens > 0)
    runs.push({
      role,
      stage,
      tokens: r.tokens,
      cached: r.cached,
      output: r.output,
      model: r.selectedModel,
      ms: Date.now() - t,
    })
    return { ...r, text: r.text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, '') }
  }
  const call = enabled ? superpowers(request) : request
  let content
  const work = [
    {
      role: c.role,
      files: [c.file],
      skills: [],
      guard: {
        read: () => c.before,
        apply(edits) {
          assert.equal(edits.length, 1)
          assert.equal(edits[0].path, c.file)
          content = edits[0].content
        },
      },
    },
  ]
  const used = await develop({ work }, call, c.task, '', () => {})
  const diff = [
    '--- a/' + c.file,
    '+++ b/' + c.file,
    '@@ -1 +1,' + content.trim().split('\n').length + ' @@',
    '-' + c.before,
    ...content
      .trim()
      .split('\n')
      .map((s) => '+' + s),
  ].join('\n')
  const passed = score(c, content)
  const evidence = await call(
    'tester',
    'Evidence',
    'Summarize the results in one sentence. The host passed ' +
      passed +
      ' of 6 SQLite checks.\n' +
      c.task +
      '\n' +
      diff,
  )
  used.add(evidence.session)
  const decisions = []
  const context = {
    requirements: c.task,
    checks: [
      {
        name:
          'SQLite · ' +
          passed +
          ' of 6 cases passed. Inputs and expected rows: ' +
          JSON.stringify(c.inputs.map((input, i) => [input, c.expected[i]])),
        ok: passed === 6,
      },
    ],
    observations: [evidence.text],
  }
  let accepted = false
  try {
    if (enabled)
      decisions.push({
        role: 'specification',
        reason: await specification(call, c.task, diff, used),
      })
    for (const r of ['security', 'quality']) {
      const answer = await independent(call, r, diff, context)
      assert.ok(answer.session && !used.has(answer.session))
      used.add(answer.session)
      decisions.push({ role: r, reason: redact(JSON.parse(answer.text).reason).slice(0, 500) })
    }
    const q = o.reviewRequest(
      { text: (enabled ? finalReview : '') + c.task + '\n' + evidence.text },
      diff,
    )
    const v = await call('reviewer', enabled ? 'Final review' : 'Review', q.text)
    assert.ok(!used.has(v.session))
    const verdict = o.verdict(v, [...used][0])
    accepted = verdict.ok
    decisions.push({ role: 'final', reason: redact(verdict.reason).slice(0, 500) })
  } catch (e) {
    if (!/review rejected|Verify the requirements and run all checks/i.test(e.message)) throw e
    decisions.push({ role: runs.at(-1).role, reason: redact(e.message).slice(0, 500) })
  }
  console.log(
    'PM224 ' +
      JSON.stringify({
        file: c.file,
        enabled,
        passed,
        accepted,
        decisions,
        ms: Date.now() - start,
        tokens: runs.reduce((sum, r) => sum + r.tokens, 0),
        runs,
      }),
  )
}
if (process.env.PM_SUPERPOWERS_LIVE === '1')
  test('PM-223 live Codex pairs', async () => {
    for (const [i, c] of cases.entries())
      for (const enabled of i ? [true, false] : [false, true]) await compare(c, enabled)
  })
test('PM-224 select the workflow per task and retain fixed choices', () => {
  const auto = { autoReview: true }
  for (const base of ['low', 'normal']) {
    for (const forecast of ['Low', 'Medium'])
      assert.equal(workflow(auto, base, forecast).enabled, false)
    for (const forecast of ['High', 'Unknown', undefined, 'invalid']) {
      const result = workflow(auto, base, forecast)
      assert.equal(result.enabled, false)
      assert.equal(result.needsSpec, true)
      assert.equal(result.risk, 'high')
      assert.equal(
        o.permissions({ policy: 'Autonomous', automatic: true }, result.risk).accept,
        false,
      )
    }
  }
  assert.ok(workflow(auto, 'high', 'Low').needsSpec)
  assert.ok(workflow(auto, 'low', 'Low', true).needsSpec)
  assert.ok(workflow({ superpowers: true }, 'low', 'Low').enabled)
  assert.equal(workflow({}, 'high', 'High').enabled, false)
  assert.equal(workflow(auto, 'low', 'Low').enabled, false)
})
test('PM-224 send approved criteria and check results without raw output', async () => {
  const context = {
    requirements: cases[0].task,
    checks: [{ name: 'test:integration', ok: true, output: 'private output' }],
    observations: ['Six checks passed.'],
  }
  const call = async (role, stage, text) => {
    assert.equal(role, 'quality')
    assert.ok(text.includes('Exclude null scores.'))
    assert.match(text, /test:integration/)
    assert.doesNotMatch(text, /private output/)
    return reply('q', { pass: false, reason: 'The tie order is incorrect.' })
  }
  for (const run of [call, superpowers(call)]) {
    await assert.rejects(independent(run, 'quality', '+ORDER BY id DESC', context), /tie order/)
  }
  for (const checks of [[], [{ name: 'test', ok: false }]]) {
    await assert.rejects(
      independent(call, 'quality', '+SELECT id', { ...context, checks }),
      /Verify the requirements/,
    )
  }
})

test('PM-225 route author filters by file scope and retain the visual gate', () => {
  const item = {
    title: 'Filter records by author',
    description: 'Objective · Search book titles and authors.\nExpected files · raf.js, index.html',
  }
  const base = o.risk(item)
  assert.equal(base, 'normal')
  assert.equal(
    base,
    o.risk({
      ...item,
      title: 'Filter by writer',
      description: 'Expected files · raf.js, index.html',
    }),
  )
  assert.equal(workflow({ autoReview: true }, base, 'Medium').enabled, false)
  const files = o.resources(item)
  const visual = o.boundaries(files, files, false).human
  assert.equal(visual, true)
  assert.equal(workflow({ autoReview: true }, base, 'Medium', visual).risk, 'high')
  assert.equal(o.risk({ ...item, description: 'Expected files · author.js' }), 'low')
  for (const title of [
    'Author credentials',
    'OAuth',
    'Authentication',
    'Authorize an author',
    'Author permission',
    'Author migration',
    'AUTH',
    'Reauthorization',
  ]) {
    assert.equal(o.risk({ ...item, title }), 'high', title)
  }
})
test('PM-225 use consistent access checks in the impact and security reports', () => {
  const { analyze } = require('../out/memoryImpact')
  const { securityChecks } = require('../out/securityReview')
  for (const [file, protectedFile] of [
    ['author.js', false],
    ['src/authors/list.ts', false],
    ['book_author.ts', false],
    ['auth.ts', true],
    ['oauth.ts', true],
    ['authentication.js', true],
    ['authorization.js', true],
    ['authors/credentials.js', true],
    ['author-auth.ts', true],
  ]) {
    const report = analyze(
      { id: 'task', title: 'Read a book', description: '' },
      [],
      { imports: { [file]: [] }, unresolved: {} },
      [file],
    )
    assert.equal(report.factors.includes('Protected file'), protectedFile, file)
    assert.equal(securityChecks([file]).includes('Access control'), protectedFile, file)
  }
})
test('PM-226 escalate critical work and retain protected review on late changes', () => {
  const auto = { autoReview: true }
  for (const base of ['low', 'normal']) {
    const route = workflow(auto, base, 'Medium')
    assert.equal(route.needsSpec, false)
    const late = workflow(auto, base, 'Medium', true)
    assert.ok(late.needsSpec && !late.enabled)
  }
  for (const title of ['Critical backup restore', 'Drop table records', 'Delete production data']) {
    const base = o.risk({ title, description: 'Expected files · raf.js' })
    assert.equal(base, 'critical')
    for (const mode of [auto, {}, { superpowers: true }]) {
      const route = workflow(mode, base, 'Low', true)
      assert.ok(route.enabled && route.needsSpec)
      assert.equal(route.risk, 'critical')
      assert.equal(
        o.permissions({ policy: 'Autonomous', automatic: true }, route.risk).accept,
        false,
      )
    }
  }
  assert.equal(workflow(auto, 'low', 'Critical').risk, 'critical')
})
test('PM-226 use one native call per step and stop before writes on missing context', async () => {
  const { nativeAgents } = require('../out/roleScheduler')
  const messages = []
  const call = nativeAgents(async (r, s, t) => {
    messages.push(t)
    return reply('session', { status: 'NEEDS_CONTEXT', summary: 'Missing contract.' })
  })
  for (const stage of ['Development', 'Repair'])
    await assert.rejects(call('backend', stage, 'Task'), /Missing contract/)
  await call('quality', 'Review', 'Task')
  await call('tester', 'Evidence', 'Task')
  assert.equal(messages.length, 4)
  assert.match(messages[0], /file scope/)
  assert.match(messages[2], /extra behavior/)
  assert.match(messages[3], /host results/)
})
