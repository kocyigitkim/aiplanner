import { randomUUID } from 'node:crypto'
import type { Step } from './activity'
import { executionKey } from './planInputs'
import { approvedSteps } from './planScope'
import { setting, set } from './studio'
import { Store, Item, transaction } from './store'
import { active, plan, ready, note, Run } from './tasks'

export type Queue = {
  sprint: string
  state: 'running' | 'paused' | 'done' | 'cancelled'
  tasks: string[]
}
export type Decision = 'Try again' | 'Skip' | 'Cancel queue'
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
      throw Error('The queue changed. Check it again.')
    const last = s.all<Run>(
      'SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
      item.id,
    )[0]
    if (last) note(s, last.id, choice, 'Queue')
    else
      s.run(
        "INSERT INTO activity(id,project,source,tool,started,summary) VALUES(lower(hex(randomblob(16))),?,'Local','Queue',?,?)",
        item.project,
        Date.now(),
        item.id + ' · ' + choice,
      )
    if (choice === 'Try again') s.edit(current, { status: 'pending' })
    if (choice === 'Skip') q.tasks = q.tasks.filter((id) => id !== item.id)
    if (choice === 'Cancel queue') q.state = 'cancelled'
    save(s, q)
    return q
  })
}
export function next(s: Store, sprint: Item, q: Queue) {
  if (q.state !== 'running') return
  const tasks = plan(s, sprint.project).filter(
    (i) => i.parent === sprint.id && q.tasks.includes(i.id),
  )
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

// Keep one owner across extension hosts. A dead process cannot retain a run.
function ownsConnection(value: string) {
  if (!value) return false
  const pid = Number(value.split('/')[0])
  if (!Number.isSafeInteger(pid) || pid < 1) return true
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

function checkRun(s: Store, item: Item, run: Run) {
  const task = s.get(item.project, item.id)
  const saved = active(s, task)
  const version = setting(s, task.id, 'version:' + run.id)
  const baseline = setting(s, task.id, 'plan:' + run.id)
  if (
    task.archived ||
    task.status !== 'running' ||
    task.version !== item.version ||
    (version && Number(version) !== task.version) ||
    !ready(s, task.id) ||
    (baseline && baseline !== executionKey(s, task)) ||
    !plan(s, task.project).some((x) => x.id === task.id)
  )
    throw Error('The task or its prerequisites changed. Review the plan before you reconnect.')
  if (
    !saved ||
    saved.source !== 'App Server' ||
    run.source !== saved.source ||
    run.task !== saved.task ||
    saved.id !== run.id ||
    saved.session !== run.session ||
    saved.turn !== run.turn
  )
    throw Error('The run changed. Check the current session.')
}

function savedPlan(s: Store, task: Item, run: Run): Step[] {
  const row = s.all<{ summary: string }>(
    `SELECT summary FROM activity WHERE project=? AND run=?
    AND source='App Server' AND tool='update_plan' AND result='completed' AND summary!=''
    AND session=? AND turn=? ORDER BY ended DESC,rowid DESC LIMIT 1`,
    task.project,
    run.id,
    run.session,
    run.turn,
  )[0]
  if (!row) return []
  let steps
  try {
    steps = JSON.parse(row.summary)
  } catch {
    throw Error('Check the saved task steps.')
  }
  const names = approvedSteps(task)
  if (
    !Array.isArray(steps) ||
    steps.length > 300 ||
    (names && names.length !== steps.length) ||
    steps.some(
      (e, i) =>
        typeof e?.step !== 'string' ||
        !e.step.trim() ||
        (names && names[i] !== e.step) ||
        !['pending', 'running', 'done'].includes(e.status),
    )
  )
    throw Error('The saved steps do not match the task. Review the plan.')
  if (names) {
    const done = steps.filter((e) => e.status === 'done').length
    if (steps.some((e, n) => e.status !== (n < done ? 'done' : n === done ? 'running' : 'pending')))
      throw Error('Check the order of the saved steps.')
  }
  return steps
}

export function claimRun(s: Store, item: Item, run: Run) {
  const name = 'owner:' + run.id
  const owner = process.pid + '/' + randomUUID()
  const steps = transaction(s.db, () => {
    checkRun(s, item, run)
    if (ownsConnection(setting(s, item.id, name)))
      throw Error('Another window owns this run. Use that window.')
    const steps = savedPlan(s, item, run)
    set(s, item.id, name, owner)
    set(s, item.id, 'version:' + run.id, String(item.version))
    return steps
  })
  return {
    steps,
    check() {
      if (setting(s, item.id, name) !== owner) throw Error('The run belongs to another window.')
      checkRun(s, item, run)
    },
    release() {
      s.run('DELETE FROM preferences WHERE item=? AND name=? AND value=?', item.id, name, owner)
      if (active(s, item)?.id !== run.id)
        s.run('DELETE FROM preferences WHERE item=? AND name=?', item.id, 'version:' + run.id)
    },
  }
}
