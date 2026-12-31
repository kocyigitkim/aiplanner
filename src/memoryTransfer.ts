import { RevisionIndex } from './memoryIndex'
import { Store, key, transaction } from './store'
import { MemoryRecord, parseMemory, memoryText } from './memory'
import { MemoryFiles } from './memoryFiles'
import { distinct, scan, tracked } from './memoryGraph'
import { syncMemory, registerCapture } from './memoryCapture'
import { setting } from './studio'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  renameSync,
  mkdirSync,
  rmSync,
  existsSync,
  lstatSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'

export function historyPreview(s: Store, p: string, files: MemoryFiles) {
  const ids = new Set(files.list().map((r) => r.id))
  const runs = s
    .all<{ id: string; title: string; checks: number; proofs: number }>(
      `SELECT r.id,i.title,(SELECT count(*) FROM checks WHERE run=r.id) checks,(SELECT count(*) FROM proofs WHERE run=r.id) proofs FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? ORDER BY r.started`,
      p,
    )
    .filter((r) => !ids.has('run-' + r.id))
  const note = setting(s, p, 'memory')
  return { runs, note: !ids.has('project-note') && note ? memoryText(note) : '' }
}
export function importHistory(s: Store, p: string, files: MemoryFiles) {
  const { runs, note } = historyPreview(s, p, files)
  registerCapture(s)
  transaction(s.db, () => {
    for (const r of runs) s.run('INSERT OR IGNORE INTO pm_memory_pending VALUES(?,1)', r.id)
  })
  if (note)
    files.save({
      version: 1,
      id: 'project-note',
      task: p,
      run: 'manual',
      revision: 1,
      state: 'Observed',
      summary: note,
      category: 'Overview',
      evidence: ['Project note'],
      files: [],
    })
  return syncMemory(s, p, files)
}
export async function componentRecords(root: string, p: string, cancel: () => boolean) {
  const revisions = new RevisionIndex(root)
  const paths = tracked(root)
  const graph = scan(root, paths, cancel)
  const rows: MemoryRecord[] = []
  for (const [path, imports] of Object.entries(graph.imports)) {
    if (rows.length % 25 === 0) await new Promise((resolve) => setImmediate(resolve))
    if (cancel()) throw Error('Scan canceled.')
    rows.push(
      parseMemory({
        version: 1,
        id: 'component-' + key(path),
        task: p,
        run: 'scan',
        state: 'Observed',
        category: 'Components',
        revision: 1,
        summary: path,
        revisions: revisions.capture([path, ...imports]),
        files: [path, ...imports].map((path) => ({ path, operation: 'read' })),
        evidence: [
          'Tracked file · ' + path,
          ...imports.map((d) => 'Imports · ' + d),
          ...graph.unresolved[path].map((d) => 'Unresolved · ' + d),
        ],
      }),
    )
  }
  return rows
}
export function backup(rows: MemoryRecord[]) {
  const records = distinct(rows.map(parseMemory))
  return JSON.stringify({ version: 1, records, digest: key(records) }, null, 2)
}
export function readBackup(raw: string) {
  const data = JSON.parse(raw)
  if (data?.version !== 1 || !Array.isArray(data.records) || key(data.records) !== data.digest)
    throw Error('Invalid backup.')
  const rows: MemoryRecord[] = data.records.map(parseMemory)
  if (new Set(rows.map((r) => r.id.toLowerCase())).size !== rows.length)
    throw Error('Duplicate record ID.')
  return rows
}
// Stage the complete merge before replacing the directory. Retain the original for recovery.
export function restore(
  root: string,
  rows: MemoryRecord[],
  before: string,
  trusted: () => boolean,
) {
  const files = new MemoryFiles(root, trusted)
  const existing = files.list()
  if (backup(existing) !== before) throw Error('The records changed. Repeat the preview.')
  const merged = new Map(existing.map((r) => [r.id, r]))
  for (const row of readBackup(backup(rows))) merged.set(row.id, row)
  const dir = join(realpathSync(root), '.aiplanner')
  if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
  if (!lstatSync(dir).isDirectory()) throw Error('Invalid memory folder.')
  const target = join(dir, 'memory'),
    temp = join(dir, 'stage-' + randomUUID()),
    old = join(dir, 'previous-' + randomUUID())
  mkdirSync(temp, { mode: 0o700 })
  try {
    for (const row of merged.values())
      writeFileSync(join(temp, row.id + '.json'), JSON.stringify(row, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600,
      })
    if (backup(files.list()) !== before) throw Error('Repeat the preview.')
    if (existsSync(target)) renameSync(target, old)
    try {
      renameSync(temp, target)
    } catch (e) {
      if (existsSync(old)) renameSync(old, target)
      throw e
    }
  } finally {
    rmSync(temp, { force: true, recursive: true })
  }
}
