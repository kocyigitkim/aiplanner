const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
async function until(check) {
  for (let n = 0; n < 120; n++) {
    if (check()) return
    await wait(80)
  }
  assert.fail('Expected state not reached')
}
// No real VS Code window, credentials or workspace. Exercise command wiring with fake dialogs.
async function fixture(t, replies = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-controls-'))
  const workspace = path.join(dir, 'project')
  fs.mkdirSync(workspace)
  process.env.CODEX_HOME = path.join(dir, 'home')
  fs.mkdirSync(process.env.CODEX_HOME)
  const requests = [],
    chunks = []
  const service = require('node:http').createServer(async (req, res) => {
    if (!req.url.endsWith('/responses')) {
      res.writeHead(404)
      res.end()
      return
    }
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    const data = Buffer.concat(parts)
    const payload =
      req.headers['content-encoding'] === 'zstd'
        ? require('node:zlib').zstdDecompressSync(data)
        : data
    requests.push(
      JSON.parse(payload)
        .input.filter((x) => x.role === 'user')
        .at(-1).content[0].text,
    )
    const id = 'response_' + requests.length
    const item = replies[requests.length - 1] ?? {
      type: 'message',
      role: 'assistant',
      id: 'msg_' + requests.length,
      content: [{ type: 'output_text', text: 'OK' }],
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const event of [
      { type: 'response.created', response: { id, status: 'in_progress' } },
      ...(item.type === 'message'
        ? [
            { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } },
            {
              type: 'response.output_text.delta',
              output_index: 0,
              content_index: 0,
              item_id: item.id,
              delta: item.content[0].text,
            },
          ]
        : []),
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response: { id, status: 'completed', output: [item] } },
    ])
      res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
    res.end()
  })
  await new Promise((r) => service.listen(0, '127.0.0.1', r))
  const catalog = path.join(dir, 'catalog.json')
  fs.writeFileSync(
    catalog,
    JSON.stringify({
      models: [
        {
          slug: 'pm-local',
          display_name: 'Local',
          description: 'Test',
          supported_reasoning_levels: [],
          shell_type: 'unified_exec',
          visibility: 'list',
          supported_in_api: true,
          priority: 1,
          base_instructions: 'Local fixture',
          support_verbosity: false,
          apply_patch_tool_type: 'freeform',
          truncation_policy: { mode: 'tokens', limit: 10000 },
          experimental_supported_tools: [],
        },
      ],
    }),
  )
  fs.writeFileSync(
    path.join(process.env.CODEX_HOME, 'config.toml'),
    [
      'model = "pm-local"',
      'model_catalog_json = ' + JSON.stringify(catalog),
      'model_provider = "pmfixture"',
      '[model_providers.pmfixture]',
      'name = "Plan Manager test"',
      'wire_api = "responses"',
      'base_url = "http://127.0.0.1:' + service.address().port + '/v1"',
    ].join('\n'),
  )
  fs.copyFileSync(path.resolve('package.json'), path.join(dir, 'package.json'))
  for (const name of ['l10n', 'package.nls.json', ...['tr','de','es','it','fr'].map(code => 'package.nls.' + code + '.json')])
    fs.cpSync(path.resolve(name), path.join(dir, name), { recursive: true })
  fs.cpSync(path.resolve('out'), path.join(dir, 'out'), { recursive: true })
  fs.cpSync(path.resolve('media'), path.join(dir, 'media'), { recursive: true })
  const vs = path.join(dir, 'node_modules/vscode')
  fs.mkdirSync(vs, { recursive: true })
  fs.writeFileSync(
    path.join(vs, 'index.js'),
    'module.exports={getConfiguration:null,CancellationError:Error,Task:null,ProcessExecution:null,ProgressLocation:null,workspace:null,window:null,tasks:null,TaskGroup:null,env:null,commands:null,extensions:{getExtension:()=>undefined}}',
  )
  const api = require(vs)
  const { Store } = require(path.join(dir, 'out/store'))
  const { manage } = require(path.join(dir, 'out/manage'))
  const { execute } = require(path.join(dir, 'out/execute'))
  const { inspect } = require(path.join(dir, 'out/inspect'))
  const { finish } = require(path.join(dir, 'out/tasks'))
  const { queue } = require(path.join(dir, 'out/queue'))
  const store = new Store(path.join(dir, 'test.sqlite'))
  const project = store.project(workspace, 'Project')
  const sprint = store.create(store.create(project, 'F'), 'S')
  const a = store.create(sprint, 'First', 'Scope', 'Dosya kaydı')
  const b = store.create(sprint, 'Second', 'Scope', 'Dosya kaydı')
  const get = (i) => store.get(project.id, i.id)
  let accept = false
  api.workspace = {
    getConfiguration: () => ({ get: () => undefined }),
    isTrusted: false,
    workspaceFolders: [{ name: project.title, uri: { scheme: 'file', fsPath: workspace } }],
  }
  api.window = {
    showWarningMessage: async () => (accept ? 'Start' : undefined),
    showInformationMessage: () => {},
    showErrorMessage: assert.fail,
  }
  // The VS Code API returns the selected MessageItem, including its action ID.
  api.window = new Proxy(api.window, {
    get(target, key) {
      const method = target[key]
      if (!method || !/^show(Warning|Information)Message$/.test(key)) return method
      return async (...args) => {
        const result = await method(...args.map(arg => arg?.id && arg.title ? arg.title : arg))
        return args.find(arg => arg?.id && arg.title === result) ?? result
      }
    },
  })
  const wire = () => {
    const ctx = { subscriptions: [], globalStorageUri: { fsPath: dir } },
      commands = {}
    require(path.join(dir, 'out/workspace')).workspace(
      store,
      (id, f) => (commands[id] = f),
      () => {},
      () => {},
    )
    require(path.join(dir, 'out/ide')).ide(
      store,
      (id, f) => (commands[id] = f),
      () => [],
      () => {},
      () => {},
    )
    manage(
      ctx,
      store,
      (id, f) => (commands[id] = f),
      () => {},
    )
    execute(
      ctx,
      store,
      (id, f) => (commands[id] = f),
      () => {},
      () => {},
      (item, live) =>
        chunks.push({
          id: item.id,
          text: live.text,
          connected: live.connected,
          status: get(item).status,
        }),
    )
    return { commands, dispose: () => ctx.subscriptions.forEach((d) => d.dispose()) }
  }
  let window = wire()
  t.after(async () => {
    window.dispose()
    store.dispose()
    service.closeAllConnections()
    service.close()
    await wait(100)
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  return {
    api,
    store,
    a,
    b,
    get,
    sprint,
    requests,
    chunks,
    workspace,
    inspect,
    call: (id, i) => window.commands[id](get(i)),
    reopen: () => {
      window.dispose()
      window = wire()
    },
    state: () => queue(store, sprint)?.state,
    accept: () => (accept = true),
    complete: (i) => finish(store, get(i), 'done', ['verified']),
  }
}
test('panel command gates, double invocation and exact retry history', async (t) => {
  const { api, store, a, get, call, requests, workspace, reopen } = await fixture(t)
  await assert.rejects(call('develop', a), /trust/i)
  api.workspace.isTrusted = true
  const first = call('develop', a)
  await assert.rejects(call('develop', a), /A run is active/)
  await first
  await until(() => get(a).status === 'review')
  assert.equal(store.all('SELECT * FROM runs').length, 1)
  assert.equal(requests.length, 1)
  for (const expected of [a.id, a.title, a.description, a.criteria])
    assert.ok(requests[0].includes(expected))
  assert.ok(requests[0].includes('Do not call the plan_manager MCP tools'))
  assert.ok(!requests[0].includes('call block_task'))
  const meta = fs
    .readdirSync(path.join(process.env.CODEX_HOME, 'sessions'), { recursive: true })
    .find((f) => f.endsWith('jsonl'))
  const firstLine = fs
    .readFileSync(path.join(process.env.CODEX_HOME, 'sessions', meta), 'utf8')
    .split('\n')[0]
  assert.equal(fs.realpathSync(JSON.parse(firstLine).payload.cwd), fs.realpathSync(workspace))
  await call('develop', a)
  await until(() => get(a).status === 'review')
  assert.equal(store.all('SELECT DISTINCT id FROM runs').length, 2)
  // The CLI persisted completion while the extension missed the final acknowledgement.
  const last = store.all('SELECT * FROM runs ORDER BY started DESC')[0]
  const ids = store.all('SELECT id FROM activity WHERE run=? ORDER BY id', last.id).map((e) => e.id)
  assert.ok(ids.length)
  store.run('UPDATE runs SET ended=NULL,result=NULL WHERE id=?', last.id)
  store.edit(get(a), { status: 'running' })
  reopen()
  await call('reconnect', a)
  assert.equal(get(a).status, 'review')
  assert.deepEqual(
    store.all('SELECT id FROM activity WHERE run=? ORDER BY id', last.id).map((e) => e.id),
    ids,
  )
  assert.equal(requests.length, 2)
})
test('panel sprint scope, decline, pause, reopen, explicit resume and sequential review', async (t) => {
  const { api, store, a, b, get, call, sprint, reopen, state, accept, complete, requests } =
    await fixture(t)
  api.workspace.isTrusted = true
  await call('queue', sprint)
  assert.equal(state(), undefined)
  accept()
  await call('queue', sprint)
  await call('pause', sprint)
  assert.equal(state(), 'paused')
  reopen()
  await wait(1700)
  assert.equal(store.all('SELECT * FROM runs').length, 0)
  await call('resume', sprint)
  await until(() => get(a).status === 'review')
  assert.equal(get(b).status, 'pending')
  await until(() => state() === 'paused')
  complete(a)
  await call('resume', sprint)
  await until(() => get(b).status === 'review')
  complete(b)
  await until(() => state() === 'done')
  const [one, two] = store.all('SELECT * FROM runs ORDER BY started')
  assert.equal(requests.length, 2)
  assert.ok(one.ended <= two.started)
  assert.deepEqual([one.task, two.task], [a.id, b.id])
})
test('generate → develop → test → complete → report with dependent task', async (t) => {
  const {
    api,
    a: seed,
    get,
    call,
    workspace,
    store,
    inspect,
    requests,
  } = await fixture(t, [
    ...[0, 1, 2, 3].map((n) => ({
      type: 'function_call',
      name: 'update_plan',
      call_id: 'call_approved_' + n,
      arguments: JSON.stringify({
        plan: require('./reviewFixture.cjs').steps.map((step, k) => ({
          step,
          status: k < n ? 'completed' : k === n ? 'in_progress' : 'pending',
        })),
      }),
    })),
    {
      type: 'message',
      role: 'assistant',
      id: 'msg_review',
      content: [
        { type: 'output_text', text: JSON.stringify(require('./reviewFixture.cjs').report) },
      ],
    },
  ])
  api.workspace.isTrusted = true
  api.ProgressLocation = { Notification: 1 }
  api.window.withProgress = (_, f) => f(null, {})
  api.window.showInputBox = async () => 'Prepare'
  const row = {
    ...require('./planFixture.cjs'),
    phase: 'E2E',
    sprint: 'Acceptance',
    title: 'Generated',
    minutes: 10,
    criteria: ['Node passes', 'Smoke test passes'],
    after: [],
  }
  api.window.showQuickPick = async (rows) =>
    rows.find((x) => x.design === false) || {
      generate: async (prompt) => {
        assert.match(prompt, /affectedTasks/)
        assert.match(prompt, /designCriteria/)
        assert.match(prompt, /Project data/)
        return JSON.stringify([row, { ...row, title: 'Dependent', after: [0] }])
      },
    }
  api.window.showTextDocument = async () => {}
  api.workspace.openTextDocument = async ({ content }) => ({ getText: () => content })
  api.window.showInformationMessage = async () => undefined
  await call('generate', seed)
  assert.ok(!store.list(seed.project).some((x) => x.title === row.title))
  api.window.showInformationMessage = async () => 'Add plan'
  await call('generate', seed)
  const [a, b] = [row.title, 'Dependent'].map((title) =>
    store.list(seed.project).find((x) => x.title === title),
  )
  const { ready } = require('../out/tasks')
  assert.ok(!ready(store, b.id))
  await call('develop', a)
  await until(() => get(a).status === 'review')
  assert.match(requests[0], /Rollback strategy/)
  assert.match(requests[0], /definitionOfDone/)
  api.window.showInputBox = async () => ''
  await call('complete', a)
  assert.equal(get(a).status, 'review')
  assert.ok(!ready(store, b.id))
  const ctx = { subscriptions: [] },
    commands = {}
  const handle = { dispose() {} }
  let ended, processEnded
  api.workspace.registerTextDocumentContentProvider = api.workspace.onDidCloseTextDocument = () =>
    handle
  api.TaskGroup = { Test: { id: 'test' } }
  const task = {
    scope: api.workspace.workspaceFolders[0],
    name: 'node --test smoke.cjs',
    group: api.TaskGroup.Test,
  }
  fs.writeFileSync(path.join(workspace, 'smoke.cjs'), "require('node:test')('demo',()=>{})")
  api.window.showQuickPick = async (choices) => choices[0]
  api.window.showInputBox = async ({ value }) => value
  api.tasks = {
    onDidEndTask: (f) => {
      ended = f
      return handle
    },
    onDidEndTaskProcess: (f) => {
      processEnded = f
      return handle
    },
    fetchTasks: async () => [task],
    executeTask: async (t) => {
      assert.equal(t, task)
      const execution = { task }
      const child = require('node:child_process').spawn(process.execPath, ['--test', 'smoke.cjs'], {
        cwd: workspace,
        stdio: 'ignore',
      })
      child.on('exit', (exitCode) => {
        processEnded({ execution, exitCode })
        ended({ execution })
      })
      return execution
    },
  }
  inspect(
    ctx,
    store,
    (id, f) => (commands[id] = f),
    () => {},
    new Map(),
    () => {},
  )
  t.after(() => ctx.subscriptions.forEach((d) => d.dispose()))
  processEnded({ execution: {}, exitCode: 0 })
  assert.equal(store.all('SELECT * FROM checks').length, 0)
  await commands.test(get(a))
  await until(() => store.all('SELECT * FROM checks').length === 1)
  const proof = store.all('SELECT * FROM checks')[0]
  assert.equal(proof.passed, 1)
  assert.equal(proof.name, task.name)
  assert.equal(get(a).status, 'review')
  await call('complete', a)
  assert.equal(get(a).status, 'done')
  api.workspace.openTextDocument = async (x) => x
  api.window.showTextDocument = async (x) => x.content
  assert.ok(ready(store, b.id))
  const report = await call('report', a)
  assert.match(report, /smoke.cjs/)
  assert.match(report, /1\/2 tasks complete/)
  assert.ok(proof.duration > 0)
  assert.equal(proof.run, store.all('SELECT id FROM runs')[0].id)
  const html = require('../out/details').details(store, get(a), undefined, proof.run)
  assert.ok(html.includes(task.name + ' · ' + proof.duration + ' ms · Passed'))
})
test('CLI uses apply_patch and exec_command to write and run a Node file in the isolated workspace', async (t) => {
  const tool = (name, args) => ({
    type: 'function_call',
    call_id: 'call_' + name,
    name,
    arguments: JSON.stringify(args),
  })
  const { api, store, a, get, call, requests, workspace } = await fixture(t, [
    {
      type: 'custom_tool_call',
      name: 'apply_patch',
      call_id: 'call_patch',
      input:
        '*** Begin Patch\n*** Add File: probe-demo.cjs\n+console.log("HOOK_OK")\n*** End Patch',
    },
    tool('exec_command', { cmd: 'node probe-demo.cjs', login: false }),
  ])
  api.workspace.isTrusted = true
  await call('develop', a)
  await until(() => get(a).status !== 'running')
  const rows = store.all('SELECT tool,result,exitCode,files FROM activity')
  assert.equal(requests.length, 3)
  assert.equal(get(a).status, 'review', JSON.stringify(rows))
  assert.equal(
    fs.readFileSync(path.join(workspace, 'probe-demo.cjs'), 'utf8').trim(),
    'console.log("HOOK_OK")',
  )
  assert.ok(
    rows.some((r) => r.tool === 'fileChange' && r.files.includes('probe-demo.cjs')),
    JSON.stringify(rows),
  )
  assert.ok(
    rows.some((r) => r.tool === 'commandExecution' && r.exitCode === 0),
    JSON.stringify(rows),
  )
  assert.equal(store.all('SELECT * FROM checks').length, 0)
})
test('CLI command permission is displayed, declined, recorded and blocks the sprint', async (t) => {
  const { api, store, a, b, get, call, sprint, state } = await fixture(t, [
    {
      type: 'function_call',
      call_id: 'call_ask',
      name: 'exec_command',
      arguments: JSON.stringify({
        cmd: 'echo PLAN_TEST',
        sandbox_permissions: 'require_escalated',
        justification: 'Test permission dialog?',
      }),
    },
  ])
  api.workspace.isTrusted = true
  const dialogs = []
  api.window.showWarningMessage = async (title, opts, choice) => {
    if (choice === 'Start') return choice
    dialogs.push({ title, opts, choice })
    return undefined
  }
  await call('queue', sprint)
  await until(() => get(a).status !== 'pending' && get(a).status !== 'running')
  assert.equal(dialogs.length, 1, JSON.stringify(store.all('SELECT tool,result FROM activity')))
  assert.match(dialogs[0].opts.detail, /PLAN_TEST/)
  assert.match(dialogs[0].opts.detail, /A decision is necessary/)
  assert.doesNotMatch(dialogs[0].opts.detail, /60 seconds/)
  assert.equal(dialogs[0].opts.modal, true)
  assert.equal(get(a).status, 'blocked')
  assert.equal(state(), 'paused')
  assert.equal(get(b).status, 'pending')
  assert.equal(store.all("SELECT * FROM activity WHERE tool='Permission'").length, 1)
  api.window.showQuickPick = async (choices) => choices.find((x) => x === 'Skip')
  await call('resume', sprint)
  await until(() => get(b).status === 'review')
  assert.equal(get(a).status, 'blocked')
  assert.equal(store.all("SELECT summary FROM activity WHERE tool='Queue'")[0].summary, 'Skip')
})
test('bind command, explicit consent, selected session and project only, unbind and chat copy', async (t) => {
  const { api, a, b, workspace, call, reopen, store, get } = await fixture(t)
  const { preview } = require('../out/hooks')
  const home = process.env.CODEX_HOME
  const setup = preview(home, path.resolve('media/capture.cjs'), process.execPath, true)
  setup.apply()
  const invoke = (session_id, cwd = workspace) =>
    require('node:child_process').execFileSync('/bin/sh', ['-c', setup.command], {
      cwd,
      encoding: 'utf8',
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd, session_id }),
    })
  api.workspace.isTrusted = true
  api.window.showInputBox = async () => 'session1'
  await call('bind', a)
  assert.equal(invoke('session1'), '')
  api.window.showWarningMessage = async () => 'Link'
  await call('bind', a)
  reopen()
  assert.equal(invoke('session2'), '')
  assert.equal(invoke('session1', home), '')
  const ctx = JSON.parse(invoke('session1')).hookSpecificOutput.additionalContext
  for (const field of [a.id, a.title, a.description, a.criteria]) assert.ok(ctx.includes(field))
  assert.ok(!ctx.includes(b.id))
  await call('unbind', a)
  assert.equal(invoke('session1'), '')
  await call('bind', b)
  store.edit(get(b), { description: 'new scope' })
  reopen()
  assert.equal(invoke('session1'), '')
  let clipboard
  api.env = {
    clipboard: {
      writeText: (x) => {
        clipboard = x
      },
    },
  }
  api.commands = { getCommands: async () => [] }
  api.window.showInformationMessage = async () => undefined
  assert.equal(await call('chat', a), false)
  assert.equal(clipboard, undefined)
  api.window.showInformationMessage = async () => 'Copy'
  assert.equal(await call('chat', a), false)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(clipboard, ctx)
})
test('file approval dialog identifies the file and rejects a dismissed request', async (t) => {
  const { api, a, get, workspace, call } = await fixture(t)
  const bin = path.join(path.dirname(workspace), 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(
    path.join(bin, 'codex'),
    `#!/usr/bin/env node
 const send=m=>console.log(JSON.stringify(m))
 const req={threadId:'local',turnId:'t',itemId:'change'}
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
   const {id,method,result}=JSON.parse(line)
   if(method==='initialize')send({id,result:{userAgent:'test'}})
   if(method==='thread/start')send({id,result:{thread:{id:'local'}}})
   if(method==='turn/start'){
    send({id,result:{turn:{id:'t'}}})
    send({method:'turn/started',params:{threadId:'local',turn:{id:'t'}}})
    send({method:'item/started',params:{...req,item:{id:'change',type:'fileChange',changes:[{path:'demo.js'}]}}})
    send({id:90,method:'item/fileChange/requestApproval',params:req})
   }
   if(id===90 && result.decision==='decline')send({method:'turn/completed',params:{threadId:'local',turn:{id:'t',status:'completed'}}})
 })
 `,
    { mode: 0o700 },
  )
  const old = process.env.PATH
  process.env.PATH = bin + path.delimiter + old
  t.after(() => (process.env.PATH = old))
  api.workspace.isTrusted = true
  let dialog
  api.window.showWarningMessage = async (title, opts) => {
    dialog = { title, opts }
  }
  await call('develop', a)
  await until(() => get(a).status === 'blocked')
  assert.match(dialog.title, /file change/)
  assert.ok(dialog.opts.modal)
  assert.ok(dialog.opts.detail.includes('demo.js'))
})
test('Codex deltas are delivered during the active turn before review', async (t) => {
  const { api, a, call, get, chunks } = await fixture(t)
  api.workspace.isTrusted = true
  await call('develop', a)
  await until(() => get(a).status === 'review')
  assert.deepEqual(chunks, [{ id: a.id, text: 'OK', connected: true, status: 'running' }])
})
test('file notification updates a linked workspace without waiting for the polling interval', async (t) => {
  const { api, store, a, workspace } = await fixture(t)
  const home = process.env.CODEX_HOME
  const dir = path.join(home, 'plan-manager')
  fs.mkdirSync(dir)
  const { observe } = require(path.join(path.dirname(home), 'out/observe'))
  const { assign } = require('../out/activity')
  const ctx = { subscriptions: [], asAbsolutePath: (s) => path.resolve(s) }
  let changed = 0
  api.workspace.isTrusted = true
  const run = assign(store, a, 'session', 'turn')
  // Pause polling so only the file watcher can deliver this event.
  const polling = t.mock.method(globalThis, 'setInterval', () => undefined)
  observe(
    ctx,
    store,
    () => {},
    () => changed++,
  )
  polling.mock.restore()
  try {
    // Let the native watcher register before the first write.
    await wait(100)
    fs.writeFileSync(
      path.join(dir, 'events.jsonl'),
      JSON.stringify({
        time: new Date().toISOString(),
        event: 'PreToolUse',
        session: 'session',
        turn: 'turn',
        id: 'op',
        tool: 'apply_patch',
        roots: [a.project],
        files: ['edited.js'],
      }) + '\n',
    )
    await until(() => changed > 0)
    const row = store.all('SELECT * FROM activity WHERE run=?', run)[0]
    assert.equal(row.files, '["edited.js"]')
    assert.equal(fs.readdirSync(workspace).length, 0)
  } finally {
    ctx.subscriptions.forEach((d) => d.dispose())
  }
})

test('panel publishes a flat update_plan without modifying the sprint', async (t) => {
  const { api, store, a, get, call, requests, sprint } = await fixture(t, [
    {
      type: 'function_call',
      name: 'update_plan',
      call_id: 'call_plan',
      arguments: JSON.stringify({
        plan: [
          { step: 'Plan A', status: 'completed' },
          { step: 'Plan B', status: 'in_progress' },
        ],
      }),
    },
  ])
  api.workspace.isTrusted = true
  await call('develop', a)
  await until(() => get(a).status !== 'running')
  assert.match(requests[0], /update_plan/)
  const rows = store.all("SELECT summary FROM activity WHERE tool='update_plan'")
  assert.equal(rows.length, 1)
  assert.deepEqual(JSON.parse(rows[0].summary), [
    { step: 'Plan A', status: 'done' },
    { step: 'Plan B', status: 'running' },
  ])
  assert.equal(store.list(a.project).filter((x) => x.parent === sprint.id).length, 2)
  assert.equal(get(a).status, 'review')
})
test('completed turn with a recovered shell probe reaches review and keeps the failed command', async (t) => {
  const exec = (cmd, id) => ({
    type: 'function_call',
    name: 'exec_command',
    call_id: id,
    arguments: JSON.stringify({ cmd, login: false }),
  })
  const { api, store, a, get, call } = await fixture(t, [
    exec('exit 1', 'bad'),
    exec('echo recovered', 'ok'),
  ])
  api.workspace.isTrusted = true
  await call('develop', a)
  await until(() => get(a).status !== 'running')
  assert.equal(get(a).status, 'review')
  assert.deepEqual(
    store
      .all("SELECT exitCode FROM activity WHERE tool='commandExecution' ORDER BY rowid")
      .map((x) => x.exitCode),
    [1, 0],
  )
})
test('parallel Codex fixture starts independent branches and preserves the original workspace', async (t) => {
  const { api, store, a, b, get, call, sprint, workspace, requests } = await fixture(t)
  api.workspace.isTrusted = true
  api.window.showQuickPick = async (rows) => rows
  const { git } = require('../out/git')
  await git(workspace, 'init', '-q')
  await git(
    workspace,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  )
  await call('parallel', sprint)
  await until(() => [a, b].every((i) => get(i).status === 'review'))
  const paths = store.all("SELECT value FROM preferences WHERE name='path'").map((x) => x.value)
  assert.equal(new Set(paths).size, 2)
  assert.ok(paths.every((x) => fs.existsSync(path.join(x, '.git'))))
  assert.equal(requests.length, 2)
  assert.equal(await git(workspace, 'status', '--porcelain'), '')
})
test('generate command edits before commit, cancel, duplicate replay', async (t) => {
  const { api, a, call, store } = await fixture(t)
  api.workspace.isTrusted = true
  api.ProgressLocation = { Notification: 1 }
  api.window.withProgress = (_, f) => f(null, {})
  api.window.showInputBox = async () => 'Prepare'
  const row = {
    ...require('./planFixture.cjs'),
    phase: 'phase',
    sprint: 'sprint',
    title: 'initial',
    minutes: 1,
    criteria: ['The index returns matches', 'The empty list has no rows'],
    after: [],
  }
  api.window.showQuickPick = async (rows) =>
    rows.find((x) => x.design === false) || { generate: async () => JSON.stringify([row]) }
  api.window.showTextDocument = async () => {}
  api.workspace.openTextDocument = async ({ content, language }) => ({
    getText: () =>
      language === 'json'
        ? JSON.stringify([{ ...JSON.parse(content)[0], title: 'edited', minutes: 37 }])
        : content,
  })
  const actions = [undefined, 'Edit', 'Preview', 'Add plan', 'Edit', 'Preview', 'Add plan']
  api.window.showInformationMessage = async () => actions.shift()
  await call('generate', a)
  assert.equal(store.all('select * from imports').length, 0)
  await call('generate', a)
  assert.match(
    store.all("select description from items where title='edited'")[0].description,
    /37 min/,
  )
  await assert.rejects(call('generate', a), /already/)
  assert.equal(store.all('select * from imports').length, 1)
})
test('managed worktree runs Node in each branch, pins approval, rejects drift and cleans only merged tree', async (t) => {
  const { api, workspace, store, inspect, a, b, call, get } = await fixture(t)
  const { git, isolate } = require('../out/git'),
    { set } = require('../out/studio')
  api.workspace.isTrusted = true
  await git(workspace, 'init', '-q')
  await git(workspace, 'config', 'user.name', 'Test')
  await git(workspace, 'config', 'user.email', 'test@example.invalid')
  await git(workspace, 'commit', '--allow-empty', '-m', 'base')
  const head = await git(workspace, 'rev-parse', 'HEAD'),
    root = path.dirname(workspace)
  const commands = {},
    ctx = { subscriptions: [] }
  api.workspace.registerTextDocumentContentProvider = api.workspace.onDidCloseTextDocument =
    () => ({ dispose() {} })
  api.ProcessExecution = class {
    constructor(process, args, options) {
      Object.assign(this, { process, args, options })
    }
  }
  api.Task = class {
    constructor(definition, scope, name, source, execution) {
      Object.assign(this, { definition, scope, name, source, execution })
    }
  }
  api.TaskGroup = { Test: { id: 'test' } }
  api.window.showQuickPick = async (rows) => rows[0]
  api.window.showInputBox = async ({ value }) => value || 'checked'
  api.window.showWarningMessage = async () => undefined
  let end, expected
  const task = {
    name: 'probe',
    scope: api.workspace.workspaceFolders[0],
    group: api.TaskGroup.Test,
    definition: {},
    execution: new api.ProcessExecution('node', ['probe.cjs']),
  }
  api.tasks = {
    onDidEndTask: () => ({}),
    onDidEndTaskProcess: (f) => {
      end = f
      return {}
    },
    fetchTasks: async () => [task],
    executeTask: async (task) => {
      const { options, process, args } = task.execution
      assert.equal(options.cwd, expected)
      const exitCode = require('node:child_process').spawnSync(process, args, {
        cwd: options.cwd,
      }).status
      const execution = { task }
      setImmediate(() => end({ execution, exitCode }))
      return execution
    },
  }
  inspect(
    ctx,
    store,
    (k, f) => (commands[k] = f),
    () => {},
    new Map(),
    () => {},
  )
  t.after(() => ctx.subscriptions.forEach((d) => d.dispose?.()))
  const trees = []
  for (const [n, item] of [a, b].entries()) {
    const tree = await isolate(workspace, root, item.id, head)
    trees.push(tree)
    expected = tree.path
    fs.writeFileSync(path.join(expected, 'probe.cjs'), 'process.exit(' + n + ')')
    await git(expected, 'add', '.')
    await git(expected, 'commit', '-m', 'probe')
    set(store, item.id, 'branch', tree.branch)
    set(store, item.id, 'path', expected)
    await call('start', item)
    set(store, item.id, 'path', workspace)
    await assert.rejects(commands.test(get(item)))
    set(store, item.id, 'path', expected)
    await commands.test(get(item))
    await until(() => store.all('select * from checks').length === n + 1)
  }
  assert.deepEqual(
    store.all('select passed from checks order by rowid').map((x) => x.passed),
    [1, 0],
  )
  await call('complete', a)
  assert.equal(get(a).status, 'done')
  await git(workspace, 'commit', '--allow-empty', '-m', 'new target')
  await assert.rejects(call('merge', a), /target/)
  await call('start', a)
  await call('complete', a)
  await git(trees[0].path, 'commit', '--allow-empty', '-m', 'new source')
  await assert.rejects(call('merge', a), /target/)
  await call('start', a)
  await call('complete', a)
  api.window.showWarningMessage = async (_q, _o, y) => y
  await call('merge', a)
  api.window.showQuickPick = async (rows) => rows[1]
  const dirty = path.join(trees[0].path, 'keep')
  fs.writeFileSync(dirty, 'x')
  await assert.rejects(call('worktree', a))
  fs.unlinkSync(dirty)
  await call('worktree', a)
  assert.ok(!fs.existsSync(trees[0].path) && fs.existsSync(trees[1].path))
})
test('model rejection cancels or executes exactly one explicit alternative', async (t) => {
  const { api, workspace } = await fixture(t),
    dir = path.dirname(workspace)
  api.workspace.getConfiguration = () => ({ get: () => 'pinned' })
  const { providers } = require(path.join(dir, 'out/providers'))
  const old = process.env.PATH
  t.after(() => {
    process.env.PATH = old
  })
  const bin = path.join(dir, 'codex')
  fs.writeFileSync(
    bin,
    '#!/bin/sh\necho "$3" >> attempts\nif [ "$3" = choice ];then echo ok;else echo "model not supported" >&2;exit 1;fi\n',
    { mode: 0o700 },
  )
  process.env.PATH = dir + ':' + old
  const token = { onCancellationRequested: () => ({ dispose() {} }) }
  api.window.showInputBox = async () => undefined
  await assert.rejects(providers(workspace)[0].generate('demo', token))
  api.window.showInputBox = async () => 'choice'
  assert.match(await providers(workspace)[0].generate('demo', token), /ok/)
  assert.equal(
    fs.readFileSync(path.join(workspace, 'attempts'), 'utf8'),
    'pinned\npinned\nchoice\n',
  )
})
test('design settings command restores previous system and preserves rules', async (t) => {
  const { api, a, call, store } = await fixture(t)
  api.workspace.isTrusted = true
  const { setting, set } = require('../out/studio')
  set(store, a.project, 'designRules', 'legacy')
  let width = 4
  api.window.showQuickPick = async (rows) =>
    rows[0].label === 'Locked' ? rows[1] : rows[0].id ? rows[width ? 1 : 2] : []
  api.window.showInputBox = async ({ value }) => value
  api.window.showTextDocument = async () => {}
  api.window.showInformationMessage = async () => 'Save'
  api.workspace.openTextDocument = async ({ content }) => ({
    getText: () => JSON.stringify({ ...JSON.parse(content), spacing: [width] }),
  })
  await call('design', a)
  width = 12
  await call('design', a)
  assert.deepEqual(JSON.parse(setting(store, a.project, 'system')).spacing, [12])
  width = 0
  await call('design', a)
  assert.deepEqual(JSON.parse(setting(store, a.project, 'system')).spacing, [4])
  assert.equal(setting(store, a.project, 'designRules'), 'legacy')
})
test('skill changes invalidate design preview before any write', async (t) => {
  const { api, a, call, store } = await fixture(t)
  api.workspace.isTrusted = true
  api.ProgressLocation = { Notification: 1 }
  api.window.withProgress = (_, f) => f(null, {})
  api.window.showInputBox = async () => 'Design'
  const { set } = require('../out/studio')
  set(store, a.project, 'designSkills', 'interface-design')
  const base = path.join(process.env.CODEX_HOME, 'skills', 'interface-design')
  fs.mkdirSync(base, { recursive: true })
  const pathMd = path.join(base, 'SKILL.md')
  fs.writeFileSync(pathMd, 'name: interface-design\n## One focal\nOne')
  const obj = {
    design: 'demo',
    wireframe: 'safe',
    tasks: [
      {
        ...require('./planFixture.cjs'),
        phase: 'F',
        sprint: 'S',
        title: 'T',
        minutes: 1,
        ui: true,
        criteria: ['Search remains visible', 'The control keeps its label'],
        after: [],
      },
    ],
  }
  api.window.showQuickPick = async (rows) =>
    rows.find((x) => x.design) || { generate: async () => JSON.stringify(obj) }
  api.workspace.openTextDocument = async ({ content }) => ({ getText: () => content })
  api.window.showTextDocument = async () => {}
  api.window.showInformationMessage = async () => {
    fs.appendFileSync(pathMd, 'changed')
    return 'Add plan'
  }
  await assert.rejects(call('generate', a), /changed/)
  assert.equal(store.all('select * from imports').length, 0)
})
test('design review rejects with history then accepts only a verified matrix', async (t) => {
  const { api, workspace, store, a, call, get } = await fixture(t)
  api.workspace.isTrusted = true
  const { git } = require('../out/git'),
    { set } = require('../out/studio'),
    { approve } = require('../out/standards'),
    { key } = require('../out/store')
  await git(workspace, 'init', '-q')
  await git(
    workspace,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-m',
    'base',
  )
  const dir = path.join(process.env.CODEX_HOME, 'skills', 'interface-design')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    'name: interface-design\n## Controls\nCheck spacing.',
  )
  set(store, a.project, 'designSkills', 'interface-design')
  set(store, a.id, 'designBrief', 'demo')
  approve(store, a)
  await call('start', a)
  const screens = []
  for (const theme of ['light', 'dark', 'hc'])
    for (const width of [320, 480, 1024]) {
      const file = theme + width + '.png'
      const { deflateSync, crc32 } = require('node:zlib')
      function chunk(tag, data) {
        const b = Buffer.alloc(data.length + 12)
        b.writeUInt32BE(data.length)
        b.write(tag, 4)
        data.copy(b, 8)
        b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4)
        return b
      }
      const ihdr = Buffer.alloc(13)
      ihdr.writeUInt32BE(width)
      ihdr.writeUInt32BE(64, 4)
      ihdr[8] = 8
      ihdr[9] = 2
      const bytes = Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(Buffer.alloc(64 * (width * 3 + 1)))),
        chunk('IEND', Buffer.alloc(0)),
      ])
      assert.equal(require('../out/standards').validCapture(bytes.subarray(0, 33), width), false)
      fs.writeFileSync(path.join(workspace, file), bytes)
      screens.push({
        file,
        theme,
        width,
        hash: key(bytes.toString('base64')),
        keyboard: true,
        focus: true,
        trap: false,
        motion: true,
        contrast: 7,
        overflow: false,
        changed: false,
      })
    }
  const report = path.join(workspace, 'audit.json')
  const guide = require('../out/standards').sources(store, a.project)[0]
  const write = (findings, hash = guide.hash) =>
    fs.writeFileSync(
      report,
      JSON.stringify({
        screens,
        findings,
        skillChecks: [
          {
            name: guide.name,
            hash,
            element: 'Save button',
            theme: 'dark',
            width: 320,
            check: 'spacing',
            value: 8,
          },
        ],
      }),
    )
  api.window.showInputBox = async ({ prompt }) =>
    prompt.includes('JSON') ? 'audit.json' : 'reason'
  const style = path.join(workspace, 'panel.css')
  fs.writeFileSync(style, '.item{padding:13px;}')
  await assert.rejects(call('complete', a), /panel.css · Spacing/)
  assert.notEqual(get(a).status, 'done')
  fs.writeFileSync(style, '.item{padding:8px;}')
  write([{ severity: 'high' }])
  await assert.rejects(call('complete', a), /critical/)
  write([], 'old')
  await assert.rejects(call('complete', a), /interface-design/)
  write([])
  const baseline = () => require('../out/studio').setting(store, a.project, 'baseline:' + key(a.id))
  api.window.showWarningMessage = async (_, options) => {
    assert.equal(options.detail.match(/No reference/g).length, 9)
    return 'Reject'
  }
  await call('complete', a)
  assert.equal(baseline(), '')
  api.window.showWarningMessage = async () => 'Accept'
  api.window.showInputBox = async ({ prompt }) =>
    prompt.includes('JSON') ? 'audit.json' : undefined
  await call('complete', a)
  assert.equal(baseline(), '')
  assert.equal(store.all("SELECT id FROM activity WHERE source='Design review'").length, 1)
  api.window.showInputBox = async ({ prompt }) =>
    prompt.includes('JSON') ? 'audit.json' : 'The panel keeps the native layout.'
  assert.equal(
    store.all("select summary from activity where tool='Design rejected'")[0].summary,
    'reason',
  )
  assert.notEqual(get(a).status, 'done')
  api.window.showWarningMessage = async () => 'Accept'
  await call('complete', a)
  assert.equal(get(a).status, 'done')
  assert.equal(JSON.parse(baseline()).length, 9)
  assert.equal(
    store.all("SELECT summary FROM activity WHERE tool='Design accepted'")[0].summary,
    'The panel keeps the native layout.',
  )
})

