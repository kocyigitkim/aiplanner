const test = require('node:test'),
  assert = require('node:assert/strict'),
  o = require('../out/orchestrator'),
  fs = require('node:fs'),
  cp = require('node:child_process'),
  path = require('node:path'),
  tmp = () => fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pm-orch-'))
test('PM-162', async () => {
  const x = o.session('p', [])
  assert.equal(x.phase, 'Ready')
  o.transition(x, 'Running')
  o.transition(x, 'Stopped')
  assert.throws(() => o.transition(x, 'Running'))
})
test('PM-163', async () => {
  const { Store } = require('../out/store'),
    f = path.join(tmp(), 't.db'),
    s = new Store(f),
    p = s.project(tmp(), 'a'),
    q = s.project(tmp(), 'b')
  o.save(s, o.session(p.id, []))
  s.dispose()
  const z = new Store(f)
  assert.equal(o.restore(z, p.id).policy, 'Assisted')
  assert.equal(o.restore(z, q.id), undefined)
  z.dispose()
})
test('PM-164', async () => {
  const rows = ['a', 'b', 'c', 'd'].map((id, i) => ({
    kind: 'task',
    project: 'p',
    parent: i ? 's2' : 's1',
    status: i === 3 ? 'done' : 'pending',
    id,
  }))
  assert.deepEqual(
    [['b'], ['s2'], ['s1', 's2'], ['p'], []].map((x) => o.select(rows, x).length),
    [1, 2, 3, 3, 0],
  )
})
test('PM-165', async () => {
  const jobs = ['a', 'b'].map((id) => ({ id, status: 'pending' }))
  assert.deepEqual(
    o.eligible(null, { jobs }, (id) => id !== 'a'),
    [jobs[1]],
  )
  assert.equal(o.eligible(null, { jobs }, () => true).length, 2)
})
test('PM-166', async () => {
  const x = o.session('p', [])
  x.automatic = true
  assert.deepEqual(
    o.policies.map((policy) => o.permissions({ ...x, policy }, 'normal').accept),
    [false, false, true],
  )
  assert.equal(o.permissions({ ...x, policy: 'Autonomous' }, 'high').accept, false)
  assert.equal(o.permissions(x, 'low').accept, true)
})
test('PM-167', async () => {
  const q = { id: 'abc', text: 'task', signal: new AbortController().signal }
  let request
  await assert.rejects(
    o.codex(q, () => ({
      init: async () => {},
      thread: async () => 's',
      turn: async (s, v) => {
        request = v
        throw Error('offline')
      },
      close() {},
    })),
    /offline/,
  )
  assert.match(request, /abc/)
})
test('PM-168', async () => {
  const cwd = tmp(),
    bin = path.join(cwd, 'fake'),
    q = { cwd, bin, id: 't1', text: 'approved', signal: new AbortController().signal }
  fs.writeFileSync(
    bin,
    '#!/bin/sh\nnode -e \'console.log(JSON.stringify({result:require("fs").readFileSync(0,"utf8"),session_id:"a"}))\'',
    { mode: 0o755 },
  )
  assert.match((await o.claude(q)).text, /t1.*\napproved/)
  await assert.rejects(o.claude({ ...q, bin: '/usr/bin/false' }))
})
test('PM-169', async () => {
  const t = o.instructions(
    { description: 'Add a file', criteria: 'New file', title: 'abc' },
    'Skill A',
    'Impact B',
  )
  for (const v of ['Skill A', 'Impact B', 'Add a file', 'New file']) assert.ok(t.includes(v))
  assert.ok(!t.includes('Other project'))
})
test('PM-170', async () => {
  const x = o.session('p', []),
    j = { status: 'pending' }
  o.transition(x, 'Running')
  let count = 0
  const start = () => ({ id: String(++count) })
  o.reserveJob(x, j, start)
  assert.equal(j.run, '1')
  assert.throws(() => o.reserveJob(x, j, start))
  assert.equal(count, 1)
})
test('PM-171', async () => {
  const j = { status: 'running' },
    x = o.session('p', [j])
  o.transition(x, 'Running')
  o.recover(x)
  assert.equal(x.phase, 'Paused')
  assert.throws(() => o.resume(x))
  assert.throws(() => o.reserveJob(x, { status: 'pending' }, () => ({ id: 'bad' })))
  j.status = 'done'
  o.resume(x)
  const c = new AbortController()
  o.stop(x, [c])
  assert(c.signal.aborted)
})
test('PM-172', async () => {
  const dir = tmp()
  assert.equal(o.approvedChecks([], []), false)
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ scripts: { test: 'node --test', deploy: 'prod', lint: 'eslint' } }),
  )
  assert.deepEqual(o.scripts(dir), ['lint', 'test'])
  assert(o.approvedChecks(['test'], o.scripts(dir)))
})
test('PM-173', async () => {
  const dir = tmp()
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ scripts: { test: 'node -v', lint: 'node -e "process.exit(1)"' } }),
  )
  const checks = await Promise.all(
    ['test', 'lint'].map((n) => o.checkScript(dir, n, new AbortController().signal)),
  )
  assert(checks[0].ms >= 0 && o.passed([checks[0]], 'a', 'a'))
  assert(!o.passed(checks, 'a', 'a'))
  assert(!o.passed([checks[0]], 'a', 'b'))
})
test('PM-174', async () => {
  const q = { text: 'check me' },
    r = o.reviewRequest(q, '+const n=2')
  assert(r.readOnly && !q.readOnly)
  const v = { session: 'r', text: '{"pass":true,"reason":"Verified."}' }
  assert(o.verdict(v, 'd').ok)
  assert.throws(() => o.verdict(v, 'r'))
  assert.throws(() => o.verdict({ ...v, text: '{}' }, 'd'))
})
test('PM-175', async () => {
  assert.deepEqual(o.boundaries(['a', 'b'], ['a'], false).outside, ['b'])
  assert(o.boundaries(['ui.css'], ['ui.css'], false).human)
  assert(o.boundaries([], [], true).human)
})
test('PM-176', async () => {
  const j = { checks: [{ ok: true }], commit: 'abc', review: 'Passed: checked' },
    x = { automatic: true, policy: 'Supervised' }
  assert(!o.canAccept(x, j, 'low', ['a'], 1, 'abc'))
  x.policy = 'Autonomous'
  assert(!o.canAccept(x, j, 'low', [], 1, 'abc'))
  assert(o.canAccept(x, j, 'low', ['a'], 1, 'abc'))
  assert(!o.canAccept(x, j, 'low', ['a'], 1, 'xyz'))
})
test('PM-177', async () => {
  assert.equal(o.fault('test: missing value'), 'check')
  assert.equal(o.fault('test: access denied'), 'access')
  assert.equal(o.fault('Disconnected'), 'provider')
})
test('PM-178', async () => {
  const j = { attempts: 0 }
  for (let n = 0; n < 3; n++) assert.match(o.repair(j, 'test: broken', true), /broken/)
  assert.equal(o.repair(j, 'test: again', true), undefined)
  assert.equal(j.attempts, 3)
})
test('PM-179', async () => {
  const j = {}
  assert(!o.repeated(j, 'test: bad 12ms'))
  assert(o.repeated(j, 'test: bad 24ms'))
  assert(!o.repeated(j, 'test: missing file'))
})
test('PM-180', async () => {
  const dir = tmp(),
    g = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  g('init', '-q')
  g(
    '-c',
    'user.name=test',
    '-c',
    'user.email=t@example.com',
    'commit',
    '--allow-empty',
    '-qm',
    'start',
  )
  const pt = await o.recoveryPoint(dir)
  assert.equal(g('rev-parse', pt.ref), pt.head)
  const f = path.join(dir, 'edit')
  fs.writeFileSync(f, 'mine')
  await assert.rejects(o.recoveryPoint(dir))
  assert.equal(fs.readFileSync(f, 'utf8'), 'mine')
})
test('PM-181', async () => {
  const jobs = [
      { id: 'blocked', status: 'blocked' },
      { id: 'linked', status: 'pending' },
      { id: 'free', status: 'pending' },
    ],
    x = o.session('p', jobs)
  assert.deepEqual(
    o.candidates(null, x, (id) => id !== 'linked').map((j) => j.id),
    ['free'],
  )
  assert.equal(x.jobs.length, 3)
})
test('PM-182', async () => {
  const map = new Map()
  let calls = 0
  const create = () => ({
    reveal() {
      calls++
    },
  })
  assert.equal(o.panelFor(map, 'p', create), o.panelFor(map, 'p', create))
  assert.equal(calls, 1)
  assert(
    require('../package.json').contributes.commands.some((c) => c.command === 'pm.orchestrator'),
  )
  assert.match(fs.readFileSync('src/orchestratorPanel.ts', 'utf8'), /ViewColumn.Active/)
})
test('PM-183', async () => {
  const x = o.session('p', [])
  for (let i = 0; i < 250; i++) o.event(x, String(i))
  assert.equal(x.events.length, 200)
  assert(x.events[199].endsWith('249'))
  assert(!o.event.toString().includes('agent('))
})
test('PM-184', async () => {
  assert.deepEqual(o.progress([{ status: 'done' }, { status: 'running' }]), {
    done: 1,
    total: 2,
    percent: 50,
  })
  assert.equal(o.progress([]).percent, 0)
})
test('PM-185', async () => {
  const { Store } = require('../out/store'),
    s = new Store(':memory:'),
    p = s.project(tmp(), 'p'),
    a = s.create(s.create(p, 'phase'), 'sprint'),
    j = s.create(a, 'test'),
    k = s.create(a, 'next')
  require('../out/tasks').dependencies(s, k, [j.id])
  assert.equal(o.graph(s, p.id)[0].prerequisite, j.id)
  assert.match(fs.readFileSync('media/orchestrator.js', 'utf8'), /⊘ Blocked/)
  s.dispose()
})
test('PM-186', async () => {
  const x = o.session('p', [])
  o.transition(x, 'Running')
  assert(o.valid(x, { run: x.id, action: 'pause' }))
  assert(!o.valid(x, { action: 'pause', run: 'other' }))
  assert(!o.valid(x, { action: 'execute', run: x.id }))
})
test('PM-187', async () => {
  assert.equal(o.usage([{}]), undefined)
  const ui = fs.readFileSync('media/orchestrator.js', 'utf8')
  assert.match(ui, /j.agent\s*\|\|\s*x.provider/)
  assert.match(ui, /Unavailable/)
})
test('PM-188', async () => {
  const j = { files: ['a.ts', '../bad'] }
  assert(o.verifiedPath(j, 'a.ts'))
  assert(!o.verifiedPath(j, 'x'))
  assert(!o.verifiedPath(j, '../bad'))
})
test('PM-189', async () => {
  const ui = fs.readFileSync('media/orchestrator.js', 'utf8')
  const label = require('node:vm').runInNewContext(ui.split('const api =')[0] + '\ncheckLabel')
  assert.equal(label('test:unit'), 'npm run test:unit')
  const direct = 'node --test --test-concurrency=2 --test-reporter=tap'
  assert.equal(label(direct), direct)
  assert.equal(ui.match(/checkLabel\(c.name\)/g)?.length, 2)
  assert.match(ui, /j.review\s*\|\|\s*textFor\('No review yet\.'\)/)
})
test('PM-190', async () => {
  const x = o.session('p', [{ usage: 2 }, { usage: 3 }])
  assert.equal(o.usage(x.jobs), 5)
  x.budget = 5
  assert(!o.withinBudget(x))
  x.budget = 6
  assert(o.withinBudget(x))
  x.jobs[0].calls = [{}]
  assert(!o.withinBudget(x))
})
test('PM-191', async () => {
  const { Store } = require('../out/store'),
    s = new Store(':memory:'),
    p = s.project(tmp(), 'p'),
    q = s.project(tmp(), 'q'),
    x = o.session(p.id, [])
  x.phase = 'Complete'
  o.archive(s, x)
  assert.equal(o.reports(s, p.id)[0].id, x.id)
  assert.equal(o.reports(s, q.id).length, 0)
  s.dispose()
})
test('PM-192', async () => {
  const a = o.resources({ description: 'Expected files · a.ts\nUpdate run()' })
  assert(o.conflict(a, ['a.ts']))
  assert(o.conflict(a, ['symbol:run']))
  assert(o.conflict(a, []))
  assert(!o.conflict(a, ['b.ts']))
})
test('PM-193', async () => {
  const dir = tmp(),
    g = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  g('init', '-q')
  g('config', 'user.name', 'test')
  g('config', 'user.email', 't@example.com')
  g('commit', '--allow-empty', '-qm', 'start')
  const base = g('rev-parse', 'HEAD')
  const parent = tmp(),
    a = await o.separate(dir, parent, { id: 'a' }, base),
    b = await o.separate(dir, parent, { id: 'b' }, base)
  assert.notEqual(a, b)
  fs.writeFileSync(path.join(a, 'test'), 'one')
  assert.equal(g('status', '--porcelain'), '')
  assert(!fs.existsSync(path.join(b, 'test')))
})
test('PM-194', async () => {
  const jobs = ['a', 'a', 'b', 'c'].map((id, k) => ({ id, k }))
  assert.deepEqual(
    o.batch({ jobs, limit: 2 }, jobs, (j) => [j.id]).map((j) => j.k),
    [0, 2],
  )
  assert.equal(o.batch({ jobs, limit: 1 }, jobs, (j) => [j.id]).length, 1)
})
test('PM-195', async () => {
  const dir = tmp(),
    g = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  g('init', '-q')
  g('config', 'user.name', 'test')
  g('config', 'user.email', 't@example.com')
  g('commit', '--allow-empty', '-qm', 'start')
  const base = g('rev-parse', 'HEAD')
  const j = { id: 'a' },
    cwd = await o.separate(dir, tmp(), j, base),
    target = g('branch', '--show-current')
  fs.writeFileSync(path.join(cwd, 'a'), 'task')
  g('-C', cwd, 'add', 'a')
  g('-C', cwd, 'commit', '-qm', 'a')
  j.commit = g('-C', cwd, 'rev-parse', 'HEAD')
  fs.writeFileSync(path.join(dir, 'dirty'), 'keep')
  await assert.rejects(o.integrate(dir, j, target, base, () => true))
  assert.equal(g('rev-parse', 'HEAD'), base)
  fs.unlinkSync(path.join(dir, 'dirty'))
  await o.integrate(dir, j, target, base, () => true)
  assert.equal(g('rev-parse', 'HEAD'), j.commit)
})
test('PM-196', async () => {
  const dir = tmp(),
    g = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  g('init', '-q')
  g('config', 'user.name', 'test')
  g('config', 'user.email', 't@example.com')
  g('commit', '--allow-empty', '-qm', 'start')
  const base = g('rev-parse', 'HEAD')
  const f = path.join(dir, 'package.json')
  fs.writeFileSync(f, JSON.stringify({ scripts: { test: 'node -v', lint: 'exit 1' } }))
  g('add', '.')
  g('commit', '-qm', 'checks')
  const rows = []
  await assert.rejects(
    o.combined(dir, base, ['test', 'lint'], new AbortController().signal, (c) => rows.push(c)),
  )
  assert.deepEqual(
    rows.map((c) => c.ok),
    [true, false],
  )
})
test('PM-197', async () => {
  const i = { description: 'Expected files · one.ts', title: 'Test' },
    x = o.session('p', [])
  assert.equal(o.reviewLevel(i, x), 'Local')
  assert.equal(o.reviewLevel({ ...i, title: 'Update authentication' }, x), 'Human')
  x.automatic = true
  assert.equal(o.reviewLevel(i, x), 'Independent')
})
test('PM-198', async () => {
  assert.equal(o.compact('x\ny\nx'), 'x\ny')
  assert.equal(o.compact('task', 'z'.repeat(5000)).length, 2505)
})
test('PM-199', async () => {
  const { Store } = require('../out/store'),
    s = new Store(':memory:'),
    p = s.project(tmp(), 'p'),
    x = o.session(p.id, [])
  o.transition(x, 'Running')
  o.save(s, x)
  const y = o.acquire(s, p.id)
  assert.equal(y.phase, 'Paused')
  assert.throws(() => o.acquire(s, p.id))
  o.stop(y, [])
  o.save(s, y)
  assert.equal(o.acquire(s, p.id).phase, 'Stopped')
  s.dispose()
})
for (const scenario of [
  'evidence correction',
  'evidence rejected',
  'evidence budget',
  'two sprints',
  'roles automatic',
  'roles rejected',
  'roles budget',
  'roles supervised',
  'roles assisted',
  'roles high',
  'roles critical',
  'roles spec rejection',
  'roles interrupted',
  'blocked prerequisite',
  'two workers',
  'supervised',
  'repair',
])
  test(
    (scenario.startsWith('roles')
      ? 'PM-222 '
      : scenario.startsWith('evidence')
        ? 'PM-202 '
        : 'PM-200 ') + scenario,
    async () => {
      const profiles = scenario.startsWith('roles')
        ? require('../out/agentProfiles').defaults()
        : undefined
      const high = ['roles high', 'roles critical', 'roles spec rejection'].includes(scenario)
      const fail = scenario === 'blocked prerequisite',
        parallel = scenario === 'two workers',
        manual = scenario.endsWith('supervised'),
        repair = scenario === 'repair'
      const dir = tmp(),
        g = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
      g('init', '-q')
      g('config', 'user.name', 'test')
      g('config', 'user.email', 't@example.com')
      g('commit', '--allow-empty', '-qm', 'start')
      const base = g('rev-parse', 'HEAD')
      const { Store } = require('../out/store'),
        { Engine } = require('../out/orchestratorEngine'),
        { setup } = require('../out/workflow'),
        { taskDescription } = require('../out/planScope'),
        { dependencies, plan } = require('../out/tasks')
      fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({
          scripts: {
            test: 'node -v',
            'test:visual':
              "node -e \"if(!require('fs').readFileSync('badge.css','utf8').includes('4px')) process.exit(1)\"",
            'test:integration':
              "node -e \"const db=new (require('node:sqlite').DatabaseSync)(':memory:');db.exec('CREATE TABLE records(value TEXT);');db.exec(require('fs').readFileSync('index.sql','utf8'))\"",
          },
        }),
      )
      for (const f of ['first.txt', 'second.txt']) fs.writeFileSync(path.join(dir, f), 'before')
      if (high) {
        fs.writeFileSync(path.join(dir, 'index.sql'), '-- SQLite')
        fs.writeFileSync(path.join(dir, 'badge.css'), '.badge { padding: 5px; }')
      }
      g('add', '.')
      g('commit', '-qm', 'fixture')
      const original = g('rev-parse', 'HEAD')
      const s = new Store(':memory:')
      setup(s)
      require('../out/memoryCapture').registerCapture(s)
      const p = s.project(dir, 'Project'),
        phase = s.create(p, 'Phase'),
        scope = {
          objective: 'Write the first note.',
          technical: 'Define the session and task states. Reject invalid state changes.',
          decision: 'Use the Plan Manager session ID to define orchestration records and states.',
          reason: 'The project must meet this condition. A new run starts in the ready state.',
          alternative:
            'Use manual checks for this step instead of the define orchestration records and states operation.',
          rules:
            'Use Strict mode. Keep the human approval policy. Separate review from implementation.',
          designCriteria:
            'Use VS Code theme variables. Keep motion at 120 to 200 ms. Support reduced motion. Use text with each status icon.',
          files: 'first.txt',
          affectedTasks: 'PM-162 starts the execution engine.',
          changes: 'None',
          tests: 'Check PM-162 with the Orchestrator tests. A stopped run cannot restart.',
          implementationSteps:
            '1. Define the session and task states. 2. Reject invalid state changes.',
          constraints: 'Do not bypass the project lock for PM-162. Keep existing task records.',
          edgeCases: 'Invalid input for PM-162 -> Stop the action and keep the last valid state',
          definitionOfDone:
            'Both results are reproducible. A new run starts in the ready state. A stopped run cannot restart.',
          validationProcedure:
            'Run node --test --test-name-pattern=PM-162 test/orchestrator.test.cjs -> The checks for PM-162 pass',
          rollbackStrategy:
            'PM-162 fails -> Revert only the changes for PM-162. Keep project data.',
        }
      const create = (name) => {
        const c = 'The note exists.|The note has one line.'
        return s.create(
          s.create(phase, name),
          (scenario === 'roles critical' ? 'Critical change. Write ' : 'Write ') + name,
          taskDescription(
            {
              ...scope,
              files: high && name === 'first' ? 'first.txt, badge.css, index.sql' : name + '.txt',
            },
            '',
            c,
          ),
          c,
        )
      }
      const a = create('first'),
        b = create('second')
      if (!parallel) dependencies(s, b, [a.id])
      const order = []
      let corrections = 0,
        reviews = 0
      const incomplete = scenario.startsWith('evidence')
      const observations = ['The file contained after.', 'The line count was one.']
      const engine = new Engine(s, dir, {
        bin: () => '',
        notify() {},
        allow: () => true,
        dir: tmp(),
        agent: async (provider, q) => {
          assert.equal(provider, 'Codex')
          if (profiles) {
            assert.equal(q.readOnly, true)
            if (scenario === 'roles interrupted') {
              engine.stop()
              throw Error('Interrupted.')
            }
            const reply = (v) => ({
              session: require('node:crypto').randomUUID(),
              tokens: 12,
              text: JSON.stringify(v),
            })
            if (q.text.startsWith('Check file ownership')) return reply('Use the assigned files.')
            if (q.text.includes('Use only the assigned files.')) {
              const { files } = JSON.parse(q.text.split('\n').at(-1))
              if (Object.keys(files).some((f) => f.endsWith('.txt'))) order.push(q.id)
              return reply({
                status: 'DONE',
                edits: Object.keys(files).map((path) => ({
                  path,
                  content:
                    path === 'index.sql'
                      ? 'CREATE INDEX records_value ON records(value);'
                      : path === 'badge.css'
                        ? '.badge { padding: 4px; }'
                        : 'after',
                })),
                summary: 'Updated the assigned file.',
              })
            }
            if (
              !q.text.includes('Use these verified checks') &&
              !q.text.includes('boolean security and boolean quality')
            )
              return reply({
                pass:
                  scenario !== 'roles rejected' &&
                  !(
                    scenario === 'roles spec rejection' &&
                    q.text.startsWith('Read the diff independently.')
                  ),
                reason: 'Checked the assigned path.',
              })
            return reply({
              pass: scenario !== 'roles rejected',
              security: true,
              quality: true,
              reason: 'The approved file matches the criteria.',
              testResult: 'passed',
              criteria: observations,
              constraints: 'Only the approved files changed.',
              edgeCases: ['The empty file was replaced.'],
              validationProcedure: ['The local script returned zero.'],
              definitionOfDone: 'The note was present.',
              rollbackStrategy: 'No recovery was necessary.',
            })
          }
          if (q.text.startsWith('Correct the evidence list.')) {
            corrections++
            assert.equal(q.readOnly, true)
            assert.match(q.text, /Return exactly 2 strings/)
            assert.match(q.text, /Local checks: .*test/)
            return {
              session: 'correction',
              text: JSON.stringify({
                criteria: scenario === 'evidence rejected' ? [] : observations,
              }),
            }
          }
          if (q.readOnly) reviews++
          if (q.readOnly && repair && order.length === 1)
            return {
              text: JSON.stringify({ pass: false, reason: 'Check the note again.' }),
              session: 'review',
            }
          if (q.readOnly)
            return {
              text: JSON.stringify({ pass: true, reason: 'The change matches the approved path.' }),
              session: 'review',
            }
          order.push(q.id)
          if (fail) throw Error('Provider unavailable.')
          const name = q.id === a.id ? 'first' : 'second'
          if (!parallel && q.id === b.id)
            assert.equal(fs.readFileSync(path.join(dir, 'first.txt'), 'utf8'), 'after')
          fs.writeFileSync(path.join(q.cwd, name + '.txt'), 'after')
          return {
            session: 'developer',
            tokens: 20,
            text: JSON.stringify({
              testResult: 'passed',
              criteria: incomplete && q.id === a.id ? [observations[0]] : observations,
              constraints: 'Only the selected file changed.',
              edgeCases: ['The empty file was replaced.'],
              validationProcedure: ['The local script returned zero.'],
              definitionOfDone: 'The expected note was present.',
              rollbackStrategy: 'No recovery was necessary.',
            }),
          }
        },
      })
      const x = o.session(p.id, o.select(plan(s, p.id), [p.id]), 'Autonomous', profiles)
      x.autoReview = !!profiles
      x.commands = high ? ['test', 'test:visual', 'test:integration'] : ['test']
      if (scenario === 'roles assisted') x.policy = 'Assisted'
      if (scenario === 'roles budget') x.budget = 1
      x.automatic = true
      if (scenario === 'evidence budget') x.budget = 20
      if (parallel) x.limit = 2
      if (manual) x.policy = 'Supervised'
      assert.deepEqual(
        o.candidates(s, x).map((j) => j.id),
        parallel ? [a.id, b.id] : [a.id],
      )
      await engine.begin(x)
      if (profiles) {
        const log = x.events.slice(-9).join(' / ')
        if (!['roles automatic', 'roles supervised'].includes(scenario)) {
          if (scenario === 'roles assisted') {
            assert.equal(s.get(p.id, a.id).status, 'done', log)
            assert.equal(x.phase, 'Paused')
          } else assert.equal(g('rev-parse', 'HEAD'), original, log)
          assert.equal(s.get(p.id, b.id).status, 'pending')
          if (high) {
            const stages = x.jobs[0].calls.map((c) => c.role)
            const spec = stages.indexOf('reviewer · Specification review')
            assert.ok(spec >= 0, log)
            assert.equal(
              stages.some((v) => v.includes('Implementer')),
              scenario === 'roles critical',
            )
            if (scenario === 'roles spec rejection') {
              assert.equal(s.get(p.id, a.id).status, 'blocked', log)
              assert.equal(stages.length, spec + 1)
            } else {
              assert.equal(s.get(p.id, a.id).status, 'review', log)
              assert.ok(stages.findIndex((v) => v.startsWith('quality')) > spec)
            }
          }
          if (high)
            assert.deepEqual(x.jobs[0].assignments.map((v) => v.role).sort(), [
              'backend',
              'database',
              'frontend',
            ])
          if (scenario === 'roles rejected') assert.match(log, /rejected/i)
          if (scenario === 'roles budget') assert.equal(order.length, 0)
          if (scenario === 'roles interrupted') assert.equal(x.phase, 'Stopped')
          if (x.phase !== 'Stopped') engine.stop()
          s.dispose()
          return
        }
        if (!manual)
          assert.ok(
            x.jobs.every(
              (j) =>
                j.summary?.length && j.calls.length === 2 && j.calls[1].specialist === 'reviewer',
            ),
            log,
          )
      }
      if (incomplete) {
        assert.equal(corrections, scenario === 'evidence budget' ? 0 : 1)
        if (scenario !== 'evidence correction') {
          assert.equal(x.phase, 'Paused')
          assert.equal(s.get(p.id, a.id).status, 'blocked')
          assert.equal(s.get(p.id, b.id).status, 'pending')
          assert.equal(reviews, 0)
          assert.equal(fs.readFileSync(path.join(dir, 'first.txt'), 'utf8'), 'before')
          engine.stop()
          s.dispose()
          return
        }
        assert.equal(reviews, 2)
        assert.deepEqual(x.jobs[0].proof, observations)
      } else assert.equal(corrections, 0)
      if (manual) {
        assert.equal(x.phase, 'Paused')
        assert.equal(s.get(p.id, a.id).status, 'review', x.events.join(' / '))
        assert.equal(s.get(p.id, b.id).status, 'pending')
        assert.equal(fs.readFileSync(path.join(dir, 'first.txt'), 'utf8'), 'before')
        engine.stop()
        s.dispose()
        return
      }
      if (fail) {
        assert.equal(x.phase, 'Paused')
        assert.equal(s.get(p.id, a.id).status, 'blocked')
        assert.equal(s.get(p.id, b.id).status, 'pending')
        assert.deepEqual(order, [a.id])
        engine.stop()
        assert.equal(o.reports(s, p.id)[0].done, 0)
        assert.equal(o.reports(s, p.id)[0].phase, 'Stopped')
        s.dispose()
        return
      }
      assert.equal(x.phase, 'Complete', x.events.slice(-10).join(' / '))
      if (parallel) assert.deepEqual(new Set(order), new Set([a.id, b.id]))
      else assert.deepEqual(order, repair ? [a.id, a.id, b.id] : [a.id, b.id])
      const snapshot = JSON.parse(
        require('../out/studio').setting(s, a.id, 'final:' + x.jobs.find((j) => j.id === a.id).run),
      )
      assert(
        snapshot.files.some((f) => f.path === 'first.txt'),
        JSON.stringify(snapshot),
      )
      assert.equal(x.finalChecks[0].ok, true)
      assert.equal(s.get(p.id, b.id).status, 'done')
      assert.equal(o.reports(s, p.id)[0].done, 2)
      s.dispose()
    },
  )
