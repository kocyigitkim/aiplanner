import { validateEdit } from './planScope'
import { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'

// Translate only labels that the extension stored before version 0.9.1.
const legacy = new Map(
  Object.entries({
    'Görsel ret': 'Design rejected',
    'Tasarım kontrolü': 'Design check',
    'Git kabulü': 'Git acceptance',
    Yerel: 'Local',
    Kuyruk: 'Queue',
    Kabul: 'Acceptance',
    Not: 'Note',
    Başarısız: 'Failed',
    Kesildi: 'Interrupted',
    Bilinmiyor: 'Unknown',
    Başarılı: 'Successful',
    Tamamlandı: 'Complete',
    Reddedildi: 'Declined',
    İptal: 'Canceled',
    İzin: 'Permission',
    Alındı: 'Received',
  }),
)
export function activityLabel(value: string) {
  return legacy.get(value) ?? value
}

export const statuses = {
  pending: 'Pending',
  running: 'In progress',
  review: 'In review',
  done: 'Complete',
  blocked: 'Blocked',
  failed: 'Failed',
  cancelled: 'Canceled',
}
export type Status = keyof typeof statuses
export type Kind = 'project' | 'phase' | 'sprint' | 'task'
export type Item = {
  id: string
  project: string
  parent: string | null
  kind: Kind
  title: string
  description: string
  criteria: string
  status: Status
  archived: number
  position: number
  version: number
}
const schema = `
CREATE TABLE projects(id TEXT PRIMARY KEY, root TEXT NOT NULL UNIQUE, created INTEGER NOT NULL);
CREATE TABLE items(
 id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), parent TEXT,
 kind TEXT NOT NULL CHECK(kind IN ('project','phase','sprint','task')),
 title TEXT NOT NULL CHECK(length(trim(title))>0), description TEXT NOT NULL DEFAULT '',
 criteria TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','review','done','blocked','failed','cancelled')),
 archived INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(project,id), FOREIGN KEY(project,parent) REFERENCES items(project,id)
);
CREATE INDEX siblings ON items(project,parent,position);
CREATE TABLE dependencies(task TEXT REFERENCES items(id), prerequisite TEXT REFERENCES items(id), PRIMARY KEY(task,prerequisite));
CREATE TABLE runs(id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES items(id), source TEXT NOT NULL,
 session TEXT, turn TEXT, started INTEGER NOT NULL, ended INTEGER, result TEXT);
CREATE UNIQUE INDEX one_attempt ON runs(task) WHERE ended IS NULL;
CREATE TABLE activity(id TEXT PRIMARY KEY, project TEXT REFERENCES projects(id), run TEXT REFERENCES runs(id) ON DELETE CASCADE,
 source TEXT NOT NULL, session TEXT, turn TEXT, agent TEXT, call TEXT, tool TEXT NOT NULL,
 started INTEGER, ended INTEGER, result TEXT, exitCode INTEGER, files TEXT NOT NULL DEFAULT '[]', summary TEXT NOT NULL DEFAULT '');
CREATE INDEX history ON activity(project,run,started);
`

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  if (db.isTransaction) {
    const save = 'nested_' + randomUUID().replaceAll('-', '')
    db.exec('SAVEPOINT ' + save)
    try {
      const value = work()
      db.exec('RELEASE ' + save)
      return value
    } catch (e) {
      db.exec('ROLLBACK TO ' + save + '; RELEASE ' + save)
      throw e
    }
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
export function migrate(
  db: DatabaseSync,
  migrations = [
    schema,
    'CREATE TABLE receipts(id TEXT PRIMARY KEY,time INTEGER); CREATE TABLE cursors(id TEXT PRIMARY KEY,offset INTEGER,tail TEXT)',
    `
CREATE TABLE proofs(task TEXT REFERENCES items(id),criterion TEXT,proof TEXT NOT NULL,run TEXT REFERENCES runs(id) ON DELETE CASCADE, PRIMARY KEY(task,criterion));
CREATE TABLE imports(project TEXT,hash TEXT,PRIMARY KEY(project,hash));
CREATE TABLE queue(sprint TEXT PRIMARY KEY, state TEXT NOT NULL, tasks TEXT NOT NULL);
CREATE TABLE checks(run TEXT REFERENCES runs(id) ON DELETE CASCADE, name TEXT, passed INTEGER, duration INTEGER);
`,
    `CREATE TABLE pm_permit(task TEXT PRIMARY KEY, action TEXT NOT NULL);
CREATE TRIGGER pm_guard_start BEFORE INSERT ON runs WHEN NEW.source='MCP'
AND NOT EXISTS(SELECT 1 FROM pm_permit WHERE task=NEW.task AND action='start')
BEGIN SELECT RAISE(ABORT,'Update the MCP server. Read the task plan.'); END;
CREATE TRIGGER pm_guard_review BEFORE UPDATE OF result ON runs WHEN NEW.source='MCP' AND NEW.result='review' AND OLD.ended IS NULL
AND NOT EXISTS(SELECT 1 FROM pm_permit WHERE task=NEW.task AND action='review')
BEGIN SELECT RAISE(ABORT,'Report progress with MCP.'); END;
CREATE TRIGGER pm_guard_done BEFORE UPDATE OF status ON items WHEN NEW.status='done' AND OLD.status!='done'
AND (SELECT source FROM runs WHERE task=NEW.id ORDER BY started DESC,rowid DESC LIMIT 1)='MCP'
AND (OLD.status!='review' OR NOT EXISTS(SELECT 1 FROM pm_permit WHERE task=NEW.id AND action='accept'))
BEGIN SELECT RAISE(ABORT,'Human approval is necessary.'); END;`,
    `CREATE TABLE preferences(item TEXT REFERENCES items(id) ON DELETE CASCADE,name TEXT,value TEXT,PRIMARY KEY(item,name));
CREATE INDEX attempts ON runs(task,started DESC);
CREATE INDEX events_by_run ON activity(run,tool,started);
CREATE INDEX run_checks ON checks(run);
CREATE INDEX run_proofs ON proofs(run);`,
  ],
) {
  transaction(db, () => {
    const current = Number(db.prepare('PRAGMA user_version').get()!.user_version)
    if (current > migrations.length) throw Error('A later version created this database.')
    for (let i = current; i < migrations.length; i++) {
      db.exec(migrations[i])
      db.exec('PRAGMA user_version=' + (i + 1))
    }
  })
}
export function key(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
export class Store {
  readonly db: DatabaseSync
  constructor(
    readonly path: string,
    readOnly = false,
  ) {
    if (readOnly) {
      this.db = new DatabaseSync(path, { readOnly: true })
      return
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL')
      migrate(this.db)
      this.db.exec(`CREATE TABLE IF NOT EXISTS pm_evidence(
        id INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        criterion TEXT NOT NULL, origin TEXT NOT NULL CHECK(origin IN ('Local','CI','Approval')),
        command TEXT, exitCode INTEGER, duration INTEGER, inputs TEXT NOT NULL, digest TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS pm_evidence_link ON pm_evidence(run,criterion);`)
    } catch (e) {
      this.db.close()
      throw e
    }
  }
  dispose() {
    this.db.close()
  }
  all<T>(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).all(...args) as T[]
  }
  run(sql: string, ...args: SQLInputValue[]) {
    return this.db.prepare(sql).run(...args)
  }
  project(folder: string, name: string) {
    const root = realpathSync.native(folder)
    const id = key(root)
    const now = Date.now()
    transaction(this.db, () => {
      this.run('INSERT OR IGNORE INTO projects VALUES(?,?,?)', id, root, now)
      this.run(
        "INSERT OR IGNORE INTO items(id,project,kind,title,created,updated) VALUES(?,?,'project',?,?,?)",
        id,
        id,
        name,
        now,
        now,
      )
    })
    return this.get(id, id)
  }
  get(project: string, id: string) {
    const item = this.all<Item>('SELECT * FROM items WHERE project=? AND id=?', project, id)[0]
    if (!item) throw Error('Cannot find the item in this project.')
    return item
  }
  list(project: string) {
    return this.all<Item>(
      'SELECT * FROM items WHERE project=? ORDER BY position,created,id',
      project,
    )
  }
  create(parent: Item, title: string, description = '', criteria = '') {
    const kind = ({ project: 'phase', phase: 'sprint', sprint: 'task', task: null } as const)[
      parent.kind
    ]
    if (!kind || !title.trim()) throw Error('Invalid title or parent.')
    const id = randomUUID(),
      now = Date.now()
    this.run(
      `INSERT INTO items(id,project,parent,kind,title,description,criteria,created,updated,position)
      SELECT ?,?,?,?,?,?,?,?,?,COALESCE(MAX(position),-1)+1 FROM items WHERE parent=?`,
      id,
      parent.project,
      parent.id,
      kind,
      title.trim(),
      description,
      criteria,
      now,
      now,
      parent.id,
    )
    return this.get(parent.project, id)
  }
  edit(
    item: Item,
    fields: Partial<Pick<Item, 'title' | 'description' | 'criteria' | 'archived' | 'status'>>,
  ) {
    const next = { ...item, ...fields }
    if (
      item.kind === 'task' &&
      (next.description !== item.description || next.criteria !== item.criteria)
    )
      validateEdit(item, next)
    if (item.status === 'done' && item.criteria !== next.criteria) next.status = 'review'
    const r = this.run(
      `UPDATE items SET title=?,description=?,criteria=?,archived=?,status=?,version=version+1,updated=?
      WHERE project=? AND id=? AND version=? AND kind!='project'`,
      next.title.trim(),
      next.description,
      next.criteria,
      next.archived,
      next.status,
      Date.now(),
      item.project,
      item.id,
      item.version,
    )
    if (!r.changes) throw Error('The item changed. Refresh the tree and try again.')
    return this.get(item.project, item.id)
  }
  move(item: Item, target: Item) {
    transaction(this.db, () => {
      const current = this.get(item.project, item.id),
        dest = this.get(item.project, target.id)
      if (current.id === dest.id) return
      const same = current.kind === dest.kind
      const parent = same ? dest.parent : dest.id
      const allowed = { phase: 'project', sprint: 'phase', task: 'sprint', project: '' }
      if (
        !parent ||
        this.get(item.project, parent).kind !== allowed[current.kind] ||
        dest.archived ||
        current.version !== item.version
      )
        throw Error('The target is invalid or the item changed.')
      const group = this.list(item.project).filter((i) => i.parent === parent && i.id !== item.id)
      group.splice(same ? group.findIndex((i) => i.id === dest.id) : group.length, 0, current)
      group.forEach((i, pos) => {
        if (i.position !== pos || i.parent !== parent)
          this.run(
            'UPDATE items SET parent=?,position=?,version=version+1,updated=? WHERE id=?',
            parent,
            pos,
            Date.now(),
            i.id,
          )
      })
    })
  }
}

export type Filter = { text?: string; status?: Status; sprint?: string; archives?: boolean }
export function tree(rows: Item[], filter: Filter = {}) {
  const byId = new Map(rows.map((i) => [i.id, i]))
  const visible = new Set<string>(),
    totals = new Map<string, { done: number; total: number }>()
  for (const row of rows) {
    const chain: Item[] = []
    for (let i: Item | undefined = row; i; i = i.parent ? byId.get(i.parent) : undefined)
      chain.push(i)
    const archived = chain.some((i) => i.archived)
    if (!archived && row.kind === 'task')
      for (const i of chain) {
        const p = totals.get(i.id) ?? { done: 0, total: 0 }
        p.total++
        if (row.status === 'done') p.done++
        totals.set(i.id, p)
      }
    if (!filter.archives && archived) continue
    const q = filter.text
      ?.trim()
      .toLocaleLowerCase('en-US')
      .replace(/\u0307/g, '')
    if (
      q &&
      !row.id.includes(q) &&
      !row.title
        .toLocaleLowerCase('en-US')
        .replace(/\u0307/g, '')
        .includes(q)
    )
      continue
    if (filter.status && (row.kind !== 'task' || filter.status !== row.status)) continue
    if (filter.sprint && !chain.some((i) => i.id === filter.sprint)) continue
    for (const i of chain) visible.add(i.id)
  }
  function progress(id: string) {
    const { done, total } = totals.get(id) ?? { done: 0, total: 0 }
    return {
      done,
      total,
      label: total ? `${done}/${total} · ${Math.round((100 * done) / total)}%` : '0/0',
    }
  }
  return { items: rows.filter((i) => visible.has(i.id)), progress }
}

// BEGIN IMMEDIATE isolates the permit from concurrent and legacy clients.
export function permitted<T>(
  s: Store,
  task: string,
  action: 'start' | 'review' | 'accept',
  work: () => T,
) {
  return transaction(s.db, () => {
    s.run('INSERT INTO pm_permit VALUES(?,?)', task, action)
    const result = work()
    s.run('DELETE FROM pm_permit WHERE task=?', task)
    return result
  })
}
