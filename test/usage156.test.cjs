const test = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  fs = require('node:fs')
test('Check the file content on each read', (t) => {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'src-')),
    s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const p = s.project(root, 'Books'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  const task = s.create(sp, 'View', 'Expected files · view.js')
  const read = (more = {}) =>
    call(s, p.id, 'get_file_context', { id: task.id, path: 'view.js', symbol: 'view', ...more })
      .source
  const write = (x) => fs.writeFileSync(root + '/view.js', 'function view(){ return ' + x + ' }')
  write(1)
  const sourceDigest = read().digest
  assert.deepEqual(read({ sourceDigest }), { digest: sourceDigest, unchanged: true })
  write(2)
  assert.match(read({ sourceDigest }).text, /return 2/)
  assert.throws(() => read({ path: 'other.js' }))
})
