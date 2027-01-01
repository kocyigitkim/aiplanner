const { route } = require('../out/agentRouting'),
  p = require('../out/agentProfiles').defaults(),
  test = require('node:test'),
  a = require('node:assert/strict')
test('PM-206 assign each path once and isolate guides', () => {
  const guides = [{ id: 'a#postgresql-best-practices' }, { id: 'b#frontend-design' }]
  const plan = (files) => route(files, 'UI', [], p, guides)
  a.deepEqual(plan(['web/app.tsx'])[0].skills, [guides[1]])
  const orders = plan(['a.tsx', 'a.tsx', 'db/a.sql', 'tests/a.test.tsx'])
  a.deepEqual(
    orders.map((o) => [o.role, o.files]),
    [
      ['frontend', ['a.tsx']],
      ['database', ['db/a.sql']],
      ['tester', ['tests/a.test.tsx']],
    ],
  )
  a.throws(() => plan(['frontend/db/query.sql']), /one owner/)
})
