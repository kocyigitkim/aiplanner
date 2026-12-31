const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { chatFiles, writeChatFiles, chatGuidance } = require('../out/chatGuidance')
test('Keep both instruction files short and stable', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-size-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.ok(Buffer.byteLength(chatGuidance) < 2000)
  writeChatFiles(chatFiles(root))
  const next = chatFiles(root)
  assert.deepEqual(
    next.map((f) => f.name),
    ['AGENTS.md', 'CLAUDE.md'],
  )
  for (const f of next) {
    assert.equal(f.before, f.after)
    for (const rule of [
      'plan_manager.get_context',
      'human approval',
      'ASD-STE100',
      'request_handoff',
      'preview_plan',
      'block_task',
    ])
      assert.ok(f.after.includes(rule))
    assert.equal(f.after.match(/get_context/g).length, 1)
  }
})
