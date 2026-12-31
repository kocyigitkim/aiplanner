const test = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { set } = require('../out/studio')
test('Share equivalent compact reads only within the same policy and query', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project')
  t.after(() => s.dispose())
  const read = (a) => call(s, p.id, 'get_context', a)
  const ifDigest = read({}).digest
  assert.equal(read({ detail: 'compact', query: '  ', ifDigest }).unchanged, true)
  assert.ok(read({ detail: 'full', ifDigest }).plan)
  const other = read({ query: 'src/mcp.ts', detail: 'compact', ifDigest })
  assert.ok(other.plan)
  assert.equal(
    read({ detail: 'compact', query: 'src/mcp.ts', ifDigest: other.digest }).unchanged,
    true,
  )
  set(s, p.id, 'designRules', 'Preserve the current layout.')
  assert.ok(read({ ifDigest }).project)
})
