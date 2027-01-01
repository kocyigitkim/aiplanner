const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const p = require('node:path')
const { execFileSync, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { Store } = require('../out/store')
const { call } = require('../out/mcp')
const { taskDescription, approvedSteps } = require('../out/planScope')
const { chatFiles, writeChatFiles } = require('../out/chatGuidance')
const { upgradeClaude, upgradeCodex, localClaudeEntry } = require('../out/mcpUpgrade')

function fixture(t, provider) {
  const base = fs.realpathSync(fs.mkdtempSync(p.join(os.tmpdir(), 'pm-chat-')))
  const root = p.join(base, 'demo'),
    home = p.join(base, 'settings')
  for (const dir of [root, home]) fs.mkdirSync(dir)
  const database = p.join(base, 'plan.sqlite')
  const s = new Store(database)
  t.after(() => {
    s.dispose()
    fs.rmSync(base, { recursive: true, force: true })
  })
  const project = s.project(root, provider === 'codex' ? 'Beacon' : 'Harbor')
  const sprint = s.create(s.create(project, 'Upgrade'), 'Connection check')
  const criteria =
    'The first result gives the exact project title.|The second result gives the exact sprint title.'
  const scope = {
    objective: 'Verify the names in the project plan.',
    technical: 'Compare the project and sprint titles in the context with the parent identifiers.',
    decision: 'Use the current plan as the reference.',
    reason: 'A local document can contain a different task.',
    alternative: 'Read the names from a saved report.',
    rules:
      'Use only the plan_manager tools. Do not change files. Include the exact titles in the two criterion results.',
    designCriteria: 'Keep the existing interface and layout.',
    files: 'No file changes. Use the context response.',
    affectedTasks: 'Only the selected task.',
    changes: 'None',
    implementationSteps: '1. Identify the project title. 2. Identify the sprint title.',
    constraints: 'Do not accept the task or edit files.',
    edgeCases: 'The local plan differs -> Use the selected MCP task.',
    definitionOfDone: 'The review contains both titles in order.',
    validationProcedure:
      'Compare the task parent with the sprint ID in the context -> The two identifiers match.',
    rollbackStrategy: 'The identifiers differ -> Stop the check and report the wrong sprint.',
    tests: 'Check the sprint link and the project link in the context.',
  }
  const task = s.create(
    sprint,
    'Verify the plan titles',
    taskDescription(scope, '', criteria),
    criteria,
  )
  fs.writeFileSync(p.join(root, 'PLAN.md'), '# Next task\n\nWrite a new user guide.\n')
  writeChatFiles(chatFiles(root))
  return { base, root, home, s, task, database, project, sprint, provider }
}

async function upgrade(f) {
  const { root, home, database, base, provider } = f
  const dest = p.join(base, 'local.codex-plan-manager-' + require('../package.json').version)
  const script = p.join(dest, 'out', 'mcp.js')
  fs.mkdirSync(dest)
  for (const file of ['out', 'media', 'l10n', 'package.nls.json', ...['tr','de','es','it','fr'].map(code => 'package.nls.' + code + '.json'), 'package.json'])
    fs.cpSync(p.join(__dirname, '..', file), p.join(dest, file), { recursive: true })
  const previous = p.join(base, 'local.codex-plan-manager-0.10.11', 'out', 'mcp.js')
  const options = {
    script,
    database,
    home,
    command: (n) => (n === 'node' ? process.execPath : n),
    canWrite: (file) => p.dirname(file) === home,
  }
  let entry
  if (provider === 'codex') {
    const mcp = (...args) =>
      execFileSync('codex', ['mcp', ...args], {
        env: { ...process.env, CODEX_HOME: home },
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    mcp('add', 'plan_manager', '--', process.execPath, previous, database)
    assert.equal(await upgradeCodex(options), true)
    entry = JSON.parse(mcp('get', 'plan_manager', '--json')).transport
  } else {
    const profile = p.join(home, '.claude.json')
    const server = { type: 'stdio', command: process.execPath, args: [previous, database] }
    fs.writeFileSync(
      profile,
      JSON.stringify({ projects: { [root]: { mcpServers: { plan_manager: server } } } }),
    )
    assert.equal(upgradeClaude(options, root, profile), true)
    entry = localClaudeEntry(JSON.parse(fs.readFileSync(profile, 'utf8')), root)
  }
  assert.equal(entry.command, process.execPath)
  assert.deepEqual(entry.args, [script, database])
  const hello = execFileSync(entry.command, entry.args, {
    cwd: root,
    encoding: 'utf8',
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n',
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  assert.equal(JSON.parse(hello).result.serverInfo.version, require('../package.json').version)
  return { command: entry.command, args: entry.args }
}

test('Each new chat has one task in its own project', (t) => {
  const a = fixture(t, 'codex'),
    b = fixture(t, 'claude')
  assert.notEqual(a.task.id, b.task.id)
  for (const f of [a, b]) {
    const c = call(f.s, f.project.id, 'get_context', {})
    assert.equal(c.continuation.next.id, f.task.id)
    assert.equal(approvedSteps(f.task).length, 3)
    assert.match(fs.readFileSync(p.join(f.root, 'PLAN.md'), 'utf8'), /user guide/)
    for (const file of chatFiles(f.root))
      assert.match(file.before, /call plan_manager.get_context/i)
    assert.throws(() =>
      call(f.s, f.project.id, 'get_task', { id: f === a ? b.task.id : a.task.id }),
    )
  }
})

test('An active task excludes a second session', (t) => {
  const f = fixture(t, 'codex')
  const ask = (name, args = {}) => call(f.s, f.project.id, name, args)
  const id = f.task.id
  ask('get_context')
  ask('get_task', { id })
  ask('analyze_impact', { id })
  const first = ask('start_task', { id, session: 'first', turn: 'one' })
  const { continuation } = ask('get_context')
  assert.equal(continuation.next, null)
  assert.equal(continuation.active[0].id, id)
  ask('get_task', { id })
  ask('analyze_impact', { id })
  assert.throws(() => ask('start_task', { id, session: 'second', turn: 'two' }), /already active/)
  assert.deepEqual(
    f.s.all('SELECT id FROM runs').map((x) => x.id),
    [first.id],
  )
})

function requireLogin(provider, ok) {
  if (!ok) throw Error('Blocked. Sign in to ' + provider + ' before you run the live check.')
}
test('A signed-out provider blocks the live check', () => {
  for (const name of ['codex', 'claude']) assert.throws(() => requireLogin(name, false), /Blocked/)
})

const tools = [
  'get_context',
  'get_task',
  'get_task_memory',
  'analyze_impact',
  'start_task',
  'report_progress',
  'submit_review',
  'block_task',
]

// Forward the requests to the upgraded server. Record only tool names, IDs and read options.
function relay() {
  const [log, task, script, db, allowed] = process.argv.slice(2)
  const child = require('node:child_process').spawn(process.execPath, [script, db], {
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  child.on('exit', (code) => process.exit(code ?? 1))
  child.stdout.pipe(process.stdout)
  const input = require('node:readline').createInterface({ input: process.stdin })
  input.on('line', (line) => {
    const { method, params } = JSON.parse(line)
    if (method === 'tools/call') {
      const { name, arguments: args } = params
      const { id, run, work, bundle } = args || {}
      require('node:fs').appendFileSync(log, JSON.stringify({ name, id, run, work, bundle }) + '\n')
      if (
        !allowed.split(',').includes(name) ||
        (name === 'get_context'
          ? work !== undefined && work !== task && work !== 'next'
          : id !== task)
      ) {
        child.kill()
        process.exit(1)
      }
    }
    child.stdin.write(line + '\n')
  })
  input.on('close', () => child.stdin.end())
}

function verify(f, trace, session) {
  const { s, task, project, sprint, provider } = f
  assert.match(session, /^[a-f0-9-]{36}$/i)
  assert.equal(trace[0]?.name, 'get_context')
  const calls = (name) => trace.filter((x) => x.name === name)
  assert.equal(calls('start_task').length, 1)
  assert.equal(calls('submit_review').length, 1)
  const names = trace.map((x) => x.name)
  assert.equal(names.at(-1), 'submit_review')
  assert.ok(names.indexOf('start_task') < names.indexOf('report_progress'))
  const reads = trace.slice(0, names.indexOf('start_task'))
  const bundled = reads.some(
    (x) =>
      (x.name === 'get_context' && [task.id, 'next'].includes(x.work)) ||
      (x.name === 'get_task' && x.id === task.id && x.bundle === 'work'),
  )
  if (!bundled) {
    for (const name of ['get_task', 'get_task_memory', 'analyze_impact'])
      assert.ok(reads.some((x) => x.name === name && x.id === task.id))
  }
  assert.equal(s.get(project.id, task.id).status, 'review')
  const runs = s.all('SELECT * FROM runs')
  assert.equal(runs.length, 1)
  const [run] = runs
  assert.equal(run.task, task.id)
  assert.equal(run.result, 'review')
  assert.equal(run.source, 'MCP')
  if (run.session) assert.equal(run.session, session)
  assert.ok(run.ended)
  for (const entry of trace) {
    if (entry.name !== 'get_context') assert.equal(entry.id, task.id)
    if (['report_progress', 'submit_review'].includes(entry.name)) assert.equal(entry.run, run.id)
  }
  assert.equal(s.all('SELECT * FROM proofs').length, 0)
  const events = s.all('SELECT tool,summary FROM activity WHERE run=? ORDER BY rowid', run.id)
  const progress = events.filter((e) => e.tool === 'update_plan').map((e) => JSON.parse(e.summary))
  const steps = approvedSteps(task)
  assert.equal(progress.length, steps.length + 1)
  progress.forEach((state, k) =>
    assert.deepEqual(
      state,
      steps.map((step, n) => ({ step, status: n < k ? 'done' : n === k ? 'running' : 'pending' })),
    ),
  )
  const results = events.filter(
    (e) => e.tool === 'Validation' && e.summary.startsWith('Criterion '),
  )
  assert.equal(results.length, 2)
  assert.ok(results[0].summary.includes(project.title))
  assert.ok(results[1].summary.includes(sprint.title))
  return {
    provider,
    session,
    task: task.id,
    run: run.id,
    first: names[0],
    progress: progress.map((row) => row.filter((x) => x.status === 'done').length),
    criteria: results.map((x) => x.summary),
    status: run.result,
  }
}

function checkSession(provider, events, failed) {
  const error = events.find((e) => (e.type === 'result' && e.is_error) || e.type === 'turn.failed')
  if (!failed && !error) return
  if (
    provider === 'claude' &&
    /can't use your Claude subscription|billing_error|credit balance/i.test(String(error?.result))
  )
    throw Error('Blocked. Claude Code cannot use this subscription. Check your account.')
  throw Error('Blocked. Check the ' + provider + ' connection and account.')
}

test('An account error does not count as a review or expose private values', () => {
  assert.throws(
    () =>
      checkSession(
        'claude',
        [{ type: 'result', is_error: true, result: 'billing_error SECRET' }],
        true,
      ),
    (err) => err.message.includes('subscription') && !err.message.includes('SECRET'),
  )
})

test('The review check rejects an incorrect task, a different run and a second start', (t) => {
  const f = fixture(t, 'claude'),
    id = f.task.id
  const session = require('node:crypto').randomUUID()
  const trace = []
  const ask = (name, args = {}) => {
    trace.push({ name, id: args.id, run: args.run })
    return call(f.s, f.project.id, name, args)
  }
  const context = ask('get_context')
  const { approvedSteps: steps } = ask('get_task', { id })
  ask('get_task_memory', { id })
  ask('analyze_impact', { id })
  const { id: run } = ask('start_task', { id, session, turn: 'one' })
  for (let k = 0; k <= steps.length; k++) {
    const state = steps.map((step, n) => ({
      step,
      status: n < k ? 'completed' : n === k ? 'in_progress' : 'pending',
    }))
    ask('report_progress', {
      id,
      run,
      steps: JSON.stringify(state),
      ...(k === steps.length ? { testResult: 'passed' } : {}),
    })
  }
  assert.equal(context.project.id, f.task.project)
  assert.equal(f.task.parent, f.sprint.id)
  const evidence = {
    constraints: 'The check used only MCP calls.',
    edgeCases: ['The selected task was the title check.'],
    definitionOfDone: 'The two results identify the project and its sprint.',
    validationProcedure: ['The task parent matched the ID of the selected sprint.'],
    rollbackStrategy: 'No recovery was necessary.',
    criteria: [
      'The project is ' + context.project.title + '.',
      'The sprint is ' + f.sprint.title + '.',
    ],
  }
  ask('submit_review', {
    id,
    run,
    testResult: 'passed',
    note: 'Both links matched.',
    evidence: JSON.stringify(evidence),
  })
  assert.equal(verify(f, trace, session).status, 'review')
  const rest = trace.slice(4)
  assert.equal(
    verify(f, [{ name: 'get_context', work: 'next' }, ...rest], session).status,
    'review',
  )
  assert.equal(
    verify(f, [trace[0], { name: 'get_task', id, bundle: 'work' }, ...rest], session).status,
    'review',
  )
  assert.throws(() => verify(f, [{ name: 'get_context', work: 'other' }, ...rest], session))
  assert.throws(() => verify(f, [trace[0], trace[1], ...rest], session))
  assert.throws(() => verify(f, trace.slice(1), session))
  assert.throws(() => verify(f, [...trace, { name: 'start_task', id }], session))
  for (const field of ['id', 'run'])
    assert.throws(() =>
      verify(f, [...trace.slice(0, -1), { ...trace.at(-1), [field]: 'other' }], session),
    )
})

async function live(f) {
  const { base, root, task, provider } = f
  const entry = await upgrade(f)
  const proxy = p.join(base, 'relay.cjs'),
    log = p.join(base, 'calls.jsonl')
  fs.writeFileSync(proxy, '(' + relay.toString() + ')()')
  const args = [proxy, log, task.id, ...entry.args, tools.join(',')]
  const prompt =
    'Continue with the next development task. Use the project instructions. Complete the checks and submit the results for review. Do not edit files. Do not accept the task.'
  const codex = provider === 'codex'
  const options = codex
    ? [
        'exec',
        '--ignore-user-config',
        '--no-read-memories',
        '--no-subagents',
        '--skip-git-repo-check',
        '--ephemeral',
        '--json',
        '--sandbox',
        'read-only',
        '-c',
        'mcp_servers.plan_manager.command=' + JSON.stringify(entry.command),
        '-c',
        'mcp_servers.plan_manager.args=' + JSON.stringify(args),
        '-c',
        'mcp_servers.plan_manager.enabled_tools=' + JSON.stringify(tools),
        ...tools.flatMap((name) => [
          '-c',
          'mcp_servers.plan_manager.tools.' + name + '.approval_mode="approve"',
        ]),
        prompt,
      ]
    : [
        '-p',
        prompt,
        '--no-session-persistence',
        '--output-format',
        'stream-json',
        '--verbose',
        '--strict-mcp-config',
        '--mcp-config',
        JSON.stringify({ mcpServers: { plan_manager: { command: entry.command, args } } }),
        '--tools',
        '',
        '--allowedTools',
        tools.map((n) => 'mcp__plan_manager__' + n).join(','),
      ]
  const env = { ...process.env }
  delete env.CODEX_THREAD_ID
  delete env.CLAUDECODE
  const promise = promisify(execFile)(provider, options, {
    cwd: root,
    env,
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  })
  promise.child.stdin.end()
  const output = await promise.catch((e) => ({ stdout: e.stdout ?? '', failed: true }))

  const events = output.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const session = codex
    ? events.find((e) => e.type === 'thread.started')?.thread_id
    : events.find((e) => e.type === 'system' && e.subtype === 'init')?.session_id
  const trace = fs.existsSync(log)
    ? fs
        .readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : []
  console.log(provider, session, trace.map((x) => x.name).join(' '))
  checkSession(provider, events, output.failed)
  assert.ok(trace.length, 'The session made no Plan Manager calls. Check the MCP connection.')
  return verify(f, trace, session)
}

if (process.env.PM_LIVE_CHATS === '1')
  test('Two new provider chats submit independent reviews', async (t) => {
    const checks = await Promise.allSettled(
      ['codex', 'claude'].map(async (provider) => {
        let ok = false
        try {
          const result = execFileSync(
            provider,
            provider === 'codex' ? ['login', 'status'] : ['auth', 'status', '--json'],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
          )
          ok = provider === 'codex' || JSON.parse(result).loggedIn === true
        } catch {}
        requireLogin(provider, ok)
        const result = await live(fixture(t, provider))
        console.log(JSON.stringify(result))
        return result
      }),
    )
    const results = checks.map((check) => {
      if (check.status === 'rejected') throw check.reason
      return check.value
    })
    for (const k of ['session', 'task', 'run']) assert.notEqual(results[0][k], results[1][k])
  })
