const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const o = require('../out/orchestrator')
const { defaults } = require('../out/agentProfiles')
const { isolated } = require('../out/agentIsolation')
const fixtures = [
  [
    'backend',
    'service.js',
    'exports.count = items => items.length;',
    'exports.count = items => items.filter(Boolean).length;',
  ],
  ['frontend', 'badge.css', '.badge { padding: 5px; }', '.badge { padding: 4px; }'],
  ['database', 'index.sql', '-- SQLite', 'CREATE INDEX records_value ON records(value);'],
]
if (process.env.PM_ROLE_LIVE === '1')
  test('PM-222 compare fixed changes with live Codex', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-compare-'))
    try {
      const revision = require('node:crypto')
        .createHash('sha256')
        .update(JSON.stringify(fixtures))
        .digest('hex')
      for (const mode of ['shared', 'specialist']) {
        for (const [role, file, before, expected] of fixtures) {
          const text =
            'Do not call tools. Return only one JSON object with the key content. Replace the content of ' +
            file +
            ' with the exact requested line. Original line ' +
            JSON.stringify(before) +
            '. Requested line ' +
            JSON.stringify(expected)
          const q = {
            bin: 'codex',
            cwd,
            signal: AbortSignal.timeout(60000),
            update() {},
            text,
            readOnly: true,
          }
          const start = Date.now()
          const r = mode === 'shared' ? await o.codex(q) : await isolated(q, defaults().roles[role])
          const ok = JSON.parse(r.text).content.trim() === expected
          console.log(
            JSON.stringify({
              revision,
              role,
              mode,
              ok,
              ms: Date.now() - start,
              tokens: r.tokens,
              selected: r.selectedModel,
              reported: r.reportedModel,
            }),
          )
          assert.ok(ok && r.tokens > 0)
        }
      }
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true })
    }
  })
test('PM-222 reject skipped checks in specialist runs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-skip-'))
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'node -e "console.log(123, \'skipped\')"' } }),
    )
    const check = await o.checkScript(dir, 'test', new AbortController().signal, true)
    assert.equal(check.ok, false)
    assert.match(check.output, /Run all required/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
