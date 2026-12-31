const test = require('node:test')
const assert = require('node:assert/strict')
const { evidence } = require('../out/reconcile')
test('VS Code MCP binds only unique successful start result', () => {
  const r = { id: 'run', task: 'task', started: 123, source: 'MCP' }
  const item = {
    type: 'mcpToolCall',
    server: 'plan_manager',
    tool: 'start_task',
    status: 'completed',
    arguments: { id: 'task' },
    result: { content: [{ text: JSON.stringify(r) }] },
  }
  const thread = { source: 'vscode', id: 'session', turns: [{ id: 'turn', items: [item] }] }
  assert.deepEqual(evidence([thread], r), { session: 'session', turn: 'turn' })
  for (const change of [{ id: 'other' }, { task: 'other' }, { started: 124 }])
    assert.equal(evidence([thread], { ...r, ...change }), undefined)
  assert.equal(evidence([thread, thread], r), undefined)
  assert.equal(evidence([{ ...thread, source: 'cli' }], r), undefined)
  item.status = 'failed'
  assert.equal(evidence([thread], r), undefined)
})

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { Store } = require('../out/store')
const { call } = require('../out/mcp')
const { reconcile } = require('../out/reconcile')

function windows(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pm-windows-')))
  const s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  function open(name) {
    const cwd = path.join(tmp, name, 'demo')
    fs.mkdirSync(cwd, { recursive: true })
    const project = s.project(cwd, 'demo')
    const sprint = s.create(s.create(project, 'Phase'), 'Sprint')
    const task = s.create(sprint, 'Search')
    call(s, project.id, 'get_context', {})
    call(s, project.id, 'get_task', { id: task.id })
    const run = call(s, project.id, 'start_task', { id: task.id })
    s.run(
      "INSERT INTO activity(id,project,source,session,turn,tool) VALUES(?,?,'Codex','session','turn','Command')",
      name,
      project.id,
    )
    const linked = () => {
      const { session, turn } = s.all('SELECT session,turn FROM runs WHERE id=?', run.id)[0]
      const [event] = s.all('SELECT run FROM activity WHERE id=?', name)
      return [session, turn, event.run]
    }
    return { project, cwd, run, linked }
  }
  const a = open('first'),
    b = open('second')
  const thread = (cwd, id = 'session', run = a.run) => ({
    id,
    cwd,
    source: 'vscode',
    updatedAt: Date.now() / 1000,
    turns: [
      {
        id: 'turn',
        items: [
          {
            type: 'mcpToolCall',
            server: 'plan_manager',
            tool: 'start_task',
            status: 'completed',
            arguments: { id: run.task },
            result: { content: [{ text: JSON.stringify(run) }] },
          },
        ],
      },
    ],
  })
  const threads = []
  const reads = []
  let onRead = () => {}
  t.mock.method(require('../out/server'), 'Server', function (_bin, root) {
    this.init = async () => {}
    this.request = async (method, params) => {
      assert.equal(method, 'thread/list')
      assert.equal(params.cwd, root)
      return { data: threads.map(({ listing, ...item }) => listing || item) }
    }
    this.read = async (id) => {
      reads.push(id)
      onRead()
      return { thread: threads.find((x) => x.id === id) }
    }
    this.close = () => {}
  })
  const sync = (win = a, root = win.cwd, valid = () => true) =>
    reconcile(s, win.project.id, root, () => 'codex', valid)
  return {
    a,
    b,
    threads,
    reads,
    thread,
    sync,
    duringRead: (fn) => {
      onRead = fn
    },
  }
}

const empty = [null, null, null]
test('A window cannot bind another project with the same folder name', async (t) => {
  const { a, b, thread, threads, reads, sync } = windows(t)
  threads.push(thread(b.cwd))
  assert.equal(await sync(a, b.cwd), false)
  assert.equal(await sync(), false)
  assert.deepEqual(reads, [])
  threads[0].listing = thread(a.cwd)
  assert.equal(await sync(), false)
  assert.deepEqual(a.linked(), empty)
  assert.deepEqual(b.linked(), empty)
})

test('A missing thread directory does not hide valid evidence in the same window', async (t) => {
  const { a, b, thread, threads, sync } = windows(t)
  const missing = thread(path.join(a.cwd, 'removed'), 'stale')
  missing.listing = { ...missing, cwd: undefined }
  threads.push(missing, thread(a.cwd))
  assert.equal(await sync(), true)
  assert.deepEqual(a.linked(), ['session', 'turn', a.run.id])
  assert.deepEqual(b.linked(), empty)
  assert.equal(await sync(), false)
  threads.splice(0, threads.length, thread(b.cwd, 'session', b.run))
  assert.equal(await sync(b), false)
  assert.deepEqual(b.linked(), empty)
})

test('A window change during thread lookup cancels all writes', async (t) => {
  const { a, b, thread, threads, sync, duringRead } = windows(t)
  let current = a
  threads.push(thread(a.cwd))
  duringRead(() => {
    current = b
  })
  assert.equal(await sync(a, a.cwd, () => current === a), false)
  assert.deepEqual(a.linked(), empty)
  assert.deepEqual(b.linked(), empty)
})

test('A folder link cannot redirect an open window to a second project', async (t) => {
  const { a, b, thread, threads, sync, duringRead } = windows(t)
  const link = path.join(path.dirname(a.cwd), 'alias')
  fs.symlinkSync(a.cwd, link, 'junction')
  threads.push(thread(a.cwd))
  duringRead(() => {
    fs.unlinkSync(link)
    fs.symlinkSync(b.cwd, link, 'junction')
  })
  assert.equal(await sync(a, link), false)
  assert.deepEqual(a.linked(), empty)
  assert.deepEqual(b.linked(), empty)
})
