import { MemoryRecord, memoryText } from './memory'
import { MemoryFiles } from './memoryFiles'
import { fingerprint, projectRoot } from './memoryGit'
import { Store, key } from './store'
import { setting, set } from './studio'

function signature(s: Store, p: string, r: MemoryRecord) {
  const root = projectRoot(s, p)
  return key(
    r,
    r.files.map((f) => fingerprint(root, f.path)),
    setting(s, p, 'designRules'),
    setting(s, p, 'system'),
    r.run === 'manual' ? setting(s, p, 'memory') : '',
  )
}
export function validSource(s: Store, p: string, r: MemoryRecord) {
  if (
    r.run === 'entry' &&
    r.id.startsWith('entry-') &&
    ['Task rules', 'Decisions'].includes(r.category)
  )
    return (
      s.list(p).some((t) => t.kind === 'task' && t.id === r.task) && r.evidence.includes(r.task)
    )
  if (r.task === p && r.run === 'manual')
    return r.id === 'project-note' && !!setting(s, p, 'memory')
  if (r.task === p && r.run === 'scan')
    return (
      r.files.length > 0 &&
      r.id === 'component-' + key(r.files[0].path) &&
      fingerprint(projectRoot(s, p), r.files[0].path) !== 'missing'
    )
  return (
    !!s.all(
      'SELECT r.id FROM runs r JOIN items i ON i.id=r.task WHERE r.id=? AND r.task=? AND i.project=?',
      r.run,
      r.task,
      p,
    ).length &&
    r.evidence.includes(r.run) &&
    (!r.id.startsWith('finding-') ||
      s
        .all<{ id: string }>(
          'SELECT id FROM activity WHERE run=? AND project=? AND id=?',
          r.run,
          p,
          r.id.slice(8),
        )
        .some((a) => r.evidence.includes(String(a.id))))
  )
}
export function current(s: Store, p: string, r: MemoryRecord): MemoryRecord {
  if (
    r.state === 'Verified' &&
    (!validSource(s, p, r) || setting(s, p, 'verified:' + r.id) !== signature(s, p, r))
  )
    return { ...r, state: 'Outdated' }
  return r
}
export function reviewMemory(
  s: Store,
  p: string,
  store: MemoryFiles,
  r: MemoryRecord,
  action: 'Edit' | 'Verify' | 'Reject' | 'Archive',
  input = '',
) {
  if (
    s.all('SELECT id FROM runs WHERE id=? AND (ended IS NULL OR result=?)', r.run, 'review')
      .length &&
    r.id.startsWith('run-')
  )
    throw Error('Finish the task before you change the run record.')
  const next = { ...r, revision: r.revision + 1 }
  if (action === 'Edit') {
    next.summary = memoryText(input)
    next.state = 'Inferred'
  }
  if (action === 'Archive') next.state = 'Archived'
  if (action === 'Reject') {
    next.state = 'Rejected'
    next.evidence = [...r.evidence, 'Reason · ' + memoryText(input, 480)]
  }
  if (action === 'Verify') {
    if (
      !validSource(s, p, r) ||
      ['Rejected', 'Archived', 'Outdated'].includes(current(s, p, r).state)
    )
      throw Error('Check the source and edit the record before approval.')
    next.state = 'Verified'
  }
  const saved = store.save(next)
  set(s, p, 'verified:' + r.id, saved.state === 'Verified' ? signature(s, p, saved) : '')
  return saved
}
