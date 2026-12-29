import { Store, Item, transaction } from './store'
import { pauseForTask } from './queue'
import { Run, note, plan } from './tasks'

export function summarize(s: Store, i: Item) {
  const tasks = plan(s, i.project).filter((t) => t.parent === i.id && t.kind === 'task')
  const done = tasks.filter((t) => t.status === 'done').length
  const blocked = tasks.filter((t) => t.status === 'blocked').length
  const checks = s.all<{ passed: number }>(
    `SELECT c.passed FROM checks c JOIN runs r ON r.id=c.run
 JOIN items t ON t.id=r.task WHERE t.parent=? AND t.archived=0`,
    i.id,
  )
  return {
    done,
    blocked,
    remaining: tasks.length - done - blocked,
    tests: checks.length,
    passed: checks.filter((x) => x.passed).length,
  }
}
export function testRun(s: Store, i: Item) {
  return s
    .all<Run>('SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1', i.id)
    .find((r) => !r.ended || i.status === 'review')
}
export function check(s: Store, r: Run, label: string, code: number | undefined, duration: number) {
  transaction(s.db, () => {
    if (!s.all('SELECT 1 FROM runs WHERE id=? AND task=?', r.id, r.task).length) return
    s.run('INSERT INTO checks VALUES(?,?,?,?)', r.id, label, code === 0 ? 1 : 0, duration)
    note(
      s,
      r.id,
      `${label} · ${duration} ms · ${code === 0 ? 'Passed' : code == null ? 'Interrupted' : 'Failed · exit code ' + code}`,
      'Test',
    )
    if (code === 0) return
    const row = s.all<Item>('SELECT * FROM items WHERE id=?', r.task)[0]
    const latest = s.all<Run>(
      'SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
      r.task,
    )[0]
    if (latest.id !== r.id || ['cancelled', 'failed', 'blocked'].includes(row.status)) return
    pauseForTask(s, r.task)
    if (latest.source === 'App Server' && !latest.ended) return
    s.run("UPDATE runs SET ended=coalesce(ended,?),result='failed' WHERE id=?", Date.now(), r.id)
    s.edit(row, { status: 'failed' })
  })
}
export function changes(diff: string) {
  const files: { file: string; before: string[]; after: string[]; plus: number; minus: number }[] =
    []
  let current: (typeof files)[number] | undefined,
    inHunk = false
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      current = undefined
      inHunk = false
    }
    if (!inHunk && line.startsWith('+++ ')) {
      current = {
        file: line.slice(4).replace(/^b\//, ''),
        before: [],
        after: [],
        plus: 0,
        minus: 0,
      }
      files.push(current)
    }
    if (!current) continue
    if (line.startsWith('@@ ')) {
      inHunk = true
      current.before.push(line)
      current.after.push(line)
    } else if (inHunk) {
      if (line.startsWith('+')) {
        current.plus++
        current.after.push(line.slice(1))
      }
      if (line.startsWith('-')) {
        current.minus++
        current.before.push(line.slice(1))
      }
      if (line.startsWith(' ')) {
        current.before.push(line.slice(1))
        current.after.push(line.slice(1))
      }
    }
  }
  return files
}
export function clearHistory(s: Store, project: string) {
  transaction(s.db, () => {
    if (
      s.all(
        'SELECT 1 FROM runs JOIN items ON task=items.id WHERE project=? AND ended IS NULL',
        project,
      ).length
    )
      throw Error('A run is active.')
    s.run('DELETE FROM activity WHERE project=?', project)
    s.run('DELETE FROM runs WHERE task IN (SELECT id FROM items WHERE project=?)', project)
  })
}
export function prune(s: Store, limit: number) {
  transaction(s.db, () => {
    s.run(
      `DELETE FROM activity WHERE id IN (SELECT id FROM activity WHERE run IS NULL ORDER BY coalesce(ended,started) DESC LIMIT -1 OFFSET ?)`,
      limit,
    )
    s.run(
      `DELETE FROM receipts WHERE id IN (SELECT id FROM receipts ORDER BY time DESC LIMIT -1 OFFSET ?)`,
      Math.max(100000, limit * 5),
    )
    s.run(
      'DELETE FROM cursors WHERE rowid NOT IN (SELECT rowid FROM cursors ORDER BY rowid DESC LIMIT 100)',
    )
  })
}