test('Offer setup for an empty trusted folder and keep the workspace clean until approval.', async (t) => {
  const { api, store, workspace } = await fixture(t)
  const dir = path.dirname(process.env.CODEX_HOME)
  const { chatSetup } = require(path.join(dir, 'out/chatSetup'))
  const empty = path.join(dir, 'empty')
  fs.mkdirSync(empty)
  const project = store.project(empty, 'New project')
  const folders = new Map([[project.id, empty]])
  const state = new Map()
  let changed
  const bus = {
    subscribe: (fn) => {
      changed = fn
      return { dispose() {} }
    },
  }
  const commands = {}
  const messages = []
  api.workspace.textDocuments = []
  api.window.showInformationMessage = async (message) => {
    messages.push(message)
  }
  chatSetup(
    {
      subscriptions: [],
      workspaceState: { get: (k) => state.get(k), update: (k, v) => state.set(k, v) },
    },
    store,
    folders,
    bus,
    (id, f) => (commands[id] = f),
  )
  assert.equal(messages.length, 0)
  api.workspace.isTrusted = true
  changed()
  changed()
  assert.equal(messages.length, 1)
  await commands.chatSetup(project)
  assert.deepEqual(fs.readdirSync(empty), [])
  api.window.showInformationMessage = async (_, options) =>
    options?.modal ? 'Add instructions' : undefined
  await commands.chatSetup(project)
  assert.deepEqual(fs.readdirSync(empty).sort(), ['AGENTS.md', 'CLAUDE.md'])
  assert.deepEqual(fs.readdirSync(workspace), [])
})