test('PM-201 editor assets and motion preferences', () => {
  const { contributes } = require('../package.json')
  assert.equal(contributes.commands.filter((c) => c.command === 'pm.orchestrator').length, 1)
  const css = fs.readFileSync('media/orchestrator.css', 'utf8')
  assert.match(css, /prefers-reduced-motion:\s*reduce/)
  assert.match(css, /vscode-reduce-motion/)
  const code = fs.readFileSync('media/orchestrator.js', 'utf8')
  assert.match(code, /Execution policy/)
  assert.match(code, /Run views/)
  assert.doesNotThrow(() => new Function(code))
})

test('PM-202 count items instead of sentences and retain explicit failures', () => {
  const i = {
    title: 'Notes',
    description: 'Expected files · a.txt',
    criteria: 'First item.|Second item. More detail.',
  }
  assert.match(
    o.criterionList(i),
    /exactly 2 strings[^]*1\. First item\.\n2\. Second item\. More detail\./,
  )
  const prompt = (criteria, testResult = 'passed', ok = true) =>
    o.correctionRequest(i, JSON.stringify({ criteria, testResult }), [{ ok, name: 'test' }])
  assert.equal(prompt(['one', 'two']), undefined)
  assert.equal(prompt(['one'], 'failed'), undefined)
  assert.equal(prompt(['one'], 'passed', false), undefined)
  assert.equal(prompt(['The command failed.']), undefined)
  assert.match(prompt(['one', '', 'three']), /Correct the evidence list/)
  assert.match(prompt(undefined), /Correct the evidence list/)
  assert.throws(() => o.correctedReport('{}', '{"testResult":"failed","criteria":[]}'))
  const fixed = JSON.parse(
    o.correctedReport(
      '{"testResult":"passed","constraints":"Original"}',
      '{"constraints":"Changed","criteria":["one","two"]}',
    ),
  )
  assert.equal(fixed.constraints, 'Original')
})

