import { Store, Item, key } from './store'
import { plan } from './tasks'
import { questions } from './requirements'
import { setting } from './studio'
import { signature } from './standards'
import { currentPreview } from './workflow'

export type Choice = {
  label: string
  description: string
  detail: string
  command: 'complete' | 'design' | 'requirements' | 'versions'
  item: Item
  source: string
  stamp: string
}
export function decisions(s: Store, p: string) {
  const result: Choice[] = []
  const project = s.get(p, p)
  const tasks = plan(s, p).filter((t) => t.kind === 'task')
  const titles = new Map(tasks.map((t) => [t.id, t.title]))
  function add(
    command: Choice['command'],
    item: Item,
    source: string,
    label: string,
    description: string,
    detail: string,
    revision: unknown,
  ) {
    result.push({
      command,
      item,
      source,
      label,
      description,
      detail,
      stamp: key(p, command, source, item.version, revision),
    })
  }
  for (const t of tasks) {
    if (t.status === 'review') {
      const rows = s.all(
        'SELECT r.id,c.rowid,c.passed FROM runs r LEFT JOIN checks c ON c.run=r.id WHERE r.task=? ORDER BY r.started DESC,c.rowid DESC',
        t.id,
      )
      add(
        'complete',
        t,
        t.id,
        'Review · ' + t.title,
        'The task awaits acceptance.',
        'Check the evidence. Accept to release dependent work or request corrections.',
        rows,
      )
    }
    if (t.status !== 'done' && setting(s, t.id, 'designBrief')) {
      const sig = signature(s, t)
      if (sig !== setting(s, t.id, 'designApproval'))
        add(
          'design',
          t,
          t.id,
          'Design · ' + t.title,
          'The design needs approval.',
          'Compare the design with the project rules. Approve to permit work or revise the design.',
          sig,
        )
    }
  }
  for (const q of questions(s, p)) {
    const targets = q.tasks.filter((id) => titles.has(id))
    if (!targets.length) continue
    add(
      'requirements',
      project,
      key(q.refs),
      'Requirement · ' + q.statement,
      targets.map((id) => titles.get(id)).join(', '),
      'Answer the question or defer it. A critical question blocks the linked work.',
      [q, targets],
    )
  }
  const draft = s.all("SELECT 1 FROM sqlite_master WHERE name='pm_versions'").length
    ? currentPreview(s, p)
    : undefined
  if (draft) {
    const changes: string[] = JSON.parse(draft.changes)
    const edges = changes.filter((x) => x.startsWith('↳ '))
    if (edges.length)
      add(
        'versions',
        project,
        draft.id,
        'Dependencies · ' + edges.length + ' proposed changes',
        edges.join(' / '),
        'Review the complete preview. Apply all changes or keep the current plan.',
        draft,
      )
  }
  return result
}
export function resolveDecision(s: Store, p: string, choice: Choice) {
  const current = decisions(s, p).find((x) => x.stamp === choice.stamp)
  if (!current) throw Error('The decision changed. Refresh the list.')
  return current
}
