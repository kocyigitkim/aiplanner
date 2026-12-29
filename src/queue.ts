import { Store, Item, transaction } from './store'
import { plan, ready, note, Run } from './tasks'

export type Queue = {
  sprint: string
  state: 'running' | 'paused' | 'done' | 'cancelled'
  tasks: string[]
}
export type Decision = 'Yeniden dene' | 'Atla' | 'Kuyruğu iptal et'
export function queue(s: Store, sprint: Item): Queue | undefined {
  const row = s.all<{ state: Queue['state']; tasks: string }>(
    'SELECT * FROM queue WHERE sprint=?',
    sprint.id,
  )[0]
  return row ? { sprint: sprint.id, state: row.state, tasks: JSON.parse(row.tasks) } : undefined
}
export function save(s: Store, q: Queue) {
  s.run('INSERT OR REPLACE INTO queue VALUES(?,?,?)', q.sprint, q.state, JSON.stringify(q.tasks))
}
export function pause(s: Store, sprint: Item) {
  const q = queue(s, sprint)
  if (q?.state === 'running') save(s, { ...q, state: 'paused' })
}
export function pauseForTask(s: Store, task: string) {
  const row = s.all<Item>(
    'SELECT parent.* FROM items t JOIN items parent ON t.parent=parent.id WHERE t.id=?',
    task,
  )[0]
  if (row && queue(s, row)?.tasks.includes(task)) pause(s, row)
}
export function decide(s: Store, sprint: Item, item: Item, choice: Decision) {
  return transaction(s.db, () => {
    const q = queue(s, sprint)
    const current = s.get(sprint.project, item.id)
    if (
      !q ||
      q.state !== 'paused' ||
      !q.tasks.includes(item.id) ||
      current.parent !== sprint.id ||
      current.version !== item.version ||
      !['failed', 'blocked', 'cancelled'].includes(current.status)
    )
      throw Error('Kuyruk değişti. Yeniden kontrol edin.')
    const last = s.all<Run>(
      'SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
      item.id,
    )[0]
    if (last) note(s, last.id, choice, 'Kuyruk')
    else
      s.run(
        "INSERT INTO activity(id,project,source,tool,started,summary) VALUES(lower(hex(randomblob(16))),?,'Yerel','Kuyruk',?,?)",
        item.project,
        Date.now(),
        item.id + ' · ' + choice,
      )
    if (choice === 'Yeniden dene') s.edit(current, { status: 'pending' })
    if (choice === 'Atla') q.tasks = q.tasks.filter((id) => id !== item.id)
    if (choice === 'Kuyruğu iptal et') q.state = 'cancelled'
    save(s, q)
    return q
  })
}
export function next(s: Store, sprint: Item, q: Queue) {
  if (q.state !== 'running') return
  const tasks = plan(s, sprint.project).filter((i) => i.parent === sprint.id && q.tasks.includes(i.id))
  if (tasks.length !== q.tasks.length) {
    q.state = 'paused'
    save(s, q)
    return
  }
  const remaining = tasks.filter((i) => i.status !== 'done')
  if (!remaining.length) {
    q.state = 'done'
    save(s, q)
    return
  }
  if (
    remaining.some((i) => i.status !== 'pending') ||
    s.all(
      'SELECT 1 FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND r.ended IS NULL',
      sprint.project,
    ).length
  ) {
    q.state = 'paused'
    save(s, q)
    return
  }
  const task = remaining.find((i) => ready(s, i.id))
  if (!task) {
    q.state = 'paused'
    save(s, q)
  }
  return task
}
