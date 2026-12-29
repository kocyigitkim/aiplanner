const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  http = require('node:http'),
  os = require('node:os'),
  path = require('node:path')
const { Server, Live, record } = require('../out/server')
const { Store } = require('../out/store')
const { start, finish, history } = require('../out/tasks')

test(
  'Codex CLI with isolated Responses fixture: steer, interrupt, second attempt and reopen without replay',
  { timeout: 35000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-transport-'))
    const ws = path.join(dir, 'ws')
    process.env.CODEX_HOME = path.join(dir, 'home')
    fs.mkdirSync(ws)
    fs.mkdirSync(process.env.CODEX_HOME)
    const db = new Store(path.join(dir, 'plan.db'))
    const project = db.project(ws, 'CLI')
    const task = db.create(db.create(db.create(project, 'F'), 'S'), 'Oturum kontrolü', 'Tek mesaj', 'OK')
    const current = () => db.get(project.id, task.id)
    let signal,
      ended,
      run,
      requests = 0
    const received = new Promise((r) => (signal = r))
    const api = http.createServer((req, res) => {
      req.resume()
      if (!req.url.endsWith('/responses')) {
        res.writeHead(404)
        res.end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const id = 'resp_' + ++requests
      const send = (type, props) =>
        res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...props }) + '\n\n')
      send('response.created', { response: { id, status: 'in_progress' } })
      if (requests === 1) {
        signal()
        return
      }
      const item = {
        type: 'message',
        role: 'assistant',
        id: 'msg_2',
        content: [{ type: 'output_text', text: 'OK' }],
      }
      send('response.output_item.done', { output_index: 0, item })
      send('response.completed', { response: { id, status: 'completed', output: [item] } })
      res.end()
    })
    const live = new Live()
    const connect = () =>
      new Server(
        'codex',
        ws,
        (method, p) => {
          if (!run) return
          if (method === 'turn/started') run.turn = p.turn.id
          if (!record(db, run, live, method, p)) return
          if (method === 'turn/completed') ended(p.turn)
        },
        async () => false,
        () => {},
      )
    let server
    t.after(async () => {
      server?.close()
      await server?.stopped
      api.closeAllConnections()
      api.close()
      db.dispose()
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    })
    await new Promise((r) => api.listen(0, '127.0.0.1', r))
    fs.writeFileSync(
      path.join(process.env.CODEX_HOME, 'config.toml'),
      `
model = "gpt-5.4"
model_provider = "pmfixture"
[model_providers.pmfixture]
name = "Local test fixture"
base_url = "http://127.0.0.1:${api.address().port}/v1"
wire_api = "responses"
`,
    )
    server = connect()
    await server.init()
    const thread = await server.thread()
    run = start(db, current(), 'App Server', thread)
    assert.throws(() => start(db, current(), 'App Server', thread))
    const stopped = new Promise((r) => (ended = r))
    const turn = await server.turn(thread, task.title)
    await received
    assert.equal((await server.steer(thread, turn, 'OK')).turnId, turn)
    await server.interrupt(thread, turn)
    assert.equal((await stopped).status, 'interrupted')
    finish(db, current(), 'cancelled')
    assert.equal(current().status, 'cancelled')
    const prev = run.id
    run = start(db, current(), 'App Server', thread)
    assert.notEqual(run.id, prev)
    const result = new Promise((r) => (ended = r))
    const retry = await server.turn(thread, 'OK')
    assert.notEqual(turn, retry)
    assert.equal((await result).status, 'completed')
    server.close()
    await server.stopped
    server = connect()
    await server.init()
    const { thread: data } = await server.read(thread, true)
    assert.deepEqual(
      data.turns.map((t) => t.status),
      ['interrupted', 'completed'],
    )
    assert.equal(data.turns[1].id, retry)
    assert.equal(requests, 2)
    finish(db, current(), 'review')
    assert.deepEqual(
      history(db, current()).map((x) => x.result),
      ['review', 'cancelled'],
    )
  },
)
