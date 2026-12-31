import { fingerprint } from './memoryGit'
import { DatabaseSync } from 'node:sqlite'
import { MemoryRecord, parseMemory } from './memory'

// Keep the derived index in the extension host. JSON is the portable source.
export class MemoryIndex {
  private readonly db = new DatabaseSync(':memory:')
  constructor() {
    this.db.exec(`CREATE TABLE records(id TEXT PRIMARY KEY, task TEXT, state TEXT, body TEXT);
 CREATE INDEX tasks ON records(task);
 CREATE TABLE paths(path TEXT,id TEXT,PRIMARY KEY(path,id));`)
  }
  rebuild(rows: Iterable<MemoryRecord>) {
    const insert = this.db.prepare('INSERT INTO records VALUES(?,?,?,?)')
    const link = this.db.prepare('INSERT OR IGNORE INTO paths VALUES(?,?)')
    this.db.exec('BEGIN;DELETE FROM paths;DELETE FROM records')
    try {
      for (const value of rows) {
        const r = parseMemory(value)
        insert.run(
          r.id,
          r.task,
          r.state,
          [
            r.summary,
            r.category,
            ...(r.snapshot ?? []),
            r.request ? JSON.stringify(r.request) : '',
            ...r.files.map((f) => f.path),
          ]
            .join('\n')
            .toLowerCase(),
        )
        for (const f of r.files) link.run(f.path, r.id)
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  search(
    filter: { task?: string; file?: string; text?: string; state?: MemoryRecord['state'] } = {},
  ) {
    const clauses: string[] = [],
      args: string[] = []
    for (const col of ['task', 'state'] as const) {
      if (filter[col]) {
        clauses.push(col + '=?')
        args.push(filter[col])
      }
    }
    if (filter.file) {
      clauses.push('id IN (SELECT id FROM paths WHERE path=?)')
      args.push(filter.file)
    }
    if (filter.text) {
      clauses.push('instr(body,?)>0')
      args.push(filter.text.toLowerCase())
    }
    const sql =
      'SELECT id FROM records' +
      (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '') +
      ' ORDER BY id'
    return this.db
      .prepare(sql)
      .all(...args)
      .map((r) => String(r.id))
  }
  dispose() {
    this.db.close()
  }
}

// Use one file read per path in a scan. Start a new cache for the next scan.
export class RevisionIndex {
  private readonly cache = new Map<string, string>()
  constructor(readonly root: string) {}
  get(path: string) {
    if (!this.cache.has(path)) this.cache.set(path, fingerprint(this.root, path))
    return this.cache.get(path)!
  }
  capture(paths: Iterable<string>): [string, string][] {
    return [...new Set(paths)].sort().map((path) => [path, this.get(path)])
  }
  compare(record: MemoryRecord) {
    const originals = new Map(record.revisions)
    return this.capture(record.files.map((f) => f.path)).map(([path, value]) => {
      const source = originals.get(path)
      const status = !source
        ? 'Unknown'
        : source === value
          ? 'Current'
          : value === 'missing'
            ? 'Missing'
            : 'Changed'
      return { path, source, value, status }
    })
  }
}
