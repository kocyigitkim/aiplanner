const test = require('node:test'),
  assert = require('node:assert/strict')
const { retain, page } = require('../out/testEvidence')
test('Read full evidence only in the same run and session', () => {
  const client = {},
    log = 'first\n'.repeat(1756),
    id = retain(client, 'run', log, '1').evidenceId
  let offset = '0',
    result = ''
  while (offset) {
    const p = page(client, 'run', id, offset)
    result += p.text
    offset = p.next
  }
  assert.equal(result, log)
  for (const o of ['-1', '2.3', '20000']) assert.throws(() => page(client, 'run', id, o))
  assert.throws(() => page(client, 'run', id, '0', '4097'))
  assert.throws(() => page(client, 'foreign', id))
  assert.throws(() => page({}, 'run', id))
})