test('PM-202 the reviewer receives a verdict request, not a developer response format', () => {
  const request = o.criterionList({ criteria: 'Keep the title.|Keep the author.' }, true)
  assert.match(request, /Check all 2 numbered criteria/)
  assert.doesNotMatch(request, /criteria array/)
})

test('PM-203 keep focus on the correct task and animate only new data', async (t) => {
  const { chromium } = require('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome' }).catch((err) => {
    if (!process.env.PM_VISUAL && /not found|doesn't exist/i.test(err.message)) {
      t.skip('Install Chrome for the panel test.')
      return
    }
    throw err
  })
  if (!browser) return
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.setContent('<main id="app"></main>')
    for (const name of ['compact', 'orchestrator'])
      await page.addStyleTag({ path: 'media/' + name + '.css' })
    await page.evaluate(() => {
      window.acquireVsCodeApi = () => ({
        getState() {},
        postMessage(m) {
          window.last = m
        },
      })
      window.setInterval = (fn) => {
        window.tick = fn
      }
    })
    await page.addScriptTag({ path: 'media/orchestrator.js' })
    const data = {
      kind: 'snapshot',
      title: 'Test project',
      reports: [],
      edges: [],
      progress: { done: 0, total: 2, percent: 0 },
    }
    const update = () =>
      page.evaluate((s) => {
        window.dispatchEvent(new MessageEvent('message', { data: s }))
        return document.getAnimations().filter((a) => a.animationName === 'run-arrival').length
      }, data)
    await update()
    assert.equal(await page.getByRole('button', { name: 'Start…' }).count(), 1)
    assert.equal(await page.locator('.cursor').count(), 0)
    data.x = {
      id: 'run',
      phase: 'Running',
      policy: 'Assisted',
      limit: 2,
      started: Date.now(),
      events: [],
      jobs: ['a', 'b'].map((id) => ({
        id,
        title: 'Check ' + id + 'x'.repeat(110),
        status: 'review',
        events: [],
        files: [],
        checks: [],
        attempts: 0,
        sprint: 'Sprint 1',
      })),
    }
    await update()
    await page.getByRole('button', { name: 'Reviews', exact: true }).click()
    await page.getByRole('button', { name: 'Review and accept' }).last().focus()
    data.x.events.push('New event')
    assert.equal(await update(), 1)
    assert.equal(
      await page.evaluate(() => document.activeElement.closest('[data-job]').dataset.job),
      'b',
    )
    await page.keyboard.press('Enter')
    assert.equal(await page.evaluate(() => window.last.id), 'b')
    assert.equal(await update(), 0)
    assert.equal(
      await page.evaluate(() => {
        window.tick()
        return document.getAnimations().length
      }),
      0,
    )
    data.x.jobs[1].status = 'running'
    assert.equal(await update(), 1)
    await page.evaluate(() => {
      const input = document.querySelector('nav [aria-pressed=true]')
      input.focus()
      window.visit = input
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            kind: 'checks',
            id: 'run',
            live: {
              b: { stage: 'Task tests', started: Date.now(), passed: 5, failed: 0, skipped: 0 },
            },
          },
        }),
      )
      window.tick()
    })
    assert.match(await page.locator('.liveStep').textContent(), /5 passed/)
    assert(await page.evaluate(() => window.visit === document.activeElement))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    assert.equal(await page.evaluate(() => window.last.action), 'sync')
    data.progress = { done: 1, total: 2, percent: 50 }
    data.x.jobs[0].status = 'done'
    await update()
    assert.equal(
      await page.locator('.fill').evaluate((el) => getComputedStyle(el).animationName),
      'run-progress',
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    data.x.events.push('Next event')
    assert.equal(await update(), 0)
    for (const width of [390, 720, 1150]) {
      await page.setViewportSize({ width, height: 800 })
      for (const tab of await page.locator('nav button').all()) {
        await tab.click()
        assert.equal(await page.locator('.subject h2').textContent(), data.x.jobs[1].title)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
    }
    await page.getByRole('button', { name: 'Stop', exact: true }).focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.evaluate(() => window.last.action), 'stop')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})
