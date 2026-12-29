import { isAbsolute, relative, sep } from 'node:path'
import { Store } from './store'
import { memoryPath, MemoryRecord } from './memory'

export function observedFiles(s: Store, project: string, run: string) {
  const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', project)[0].root
  const result = new Map<string, MemoryRecord['files'][number]>()
  const rows = s.all<{ tool: string; files: string }>(
    "SELECT tool,files FROM activity WHERE project=? AND run=? AND files!='[]' ORDER BY rowid",
    project,
    run,
  )
  for (const row of rows) {
    let paths: unknown
    try {
      paths = JSON.parse(row.files)
    } catch {
      continue
    }
    if (!Array.isArray(paths)) continue
    const operation = ['fileChange', 'apply_patch', 'Write', 'Edit'].includes(row.tool)
      ? 'changed'
      : ['read_file', 'Read'].includes(row.tool)
        ? 'read'
        : 'unknown'
    for (const raw of paths) {
      if (typeof raw !== 'string') continue
      try {
        const path = memoryPath((isAbsolute(raw) ? relative(root, raw) : raw).split(sep).join('/'))
        result.set(operation + ' ' + path, { path, operation })
      } catch {
        continue
      }
    }
  }
  return [...result.values()]
}

export function runEvidence(s: Store, run: string) {
  const checks = s.all<{ name: string; passed: number; duration: number }>(
    'SELECT name,passed,duration FROM checks WHERE run=? ORDER BY rowid',
    run,
  )
  const proofs = s.all<{ criterion: string; proof: string }>(
    'SELECT criterion,proof FROM proofs WHERE run=? ORDER BY rowid',
    run,
  )
  const result = s.all<{ result: string }>('SELECT result FROM runs WHERE id=?', run)[0]?.result
  const cause = result === 'failed' || result === 'blocked' ? ['Cause · Unknown'] : []
  return [
    run,
    ...cause,
    ...retryEvidence(s, run),
    ...checks.map(
      (c) => (c.passed ? 'Passed' : 'Failed') + ' · ' + c.name + ' · ' + c.duration + ' ms',
    ),
    ...proofs.map((p) => p.criterion + ' · ' + p.proof),
    ...s
      .all<{ summary: string }>(
        "SELECT summary FROM activity WHERE run=? AND tool='Validation' ORDER BY rowid",
        run,
      )
      .map((row) => 'Agent report · ' + row.summary),
  ]
}

// A later successful test does not prove the cause of an earlier failure.
export function retryEvidence(s: Store, run: string) {
  const previous = s.all<{ id: string }>(
    `SELECT prior.id FROM runs prior JOIN runs current ON current.id=? AND prior.task=current.task
 WHERE prior.rowid<current.rowid ORDER BY prior.rowid DESC LIMIT 1`,
    run,
  )[0]
  if (!previous) return []
  const failed = s.all(
    "SELECT id FROM runs WHERE id=? AND result IN ('failed','blocked')",
    previous.id,
  )
  if (!failed.length) return []
  const lessons = s.all<{ id: string }>(
    "SELECT id FROM activity WHERE run=? AND tool IN ('Decision','Lesson') ORDER BY rowid",
    run,
  )
  return [
    'Previous attempt · ' + previous.id,
    ...lessons.map((l) => 'Proposed correction · ' + l.id),
  ]
}
