const test = require('node:test'),
  assert = require('node:assert/strict')
const { chatFiles, writeChatFiles } = require('../out/chatGuidance'),
  fs = require('node:fs')
test('Use the client sequence and keep the gates', (t) => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  writeChatFiles(chatFiles(dir))
  const files = chatFiles(dir)
  for (const f of files) {
    assert.equal(f.before, f.after)
    assert.match(f.after, /block_task.*submit_review.*human approval/)
    assert.ok(Buffer.byteLength(f.after) < 2000)
  }
  assert.match(files[0].after, /same call only after success/)
  assert.match(files[1].after, /Use separate calls/)
  assert.doesNotMatch(files[1].after, /start script/)
})
