const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { olderScript, upgradeCodex } = require('../out/mcpUpgrade')

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pm upgrade '))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const script = (version) =>
    path.join(home, 'local.codex-plan-manager-' + version, 'out', 'mcp.js')
  const previous = script('0.9.9')
  const current = script('0.10.11')
  const database = path.join(home, 'plan.sqlite')
  const file = path.join(home, 'config.toml')
  fs.mkdirSync(path.dirname(current), { recursive: true })
  fs.writeFileSync(current, 'require(' + JSON.stringify(path.resolve('out/store.js')) + ')')
  const cli = (...args) =>
    execFileSync('codex', ['mcp', ...args], {
      cwd: home,
      env: { ...process.env, CODEX_HOME: home },
      encoding: 'utf8',
    })
  const options = {
    home,
    script: current,
    database,
    canWrite: () => true,
    command: (name) => (name === 'node' ? process.execPath : 'codex'),
  }
  const read = () => fs.readFileSync(file, 'utf8')
  return { options, file, cli, read, previous, current, database, script }
}

test('A new Codex process reads the new script and the original database after an upgrade', async (t) => {
  const { options, file, cli, read, previous, current, database } = fixture(t)
  cli('add', 'other', '--', process.execPath, previous, database)
  cli('add', 'plan_manager', '--', process.execPath, previous, database)
  const before = '# Keep this comment.\r\n' + read().replace(/\r?\n/g, '\r\n')
  fs.writeFileSync(file, before, 'utf8')
  const expected = before.replace(
    /(\[mcp_servers\.plan_manager\][^]*?args = \[)([^,]+)/,
    (_, prefix) => prefix + JSON.stringify(current),
  )
  assert.equal(await upgradeCodex(options), true)
  assert.equal(read(), expected)
  const get = (name) => JSON.parse(cli('get', name, '--json')).transport.args
  assert.deepEqual(get('plan_manager'), [current, database])
  assert.deepEqual(get('other'), [previous, database])
  const inode = fs.statSync(file).ino
  assert.equal(await upgradeCodex(options), false)
  assert.equal(fs.statSync(file).ino, inode)
  assert.equal(read(), expected)
})

test('Only an earlier installation in the same extension store can supply the script', (t) => {
  const { script, current } = fixture(t)
  assert(olderScript(script('0.10.9'), current))
  assert(olderScript(script('0.9.99'), current))
  for (const other of [
    current,
    script('0.10.12'),
    script('1.0.0'),
    script('0.9.0-dev'),
    script('0.9.0').replace('local.', 'other.'),
    script('0.9.0') + '.old',
    path.join(path.dirname(current), script('0.9.0')),
  ]) {
    assert.equal(olderScript(other, current), false, other)
  }
})

test('Custom commands, databases, newer installations and untrusted workspaces cause no writes', async (t) => {
  const { file, options, previous, database, script, read } = fixture(t)
  assert.equal(await upgradeCodex(options), false)
  assert.equal(fs.existsSync(file), false)
  const entry = (command, args) =>
    '[mcp_servers.plan_manager]\ncommand = ' +
    JSON.stringify(command) +
    '\nargs = ' +
    JSON.stringify(args) +
    '\n'
  const standard = entry(process.execPath, [previous, database])
  for (const [content, changes] of [
    [entry('custom', [previous, database])],
    [entry(process.execPath, [previous, database + '.other'])],
    [entry(process.execPath, [script('0.11.0'), database])],
    [entry(process.execPath, [previous, database, 'task'])],
    [standard, { canWrite: () => false }],
    [standard.replace('plan_manager', 'unrelated')],
    [standard + 'enabled = false\n'],
    ['invalid text'],
  ]) {
    fs.writeFileSync(file, content)
    const info = fs.statSync(file)
    assert.equal(await upgradeCodex({ ...options, ...changes }), false)
    assert.equal(read(), content)
    assert.equal(fs.statSync(file).ino, info.ino)
  }
})

test('The upgrade stops if trust or the file changes during the CLI check', async (t) => {
  const { file, cli, options, previous, database, read } = fixture(t)
  cli('add', 'plan_manager', '--', process.execPath, previous, database)
  let checked = 0
  const original = read()
  assert.equal(await upgradeCodex({ ...options, canWrite: () => ++checked === 1 }), false)
  assert.equal(checked, 2)
  assert.equal(read(), original)
  const result = upgradeCodex(options)
  fs.appendFileSync(file, '# A concurrent edit.\n')
  assert.equal(await result, false)
  assert.equal(read(), original + '# A concurrent edit.\n')
  assert(!fs.readdirSync(options.home).some((name) => name.endsWith('.tmp')))
})