test('PM-228 keep the npm command and exit status in review evidence', async () => {
  const root = tmp(),
    signal = new AbortController().signal
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      scripts: { test: 'node -v', 'test:unit': 'node -v', lint: 'node -e "process.exit(1)"' },
    }),
  )
  for (const name of ['test', 'test:unit']) {
    const result = await o.checkScript(root, name, signal, true)
    assert.equal(result.ok, true)
    const proof = require('../out/tokenPolicy').verifiedChecks([result])
    assert(proof[0].includes('npm run ' + name + ' exited with code 0.'))
  }
  const fail = await o.checkScript(root, 'lint', signal, true)
  assert.equal(fail.ok, false)
  assert.equal(fail.summary, undefined)
})
test('PM-228 run Node.js tests in a worktree without a package manifest', async () => {
  const root = tmp(),
    cwd = tmp(),
    signal = new AbortController().signal
  assert.deepEqual(o.scripts(cwd), [])
  fs.mkdirSync(path.join(cwd, 'tests'))
  fs.mkdirSync(path.join(root, 'node_modules'))
  fs.writeFileSync(path.join(root, 'node_modules', 'fixture.js'), 'module.exports=1')
  const file = path.join(cwd, 'tests', 'check.test.cjs')
  fs.writeFileSync(
    file,
    "require('node:test')('stored value',()=>require('node:assert').equal(require('fixture'),1))",
  )
  const choices = o.scripts(cwd),
    name = choices[0]
  assert(o.approvedChecks(choices, choices))
  assert(!o.approvedChecks([name + ' --eval'], choices))
  const result = await o.checkScript(cwd, name, signal, true, root)
  assert.equal(result.ok, true, result.output)
  assert.match(result.summary, /node --test .*exited with code 0.*stored value/)
  for (const body of ["require('node:test').skip('skip',()=>{})", "throw Error('failed')"]) {
    fs.writeFileSync(file, body)
    const check = await o.checkScript(cwd, name, signal, true, root)
    assert(!check.ok)
    assert.equal(check.summary, undefined)
  }
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({ scripts: { test: 'node --test' } }),
  )
  assert.deepEqual(o.scripts(cwd), ['test'])
  assert.throws(() => o.checkScript(cwd, name, signal))
})
test('PM-229 report live results before the process exits', async () => {
  const dir = tmp()
  fs.writeFileSync(
    path.join(dir, 'test.test.cjs'),
    "const t=require('node:test');t('first',()=>{});t('second',()=>new Promise(r=>setTimeout(r,200)))",
  )
  const updates = []
  const check = await o.checkScript(
    dir,
    o.scripts(dir)[0],
    new AbortController().signal,
    true,
    dir,
    (c) => updates.push(c?.passed),
  )
  assert(check.ok)
  assert.deepEqual(updates, [0, 1, 2, undefined])
  assert.match(check.summary, /2 passed, 0 failed, 0 skipped/)
})
