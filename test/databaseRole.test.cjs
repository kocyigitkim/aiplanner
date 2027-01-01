const test = require('node:test'),
  a = require('node:assert/strict'),
  { databaseOrder, migrationReport } = require('../out/databaseRole')
test('PM-212 preserve the fixture and reject remote connections', () => {
  const up = 'CREATE INDEX by_value ON records(value)',
    down = 'DROP INDEX by_value'
  const r = migrationReport(':memory:', up, down)
  a.equal(r.ok, true)
  a.match(r.plan[0].detail, /by_value/)
  a.equal(databaseOrder(['supabase/migrations/a.sql'], down).destructive, true)
  a.throws(() => migrationReport('production', up, down), /disposable/)
  a.throws(() => migrationReport(':memory:', up, ''), /restore/)
  a.throws(() => migrationReport(':memory:', up + '; SELECT 1', down), /adapter/)
})
