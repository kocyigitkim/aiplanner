const test = require('node:test'),
  assert = require('node:assert/strict'),
  { guideExcerpts } = require('../out/skillSelection')
test('Both providers use the same complete guide sections', () => {
  const guide = Object.freeze({
    required: true,
    hash: 'digest',
    text: 'Full guide '.repeat(200),
    check: 'Check the ID.',
  })
  const chosen = '## SQL\n' + '📘'.repeat(300)
  const input = [
    guide,
    { required: false, text: '## Other\n' + 'x'.repeat(980) + '\n' + chosen },
    { required: false, text: '## Extra\n' + '📘'.repeat(600) },
  ]
  const out = guideExcerpts(input, 'SQL')
  assert.deepEqual(out[0], guide)
  assert.equal(out[1].text, chosen)
  assert.equal(out[2].text, '')
  assert.ok(Buffer.byteLength(out[1].text + out[2].text) <= 2048)
  assert.equal(input[2].text.length > 1000, true)
})
