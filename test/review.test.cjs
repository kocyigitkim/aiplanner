const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { execFile } = require('node:child_process')
const { Store } = require('../out/store')
const { start, finish } = require('../out/tasks')
const { check, changes, summarize, prune, clearHistory } = require('../out/review')
const { details } = require('../out/details')
const { record, Live } = require('../out/server')
test('real two-process race creates only one MCP run', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-race-'))
  const s = new Store(path.join(root, 'db')),
    p = s.project(root, 'P')
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const task = s.create(s.create(s.create(p, 'F'), 'S'), 'T')
  const launch = () =>
    new Promise((resolve, reject) => {
      const proc = execFile(
        process.execPath,
        [path.resolve('out/mcp.js'), s.path],
        { cwd: root, env: { ...process.env, CODEX_HOME: root } },
        (err, out) => {
          if (err) return reject(err)
          resolve(JSON.parse(out.trim().split('\n').at(-1)).result)
        },
      )
      for (const [name, args] of [
        ['get_context', {}],
        ['get_task', { id: task.id }],
      ])
        proc.stdin.write(
          JSON.stringify({ id: name, method: 'tools/call', params: { name, arguments: args } }) +
            '\n',
        )
      proc.stdin.end(
        JSON.stringify({
          id: 1,
          method: 'tools/call',
          params: { name: 'start_task', arguments: { id: task.id } },
        }) + '\n',
      )
    })
  const [a, b] = await Promise.all([launch(), launch()])
  assert.equal([a, b].filter((x) => !x.isError).length, 1)
  assert.match(
    (a.isError ? a : b).content[0].text,
    /get_context|version|chang|Another session owns this run/i,
  )
  assert.equal(s.all('SELECT * FROM runs').length, 1)
})
test('test evidence, history isolation, sprint summary, diff replacement, privacy and pruning', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const p = s.project(process.cwd(), 'Project'),
    other = s.project(os.tmpdir(), 'Other')
  const sp = s.create(s.create(p, 'A'), 'Sprint')
  const a = s.create(sp, '<script>', '', 'Criterion')
  const b = s.create(sp, 'B')
  const c = s.create(s.create(s.create(other, 'A'), 'Sprint'), 'C')
  const r = start(s, a, 'App Server', 'thread', 'turn')
  const live = new Live()
  const notify = (method, data) =>
    record(s, r, live, method, { threadId: 'thread', turnId: 'turn', ...data })
  notify('item/completed', {
    item: { type: 'fileChange', id: 'file', changes: [{ path: 'a.ts', diff: 'SECRET' }] },
  })
  notify('item/completed', {
    item: { type: 'commandExecution', id: 'read', command: 'cat private.ts', exitCode: 0 },
  })
  assert.equal(s.all('select * from checks').length, 0)
  const diff = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+SECRET\n'
  notify('turn/diff/updated', { diff })
  notify('turn/diff/updated', { diff })
  assert.equal(changes(live.diff)[0].plus, 1)
  assert.equal(changes(live.diff)[0].minus, 1)
  check(s, r, 'unit', 0, 25)
  assert.throws(() => finish(s, s.get(p.id, a.id), 'done', ['tested']), /turn/)
  finish(s, s.get(p.id, a.id), 'review')
  finish(s, s.get(p.id, a.id), 'done', ['tested'])
  const fail = start(s, b, 'Local')
  check(s, fail, 'lint', 1, 30)
  assert.equal(s.get(p.id, b.id).status, 'failed')
  assert.deepEqual(summarize(s, sp), { done: 1, blocked: 0, remaining: 1, tests: 2, passed: 1 })
  const html = details(s, s.get(p.id, a.id))
  assert.match(html, /App Server · a.ts/)
  assert.match(html, /25 ms/)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /SECRET|private.ts/)
  assert.ok(!JSON.stringify(s.all('SELECT * FROM activity')).includes('SECRET'))
  start(s, c, 'Local')
  for (let n = 0; n < 15; n++)
    s.run("INSERT INTO activity(id,tool,source,started) VALUES(?,'Bash','Hook',?)", String(n), n)
  prune(s, 10)
  assert.equal(s.all('select * from activity where run IS NULL').length, 10)
  clearHistory(s, p.id)
  assert.equal(s.all('select * from runs').length, 1)
  assert.equal(s.all('select * from checks').length, 0)
})

test('proofs stay with their attempt and common evidence renders once', () => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Raf'),
    sp = s.create(s.create(p, 'Plan'), 'Sprint')
  const a = s.create(sp, 'Raf testi', '', 'Kayıt\nArama'),
    get = () => s.get(p.id, a.id)
  const old = start(s, a, 'Local')
  finish(s, get(), 'failed')
  const current = start(s, get(), 'Local')
  finish(s, get(), 'done', ['Kayıt · Chrome <ok>', 'Arama · Chrome <ok>'])
  assert.doesNotMatch(details(s, get(), undefined, old.id), /Chrome/)
  const html = details(s, get(), undefined, current.id)
  assert.match(html, /Shared evidence · Chrome &lt;ok&gt;/)
  assert.doesNotMatch(html, /Record — Record/)
  const report = require('../out/board').report(s, sp)
  assert.equal(report.split('Chrome').length, 2)
  assert.match(report, /Arama/)
  s.db.close()
})
