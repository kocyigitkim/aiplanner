import { gitChanges, projectRoot, fingerprint } from './memoryGit'
import { setting } from './studio'
import { Forecast, unexpected, expectedFiles } from './memoryImpact'
import { observedFiles, runEvidence } from './memoryEvidence'
import { isDeepStrictEqual } from 'node:util'
import { Store, statuses, Status } from './store'
import { MemoryFiles } from './memoryFiles'
import { MemoryRecord } from './memory'

// Record the event in the same transaction as the run. Only a trusted host writes project files.
export function registerCapture(s: Store) {
  s.db.exec(`CREATE TABLE IF NOT EXISTS pm_memory_pending(
 run TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, generation INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS pm_memory_start AFTER INSERT ON runs BEGIN
 INSERT INTO pm_memory_pending VALUES(NEW.id,1); END;
 CREATE TRIGGER IF NOT EXISTS pm_memory_result AFTER UPDATE OF result ON runs BEGIN
 INSERT INTO pm_memory_pending VALUES(NEW.id,1) ON CONFLICT(run) DO UPDATE SET generation=generation+1; END;`)
  for (const [name, event] of [
    ['file', "INSERT ON activity WHEN NEW.files!='[]'"],
    ['update', "UPDATE OF files,run ON activity WHEN NEW.files!='[]'"],
    ['finding', "INSERT ON activity WHEN NEW.tool IN ('Decision','Lesson')"],
    ['test', 'INSERT ON checks'],
    ['proof', 'INSERT ON proofs'],
  ]) {
    s.db.exec(`CREATE TRIGGER IF NOT EXISTS pm_memory_${name} AFTER ${event} BEGIN
 INSERT INTO pm_memory_pending SELECT NEW.run,1 WHERE NEW.run IS NOT NULL ON CONFLICT(run) DO UPDATE SET generation=generation+1; END;`)
  }
}

export function syncMemory(s: Store, project: string, files: MemoryFiles) {
  const events = s.all<{
    id: string
    task: string
    generation: number
    result: Status | null
    title: string
  }>(
    'SELECT r.id,r.task,r.result,q.generation,t.title FROM pm_memory_pending q JOIN runs r ON r.id=q.run JOIN items t ON t.id=r.task WHERE t.project=? ORDER BY r.started',
    project,
  )
  let failed = 0
  for (const e of events) {
    try {
      const id = 'run-' + e.id
      const prev = files.get(id)
      const status =
        e.result && Object.hasOwn(statuses, e.result) ? statuses[e.result] : 'In progress'
      const row: MemoryRecord = {
        version: 1,
        id,
        run: e.id,
        task: e.task,
        revision: prev?.revision ?? 1,
        state: 'Observed',
        category: 'Task history',
        summary: e.title + ' · ' + status,
        files: observedFiles(s, project, e.id),
        evidence: runEvidence(s, e.id),
      }
      const context = setting(s, e.task, 'context:' + e.id)
      if (context) row.snapshot = JSON.parse(context)
      const saved = setting(s, e.task, 'forecast:' + e.id)
      if (saved && e.result) {
        const forecast: Forecast = JSON.parse(saved)
        const root = setting(s, e.task, 'path') || projectRoot(s, project)
        const diff = forecast.base
          ? gitChanges(root, forecast.base)
          : { files: [], evidence: ['Git evidence unavailable'] }
        if (!forecast.base && forecast.local) {
          for (const [path, before] of forecast.local) {
            const after = fingerprint(root, path)
            if (before !== after)
              row.files.push({
                path,
                operation:
                  before === 'missing' ? 'created' : after === 'missing' ? 'deleted' : 'changed',
              })
          }
        }
        row.files = [
          ...new Map(
            [...row.files, ...diff.files].map((f) => [f.path + ' ' + f.operation, f]),
          ).values(),
        ]
        row.evidence.push(
          ...diff.evidence,
          'Forecast · ' + forecast.risk,
          ...unexpected(
            {
              ...forecast,
              paths: [
                ...forecast.paths,
                ...expectedFiles(
                  row.snapshot?.find((line) => line.startsWith('Requirements · ')) ?? '',
                ),
              ],
            },
            row.files.filter((f) => f.operation !== 'read').map((f) => f.path),
          ).map((p) => 'Outside scope · ' + p),
        )
      }
      if (prev && (prev.run !== e.id || prev.task !== e.task || prev.state !== 'Observed'))
        throw Error('Review the saved record.')
      if (!prev) files.save(row)
      else if (!isDeepStrictEqual(prev, row)) files.save({ ...row, revision: prev.revision + 1 })
      for (const finding of s.all<{ id: string; summary: string; tool: string }>(
        "SELECT id,summary,tool FROM activity WHERE project=? AND run=? AND tool IN ('Decision','Lesson')",
        project,
        e.id,
      )) {
        const key = 'finding-' + finding.id
        const existing = files.get(key)
        if (
          existing &&
          existing.task === row.task &&
          existing.run === row.run &&
          existing.state === 'Inferred' &&
          existing.summary === finding.summary &&
          !isDeepStrictEqual(existing.files, row.files)
        ) {
          files.save({ ...existing, files: row.files, revision: existing.revision + 1 })
        } else if (!existing)
          files.save({
            ...row,
            id: key,
            revision: 1,
            summary: finding.summary,
            category: finding.tool === 'Lesson' ? 'Lessons learned' : 'Decisions',
            state: 'Inferred',
            evidence: [e.id, finding.id],
          })
      }
      s.run('DELETE FROM pm_memory_pending WHERE run=? AND generation=?', e.id, e.generation)
    } catch {
      failed++
    }
  }
  return { count: events.length - failed, failed }
}
