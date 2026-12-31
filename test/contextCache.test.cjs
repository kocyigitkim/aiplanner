const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { set } = require('../out/studio'),
  { conditionalContext } = require('../out/contextCache')
test('A session must confirm the current digest', (t) => {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Project')
  t.after(() => s.dispose())
  const read = (a = {}) => call(s, p.id, 'get_context', a)
  const first = read(),
    args = { ifDigest: first.digest },
    second = read(args)
  assert.equal(second.unchanged, true)
  assert.ok(JSON.stringify(second).length < JSON.stringify(first).length)
  assert.equal(read().project.id, p.id)
  set(s, p.id, 'designRules', 'Keep the controls.')
  assert.equal(read(args).project.id, p.id)
  const get = (p, id, guide, ifDigest) =>
    conditionalContext(s, p, 'tool', { id, ifDigest }, { body: 'facts' }, guide)
  const { digest } = get('p', 0, 'a')
  assert.ok(get('other', 0, 'a', digest).body)
  assert.ok(get('p', 0, 'b', digest).body)
  get('p', 0, 'a')
  for (let n = 1; n <= 64; n++) get('p', n, 'a')
  assert.ok(get('p', 0, 'a', digest).body)
})
