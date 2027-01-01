const test = require('node:test'),
  a = require('node:assert/strict'),
  r = require('../out/roleRecovery')
test('PM-220 keep the lease across restarts and bound retries', () => {
  const state = {},
    id = r.beginAttempt(state, 'developer')
  const restored = JSON.parse(JSON.stringify(state))
  a.throws(() => r.beginAttempt(restored, 'developer'), /interrupted/)
  r.endAttempt(restored, id)
  a.notEqual(r.beginAttempt(restored, 'tester'), id)
  r.failure(state, 'test: invalid value 22ms', 2)
  a.throws(() => r.failure(state, 'test: invalid value 24ms', 2), /Repeated/)
  a.throws(() => r.failure({}, 'test: invalid', 0))
  a.throws(() => r.unchanged('old', 'edited'), /conflicting/)
})
