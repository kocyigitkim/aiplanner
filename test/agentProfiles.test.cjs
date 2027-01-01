const test = require('node:test'),
  a = require('node:assert/strict'),
  p = require('../out/agentProfiles'),
  o = require('../out/orchestrator')
test('PM-204 reject an invalid role before dispatch', () => {
  const u = p.defaults(),
    v = structuredClone(u)
  v.roles.extra = v.roles.frontend
  let calls = 0
  a.throws(() => {
    o.session('p', [], 'Autonomous', v)
    calls++
  }, /roles/)
  a.equal(calls, 0)
  delete v.roles.extra
  u.roles.frontend.paths = ['web']
  a.throws(() => p.freezeProfiles(u, v), /limits/)
  v.roles.reviewer.tools.push('write')
  a.throws(() => p.validate(v), /reviewer/)
})
test('PM-204 isolate profiles and keep legacy sessions', () => {
  const u = p.defaults(),
    x = o.session('p', [], 'Assisted', u)
  u.roles.frontend.minutes = 1
  a.equal(x.profiles.roles.frontend.minutes, 30)
  a.throws(() => x.profiles.roles.backend.paths.push('other'))
  const old = o.session('p', [])
  old.provider = 'Claude Code'
  delete old.profiles
  const saved = o.restore({ all: () => [{ value: JSON.stringify(old) }] }, 'p')
  a.equal(saved.provider, 'Claude Code')
  a.equal(saved.reviewer, 'Codex')
})
