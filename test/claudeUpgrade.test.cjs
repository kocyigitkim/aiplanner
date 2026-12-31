const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  p = require('node:path')
const { upgradeClaude } = require('../out/mcpUpgrade')
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(p.join(os.tmpdir(), 'pm claude ')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const a = p.join(root, 'a', 'demo'),
    b = p.join(root, 'b', 'demo'),
    file = p.join(root, '.claude.json')
  const script = p.join(root, 'local.codex-plan-manager-0.11.0', 'out', 'mcp.js'),
    old = script.replace('0.11.0', '0.10.11'),
    database = p.join(root, 'plan.sqlite')
  for (const dir of [a, b, p.dirname(script)]) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(script, '')
  const options = { script, database, command: () => process.execPath, canWrite: () => true }
  const local = () => ({
    mcpServers: {
      plan_manager: { type: 'stdio', command: process.execPath, args: [old, database] },
    },
  })
  const config = { ...local(), projects: { [b]: local(), [a]: local() }, other: 'private fixture' }
  const write = () => fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n')
  const read = () => fs.readFileSync(file, 'utf8')
  write()
  return { a, b, file, script, options, config, read, write }
}
test('Only the selected local registration changes. A second activation keeps the same file.', (t) => {
  const f = fixture(t)
  assert.equal(upgradeClaude(f.options, f.a, f.file), true)
  f.config.projects[f.a].mcpServers.plan_manager.args[0] = f.script
  assert.equal(f.read(), JSON.stringify(f.config, null, 2) + '\n')
  const id = fs.statSync(f.file).ino
  assert.equal(upgradeClaude(f.options, f.a, f.file), false)
  assert.equal(fs.statSync(f.file).ino, id)
})
test('Preserve custom commands, other databases, shared servers and untrusted profiles', (t) => {
  const f = fixture(t)
  for (const changes of [
    { canWrite: () => false },
    { command: () => '/custom' },
    { database: 'other' },
  ]) {
    const before = fs.statSync(f.file)
    assert.equal(upgradeClaude({ ...f.options, ...changes }, f.a, f.file), false)
    assert.equal(fs.statSync(f.file).ino, before.ino)
  }
  delete f.config.projects[f.a]
  f.write()
  const before = f.read()
  assert.equal(upgradeClaude(f.options, f.a, f.file), false)
  assert.equal(f.read(), before)
})
test('Invalid JSON and malformed arguments do not cause a write', (t) => {
  const f = fixture(t)
  f.config.projects[f.a].mcpServers.plan_manager.args.push('other')
  f.write()
  for (const text of [f.read(), '{broken']) {
    fs.writeFileSync(f.file, text)
    assert.equal(upgradeClaude(f.options, f.a, f.file), false)
    assert.equal(f.read(), text)
  }
})
test('Resolve the real project root and preserve unrelated number literals', (t) => {
  const f = fixture(t),
    link = p.join(p.dirname(f.a), 'alias')
  fs.symlinkSync(f.a, link, 'junction')
  fs.writeFileSync(f.file, f.read().replace('"private fixture"', '1234567891234567891234'))
  assert(upgradeClaude(f.options, link, f.file))
  assert(f.read().includes('1234567891234567891234'))
  assert.equal(JSON.parse(f.read()).projects[f.a].mcpServers.plan_manager.args[0], f.script)
})
