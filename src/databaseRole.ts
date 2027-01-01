import { DatabaseSync } from 'node:sqlite'
export function databaseOrder(paths: string[], source: string) {
  const context = paths.join(' ') + ' ' + source
  const engine = /postgres|supabase|jsonb|timestamptz/i.test(context)
    ? 'PostgreSQL'
    : /sqlite|pragma/i.test(context)
      ? 'SQLite'
      : 'Unknown'
  const tool =
    ['prisma', 'knex', 'drizzle', 'alembic', 'flyway', 'supabase'].find((v) =>
      context.toLowerCase().includes(v),
    ) || 'SQL'
  const destructive = /\b(drop|truncate|delete|update|rename|alter\s+column)\b/i.test(source)
  return {
    engine,
    tool,
    destructive,
    instructions:
      'Use synthetic records in a disposable database. Check constraints, indexes, query plans and locks. Compare required values before and after recovery. Get approval before a destructive change. Never connect to production.',
  }
}
// Only accept test statements for the built-in disposable fixture.
export function migrationReport(target: string, forward: string, reverse: string) {
  if (target !== ':memory:') throw Error('Use a disposable database.')
  if (!reverse.trim()) throw Error('Supply a tested restore plan.')
  const allowed =
    /^(?:ALTER TABLE records (?:ADD COLUMN [a-z_]\w* (?:TEXT|INTEGER)|DROP COLUMN [a-z_]\w*)|CREATE INDEX [a-z_]\w* ON records\(value\)|DROP INDEX [a-z_]\w*);?$/i
  for (const sql of [forward, reverse])
    if (!allowed.test(sql.trim())) throw Error('Use an approved database test adapter.')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(
      "CREATE TABLE records(id INTEGER PRIMARY KEY,value TEXT NOT NULL); INSERT INTO records VALUES(1,'one'),(2,'two')",
    )
    const rows = () => JSON.stringify(db.prepare('SELECT id,value FROM records ORDER BY id').all())
    const schema = () =>
      JSON.stringify(db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all())
    const original = rows(),
      definition = schema()
    db.exec(forward)
    const preserved = rows() === original,
      plan = db.prepare('EXPLAIN QUERY PLAN SELECT id FROM records WHERE value=?').all('one')
    db.exec(reverse)
    return { ok: preserved && rows() === original && definition === schema(), plan, preserved }
  } finally {
    db.close()
  }
}
