import { checkSymbols, symbolReferences } from './memoryReferences'
import { RevisionIndex } from './memoryIndex'
import { MemoryRecord, memoryText } from './memory'
import { MemoryFiles } from './memoryFiles'
import { fingerprint, projectRoot } from './memoryGit'
import { Store, key } from './store'
import { setting, set } from './studio'

function signature(s: Store, p: string, r: MemoryRecord, index: RevisionIndex) {
  const revisions = new Map(r.revisions)
  const scoped = new Set(r.symbols?.map((x) => x.path))
  return key(
    r,
    r.files.map((f) => (scoped.has(f.path) ? revisions.get(f.path) : index.get(f.path))),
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
export function revisionDetails(root: string, r: MemoryRecord) {
  return new RevisionIndex(root).compare(r).map(({ path, status, source, value }) => {
    const label = status === 'Unknown' ? 'Unknown revision' : status
    const before = source ? ' · Source ' + source : ''
    return path + ' · ' + label + before + (status === 'Changed' ? ' · Now ' + value : '')
  })
}
export function current(
  s: Store,
  p: string,
  r: MemoryRecord,
  index = new RevisionIndex(projectRoot(s, p)),
): MemoryRecord {
  if (r.state === 'Archived' || r.state === 'Rejected') return r
  const reasons: string[] = []
  if (r.category === 'Decisions' && !r.files.length)
    reasons.push('Unknown source. Check the decision before use.')
  if (r.revisions)
    for (const f of index.compare(r)) {
      if (f.status === 'Changed') {
        const changed = r.category === 'Decisions' ? checkSymbols(index.root, r, f.path) : undefined
        reasons.push(...(changed ?? [f.path + ' changed. Review the reference.']))
      } else if (f.status === 'Missing') reasons.push(f.path + ' is missing. Review the reference.')
      else if (r.category === 'Decisions' && f.value === 'missing')
        reasons.push(f.path + ' has no source file.')
    }
  if (
    !reasons.length &&
    r.state === 'Verified' &&
    (!validSource(s, p, r) || setting(s, p, 'verified:' + r.id) !== signature(s, p, r, index))
  )
    reasons.push('The source or the approval data changed.')
  if (reasons.length)
    return {
      ...r,
      reviewReasons: reasons,
      state: r.files.length || r.state === 'Verified' ? 'Outdated' : r.state,
    }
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
  const { prior = [], reviewReasons: _, ...source } = store.get(r.id) ?? r
  next.prior = [...prior, source]
  next.recorded = Date.now()
  delete next.reviewReasons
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
  const index = new RevisionIndex(projectRoot(s, p))
  if ((action === 'Verify' || action === 'Edit') && r.files.length)
    next.revisions = index.capture(r.files.map((f) => f.path))
  if (action === 'Edit') delete next.symbols
  if (action === 'Verify' && ['Decisions', 'Lessons learned'].includes(next.category)) {
    const symbols = symbolReferences(index.root, next)
    if (symbols.length) next.symbols = symbols
  }
  const saved = store.save(next)
  set(s, p, 'verified:' + r.id, saved.state === 'Verified' ? signature(s, p, saved, index) : '')
  return saved
}
