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

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { localFile } from './memoryGit'

export type ProofInput = { path: string; hash: string; identity?: string }
export function proofInput(root: string, path: string): ProofInput {
  const file = localFile(root, path)
  const info = statSync(file)
  if (info.size > 8000000) throw Error('Select a file of 8 MB or less.')
  return {
    path,
    identity: info.dev + ':' + info.ino,
    hash: createHash('sha256').update(readFileSync(file)).digest('hex'),
  }
}
// Resolve moves once for a report. Never follow a directory link.
function movedFiles(root: string) {
  const paths = new Map<string, string>()
  const dirs = ['']
  let remaining = 5000
  while (remaining > 0 && dirs.length) {
    const dir = dirs.pop()!
    try {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        if (--remaining <= 0) break
        if (['.git', 'node_modules', '.aiplanner'].includes(entry.name)) continue
        const path = dir ? dir + '/' + entry.name : entry.name
        if (entry.isDirectory()) dirs.push(path)
        if (entry.isFile()) {
          const stat = statSync(join(root, path))
          if (stat.nlink === 1) paths.set(stat.dev + ':' + stat.ino, path)
        }
      }
    } catch {
      continue
    }
  }
  return paths
}
export function inputIndex(root: string) {
  const cache = new Map<string, ProofInput | null>()
  let moved: Map<string, string> | undefined
  function read(path: string) {
    if (!cache.has(path)) {
      try {
        cache.set(path, proofInput(root, path))
      } catch {
        cache.set(path, null)
      }
    }
    return cache.get(path)
  }
  return (input: ProofInput) => {
    let current = read(input.path)
    if (!current && input.identity) {
      const dest = (moved ??= movedFiles(root)).get(input.identity)
      if (dest) current = read(dest)
    }
    return { ...input, currentPath: current?.path, outdated: current?.hash !== input.hash }
  }
}
