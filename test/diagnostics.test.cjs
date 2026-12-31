const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const p = require('node:path')
const { connections, versionNumber } = require('../out/diagnostics')
const { key } = require('../out/store')
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(p.join(os.tmpdir(), 'pm-check-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const script = require.resolve('../out/mcp')
  const profile = p.join(root, '.claude.json')
  const database = p.join(root, 'plan.sqlite')
  const entry = { command: process.execPath, args: [script, database], type: 'stdio' }
  const save = (e) =>
    fs.writeFileSync(
      profile,
      JSON.stringify({
        private: 'SECRET',
        projects: { [root]: { mcpServers: { plan_manager: e } } },
      }),
    )
  save(entry)
  const cli = p.join(root, 'cli')
  const mock = (code) =>
    fs.writeFileSync(cli, '#!' + process.execPath + '\n' + code, { mode: 0o700 })
  mock(
    `console.log(process.argv[2]==='--version'?'1.2.3':JSON.stringify(${JSON.stringify({ enabled: true, transport: entry })}))`,
  )
  const options = {
    root,
    project: key(root),
    profile,
    database,
    script,
    hostId: require('../out/buildIdentity').verifiedBuild(),
    version: require('../package.json').version,
    command: (n) => (n === 'node' ? process.execPath : cli),
    trusted: () => true,
  }
  return { entry, save, mock, options }
}
test('Both providers use the bundled MCP server without a database write', async (t) => {
  const { options: o } = fixture(t)
  const info = fs.statSync(o.profile)
  const results = await connections(o)
  for (const line of results)
    assert.match(line, /CLI 1\.2\.3 .*Script .*Project folder OK .*MCP ready/)
  assert.equal(fs.existsSync(o.database), false)
  assert.deepEqual(fs.statSync(o.profile).mtimeMs, info.mtimeMs)
  assert.equal(fs.statSync(o.profile).ino, info.ino)
  assert.ok(
    (await connections({ ...o, version: 'old' })).every((x) => x.includes('Reload the extension')),
  )
})
test('A missing CLI or stale local registration has a separate recovery action', async (t) => {
  const { options: o, save, entry } = fixture(t)
  save({ ...entry, args: ['SECRET', o.database] })
  const results = await connections({
    ...o,
    command: (n) => (n === 'codex' ? '/missing/SECRET' : o.command(n)),
  })
  assert.match(results[0], /Codex · CLI unavailable.*Check the Codex installation/)
  assert.match(results[1], /Claude Code · CLI 1.2.3 · MCP script.*claude mcp get/)
  assert.doesNotMatch(results.join(' '), /SECRET|plan.sqlite/)
})
test('A stalled Codex lookup leaves the Claude Code result available', async (t) => {
  const { options, mock } = fixture(t)
  mock("if(process.argv[2]==='--version')console.log('1.2.3');else setInterval(()=>{},10000)")
  const start = Date.now()
  const [a, b] = await connections(options, 1800)
  assert.match(a, /registration timed out.*codex mcp get/)
  assert.match(b, /Claude Code.*MCP ready/)
  assert.ok(Date.now() - start < 10000)
})
test('An untrusted or different root cannot start a CLI', async (t) => {
  const { options } = fixture(t)
  let calls = 0
  const o = {
    ...options,
    command: () => {
      calls++
      throw Error('SECRET')
    },
  }
  assert.ok(
    (await connections({ ...o, trusted: () => false })).every((x) => x.includes('trusted folder')),
  )
  assert.ok(
    (await connections({ ...o, project: 'other' })).every((x) => x.includes('registered project')),
  )
  assert.equal(calls, 0)
})
test('Discard private output and reject custom commands', async (t) => {
  const { options, mock, entry, save } = fixture(t)
  assert.equal(versionNumber('SECRET 1.2.3'), undefined)
  assert.equal(versionNumber('codex-cli 0.180.0'), '0.180.0')
  assert.equal(versionNumber('codex-cli 0.180.0-alpha.5.1'), '0.180.0-alpha.5.1')
  assert.equal(versionNumber('codex-cli 0.180.0-SECRET'), undefined)
  assert.equal(versionNumber('2.1.348 (Claude Code)'), '2.1.348')
  save({ ...entry, command: 'SECRET' })
  mock("if(process.argv[2]==='--version')console.log('1.2.3');else console.log('SECRET')")
  const results = await connections(options)
  assert.match(results[0], /registration unavailable/)
  assert.match(results[1], /Node.js does not match/)
  assert.doesNotMatch(results.join(' '), /SECRET/)
})
test('PM-112 Compare exact builds for both probes without opening a chat', async (t) => {
  const { options: o, save, entry, mock } = fixture(t)
  for (const line of await connections(o)) {
    assert.ok(line.includes(o.hostId.slice(0, 12)))
    assert.match(line, /probe only.*Open chats were not checked/)
  }
  for (const line of await connections({ ...o, hostId: '0'.repeat(64) })) {
    assert.match(line, /build differs.*Reload/)
    assert.doesNotMatch(line, /MCP ready/)
  }
  const script = p.join(o.root, 'old.cjs')
  const transport = { ...entry, args: [script, o.database] }
  save(transport)
  mock(
    "console.log(process.argv[2]==='--version'?'1.2.3':JSON.stringify(" +
      JSON.stringify({ enabled: true, transport }) +
      '))',
  )
  for (const [buildId, expected] of [
    [undefined, /no build ID.*Update/],
    [null, /invalid.*Reinstall/],
    ['SECRET', /invalid.*Reinstall/],
  ]) {
    const hello = {
      id: 1,
      result: { serverInfo: { name: 'plan-manager', version: o.version, buildId } },
    }
    const tools = { id: 2, result: { tools: [{ name: 'get_context' }] } }
    fs.writeFileSync(
      script,
      [hello, tools]
        .map((x) => 'console.log(' + JSON.stringify(JSON.stringify(x)) + ')')
        .join('\n'),
    )
    for (const line of await connections({ ...o, script })) {
      assert.match(line, expected)
      assert.doesNotMatch(line, /MCP ready|SECRET/)
    }
  }
  assert.equal(fs.existsSync(o.database), false)
})
