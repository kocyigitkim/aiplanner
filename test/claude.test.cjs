const { test } = require('node:test')
const assert = require('node:assert/strict')
const { planningArgs, claudePlan } = require('../out/claude')
test('Claude planning disables tools and skips cancelled requests', async () => {
  assert.equal(planningArgs[planningArgs.indexOf('--tools') + 1], '')
  assert.ok(planningArgs.includes('--strict-mcp-config'))
  assert.equal(
    await claudePlan('missing', process.cwd(), 'private', { isCancellationRequested: true }),
    '',
  )
})

test('Claude CLI binds MCP writes to one task and leaves acceptance to the user', (t) => {
  const { Store } = require('../out/store'),
    { claudeArgs } = require('../out/claude')
  const fs = require('node:fs'),
    path = require('node:path')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'Claude test '))
  const s = new Store(path.join(dir, 'plan.sqlite'))
  t.after(() => {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const p = s.project(dir, 'Demo'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  const a = s.create(sp, 'Task A'),
    b = s.create(sp, 'Task B')
  const args = claudeArgs(process.execPath, path.resolve('out/mcp.js'), s.path, a.id)
  const spec = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.plan_manager
  const send = (requests) =>
    require('node:child_process')
      .execFileSync(spec.command, spec.args, {
        cwd: dir,
        encoding: 'utf8',
        input:
          requests
            .map(([name, params], id) =>
              JSON.stringify({
                jsonrpc: '2.0',
                id,
                method: name === 'list' ? 'tools/list' : 'tools/call',
                params: { name, arguments: params || {} },
              }),
            )
            .join('\n') + '\n',
      })
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x).result)
  const [list, ctx, read, wrong, start] = send([
    ['list'],
    ['get_context'],
    ['get_task', { id: a.id }],
    ['start_task', { id: b.id }],
    ['start_task', { id: a.id }],
  ])
  assert.equal(wrong.isError, true)
  assert.ok(!ctx.isError && !read.isError)
  assert.equal(list.tools.length, 14)
  assert.ok(list.tools.some((t) => t.name === 'submit_memory'))
  assert.ok(list.tools.some((t) => t.name === 'analyze_impact'))
  const run = JSON.parse(start.content[0].text).id
  const [mem, report, wrongTask, wrongRun, submitted] = send([
    ['get_task_memory', { id: a.id }],
    ['analyze_impact', { id: a.id }],
    ['get_task_memory', { id: b.id }],
    ...['other', run].map((value) => [
      'submit_memory',
      {
        id: a.id,
        run: value,
        note: 'Test decision',
        kind: 'Decision',
        reason: 'Maintain compatibility.',
        alternative: 'Rewrite.',
      },
    ]),
  ])
  assert.ok(!mem.isError && !report.isError && !submitted.isError)
  assert.ok(wrongTask.isError && wrongRun.isError)
  const result = send([
    ...[0, 1, 2].map((n) => [
      'report_progress',
      {
        id: a.id,
        run,
        steps: JSON.stringify(
          ['Read', 'Test'].map((step, i) => ({
            step,
            status: i < n ? 'completed' : i === n ? 'in_progress' : 'pending',
          })),
        ),
      },
    ]),
    ['submit_review', { id: a.id, run, note: 'tests passed' }],
    ['complete_task', { id: a.id }],
  ])
  assert.ok(result.slice(0, 4).every((r) => !r.isError))
  assert.equal(result.at(-1).isError, true)
  assert.equal(s.get(p.id, a.id).status, 'review')
  assert.equal(s.get(p.id, b.id).status, 'pending')
})
