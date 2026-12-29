// Explicit integration probe. Uses existing hook trust, never writes CLI settings.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict')
const { Server, Live, record } = require('../out/server'),
  { Store } = require('../out/store'),
  { start } = require('../out/tasks')
const { normalize } = require('../out/hooks'),
  { ingest } = require('../out/activity')
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-live-'))
  const workspace = path.join(dir, 'project')
  fs.mkdirSync(workspace)
  require('node:child_process').execFileSync('git', ['init', '-q'], { cwd: workspace })
  const tool = (name, call_id, args) => ({
    type: 'function_call',
    name,
    call_id,
    arguments: JSON.stringify(args),
  })
  const step = (id, a, b) =>
    tool('update_plan', id, {
      plan: [
        { step: 'Write', status: a },
        { step: 'Run', status: b },
      ],
    })
  const replies = [
    step('p1', 'in_progress', 'pending'),
    {
      type: 'custom_tool_call',
      name: 'apply_patch',
      call_id: 'patch',
      input:
        '*** Begin Patch\n*** Add File: probe-demo.cjs\n+console.log("HOOK_OK")\n*** End Patch',
    },
    step('p2', 'completed', 'in_progress'),
    tool('exec_command', 'cmd', { cmd: 'node probe-demo.cjs', login: false }),
    step('p3', 'completed', 'completed'),
  ]
  let count = 0
  const service = require('node:http').createServer(async (req, res) => {
    if (!req.url.endsWith('/responses')) {
      res.writeHead(404)
      res.end()
      return
    }
    req.resume()
    const id = 'response_' + ++count
    const item = replies[count - 1] ?? {
      type: 'message',
      role: 'assistant',
      id: 'msg_' + count,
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
  const bin = path.join(dir, 'cli')
  fs.writeFileSync(
    bin,
    `#!/bin/sh
exec codex -c 'model="pm-local"' -c 'model_catalog_json=${JSON.stringify(catalog)}' -c 'model_provider="pmfixture"' -c 'model_providers.pmfixture={name="Local",wire_api="responses",base_url="http://127.0.0.1:${service.address().port}/v1"}' "$@"
`,
    { mode: 0o700 },
  )
  const s = new Store(':memory:'),
    p = s.project(workspace, 'probe'),
    task = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    log = path.join(home, 'plan-manager/events.jsonl')
  const offset = fs.existsSync(log) ? fs.statSync(log).size : 0
  let run,
    done = false
  const live = new Live(),
    notices = []
  const server = new Server(
    bin,
    workspace,
    (method, data) => {
      if (!run || data.threadId !== run.session) return
      if (method === 'turn/started') run.turn = data.turn.id
      if (!run.turn) return
      record(s, run, live, method, data)
      if (method === 'item/completed') notices.push([method, data])
      if (method === 'turn/completed') done = true
    },
    async () => false,
    () => {},
  )
  try {
    await server.init()
    const session = await server.thread()
    run = start(s, task, 'App Server', session)
    run.turn = await server.turn(session, 'Run the local two-step probe')
    s.run('update runs set turn=? where id=?', run.turn, run.id)
    for (let n = 0; n < 150 && !done; n++) await new Promise((r) => setTimeout(r, 100))
    const rows = () =>
      s.all('select tool,call,exitCode,files,summary from activity where run=?', run.id)
    const events = fs.existsSync(log)
      ? fs
          .readFileSync(log)
          .subarray(offset)
          .toString()
          .trim()
          .split('\n')
          .flatMap((x) => {
            try {
              const e = normalize(JSON.parse(x))
              return e?.session === session ? [e] : []
            } catch {
              return []
            }
          })
      : []
    console.log({
      done,
      requests: count,
      tools: rows().map((x) => [x.tool, x.call, x.exitCode]),
      events: events.map((x) => [
        x.event,
        x.tool,
        x.call,
        x.turn === run.turn,
        x.code,
        x.files.length,
      ]),
    })
    assert.ok(done)
    assert.equal(
      fs.readFileSync(path.join(workspace, 'probe-demo.cjs'), 'utf8').trim(),
      'console.log("HOOK_OK")',
    )
    assert.ok(rows().some((x) => x.tool === 'commandExecution' && x.exitCode === 0))
    assert.ok(
      rows().some(
        (x) =>
          x.tool === 'fileChange' &&
          JSON.parse(x.files).length === 1 &&
          x.files.includes('probe-demo.cjs'),
      ),
    )
    const calls = events.filter((e) => e.event === 'PostToolUse')
    for (const id of ['patch', 'cmd', 'p2', 'p3']) {
      const e = calls.find((x) => x.call === id)
      assert.ok(
        e && e.turn === run.turn && e.roots.includes(p.id) && rows().some((x) => x.call === id),
      )
    }
    assert.deepEqual(
      ['p2', 'p3'].map((id) =>
        JSON.parse(rows().find((r) => r.call === id).summary).map((x) => x.status),
      ),
      [
        ['done', 'running'],
        ['done', 'done'],
      ],
    )
    for (const e of events.filter((e) => !e.event.endsWith('ToolUse'))) ingest(s, e)
    for (const tool of ['SessionStart', 'UserPromptSubmit', 'Stop'])
      assert.ok(
        rows().some((x) => x.tool === tool),
        tool,
      )
    const size = rows().length
    for (const [method, data] of notices) record(s, run, live, method, data)
    for (const e of events) ingest(s, e)
    assert.equal(rows().length, size)
    console.log(
      rows()
        .filter((r) => r.tool === 'update_plan')
        .map((r) => r.summary),
    )
  } finally {
    server.close()
    service.closeAllConnections()
    service.close()
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