test('PM-110 Discard the generated plan when the project closes', async (t) => {
  const { api, a, store, call } = await fixture(t)
  api.workspace.isTrusted = true
  api.ProgressLocation = { Notification: 1 }
  api.window.withProgress = (_, f) => f(null, {})
  api.window.showInputBox = async () => 'Check a new API contract.'
  api.window.showQuickPick = async (rows) =>
    rows.find((x) => x.design === false) || {
      generate: async () => {
        api.workspace.workspaceFolders = []
        return '[]'
      },
    }
  await assert.rejects(call('generate', a), /project closed/)
  assert.equal(store.all('select * from imports').length, 0)
})

test('PM-110 Preview and approve a local project guide without changing design rules', async (t) => {
  const { api, store, a, call, workspace } = await fixture(t)
  api.workspace.isTrusted = true
  const { catalog } = require('../out/skillCatalog')
  const { setting } = require('../out/studio')
  const old = setting(store, a.project, 'designRules')
  api.window.showQuickPick = async (rows) =>
    rows[0].label === 'Locked'
      ? rows[1]
      : rows[0].id
        ? rows.find((x) => x.id === 'Review project skills')
        : []
  api.window.showInputBox = async () => 'Do not save this edit.'
  api.workspace.openTextDocument = async ({ content }) => {
    const entries = JSON.parse(content)
    const guide = entries.find((e) => e.name === 'mcp-builder')
    const file = path.join(workspace, guide.path)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '---\nname: mcp-builder\n---\n## Scope\nCheck the result.')
    Object.assign(guide, {
      enabled: true,
      license: 'MIT',
      commit: 'a'.repeat(40),
      sections: ['Scope'],
    })
    return { getText: () => JSON.stringify(entries) }
  }
  api.window.showTextDocument = async () => {}
  api.window.showInformationMessage = async () => 'Preview'
  api.window.showWarningMessage = async (_, options) => {
    assert.match(options.detail, /Check the result/)
    return 'Save'
  }
  await call('design', a)
  assert.deepEqual(
    catalog(store, a.project)
      .filter((x) => x.enabled)
      .map((x) => x.name),
    ['mcp-builder'],
  )
  assert.equal(setting(store, a.project, 'designRules'), old)
})
