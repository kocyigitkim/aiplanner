import { Store, key, Item, transaction } from './store'
import { Event } from './hooks'
import { ready, active, plan } from './tasks'
import { randomUUID } from 'node:crypto'

export function ingest(s: Store, e: Event) {
  const project = e.roots.find((r) => s.all('SELECT 1 FROM projects WHERE id=?', r).length) ?? null
  const pair = e.session && e.turn && e.call && e.event.endsWith('ToolUse')
  const id = pair ? key(project ?? e.roots, e.session, e.turn, e.agent, e.call, e.tool) : key(e)
  const matches =
    project && e.session && e.turn
      ? s.all<{ id: string; source: string }>(
          `SELECT r.id,r.source FROM runs r JOIN items i ON r.task=i.id
     WHERE i.project=? AND r.session=? AND r.turn=?`,
          project,
          e.session,
          e.turn,
        )
      : []
  // The server already records tool calls, but not the hook lifecycle.
  if (
    matches.length === 1 &&
    matches[0].source === 'App Server' &&
    e.event.endsWith('ToolUse') &&
    !e.agent
  )
    return
  if (project && e.session && !e.turn && e.event === 'SessionStart') {
    const first = s.all<{ id: string; source: string }>(
      'SELECT r.id,r.source FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND r.session=? ORDER BY r.started LIMIT 1',
      project,
      e.session,
    )[0]
    if (first) matches.push(first)
  }
  if (!matches.length && project && e.session && e.turn && !e.agent) {
    const linked = s.all<{ id: string; source: string }>(
      "SELECT r.id,r.source FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND r.session=? AND r.turn IS NULL AND r.ended IS NULL AND r.source='MCP'",
      project,
      e.session,
    )
    if (
      linked.length === 1 &&
      s.run('UPDATE runs SET turn=? WHERE id=? AND turn IS NULL', e.turn, linked[0].id).changes
    )
      matches.push(linked[0])
  }
  const run = matches.length === 1 ? matches[0].id : null
  const post = e.event === 'PostToolUse'
  s.run(
    `INSERT INTO activity(id,project,run,source,session,turn,agent,call,tool,started,ended,result,exitCode,files,summary)
    VALUES(?,?,?,'Hook',?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET started=coalesce(started,excluded.started),ended=coalesce(ended,excluded.ended),
    result=coalesce(result,excluded.result),exitCode=coalesce(exitCode,excluded.exitCode),
    files=CASE WHEN excluded.files='[]' THEN files ELSE excluded.files END,
    summary=CASE WHEN excluded.summary='' THEN summary ELSE excluded.summary END`,
    id,
    project,
    run,
    e.session,
    e.turn,
    e.agent,
    e.call,
    e.tool,
    post ? null : e.time,
    post || (!pair && !e.event.endsWith('ToolUse')) ? e.time : null,
    e.event === 'Interrupt' ? 'Interrupted' : e.result,
    post ? e.code : null,
    JSON.stringify(e.files),
    e.plan.length ? JSON.stringify(e.plan) : '',
  )
}
export function assign(s: Store, item: Item, session: string, turn: string) {
  if (item.kind !== 'task' || !session || !turn)
    throw Error('Select a task, a session, and a turn.')
  return transaction(s.db, () => {
    if (!ready(s, item.id) || !plan(s, item.project).some((i) => i.id === item.id))
      throw Error('Check the task scope and prerequisites.')
    const prior = s.all<{ id: string; task: string }>(
      `SELECT r.id,r.task FROM runs r JOIN items i ON r.task=i.id WHERE i.project=? AND session=? AND turn=?`,
      item.project,
      session,
      turn,
    )
    if (prior.some((r) => r.task !== item.id)) throw Error('Another task uses this turn.')
    const id = prior[0]?.id ?? randomUUID()
    if (!prior.length) {
      s.run(
        "INSERT INTO runs(id,task,session,turn,source,started) VALUES(?,?,?,?,'Hook',?)",
        id,
        item.id,
        session,
        turn,
        Date.now(),
      )
      s.run('DELETE FROM proofs WHERE task=?', item.id)
      s.edit(item, { status: 'running' })
    }
    s.run(
      'UPDATE activity SET run=? WHERE project=? AND session=? AND turn=? AND run IS NULL',
      id,
      item.project,
      session,
      turn,
    )
    return id
  })
}
export type Step = { step: string; status: 'pending' | 'running' | 'done' }
export function importSteps(
  s: Store,
  parent: Item,
  steps: Step[],
  choices = new Map<string, string>(),
) {
  if (parent.kind !== 'sprint') throw Error('Select a sprint.')
  transaction(s.db, () => {
    const existing = s.list(parent.project).filter((i) => i.parent === parent.id)
    const titles = new Set<string>()
    for (const p of steps) {
      const title = p.step.trim()
      const matches = existing.filter(
        (i) => i.title === title && (!choices.has(title) || choices.get(title) === i.id),
      )
      if (!title || titles.has(title) || matches.length > 1)
        throw Error('Several tasks match. Use different titles or select another sprint.')
      titles.add(title)
      const item = matches[0] ?? s.create(parent, title)
      if (active(s, item) || item.status === 'done') continue
      const status = p.status === 'done' ? 'review' : p.status
      if (item.status !== status) s.edit(item, { status })
    }
  })
}

// SessionStart can arrive before thread/start returns a session id.
export function linkLifecycle(
  s: Store,
  project: string,
  run: string,
  session: string,
  turn: string,
) {
  s.run(
    `UPDATE activity SET run=? WHERE project=? AND session=? AND source='Hook' AND run IS NULL
 AND ((turn=? AND tool IN ('UserPromptSubmit','SubagentStart','SubagentStop','Stop','Interrupt'))
 OR (turn IS NULL AND tool='SessionStart' AND ?=(SELECT r.id FROM runs r JOIN items i ON r.task=i.id WHERE i.project=? AND r.session=? ORDER BY r.started LIMIT 1)))`,
    run,
    project,
    session,
    turn,
    run,
    project,
    session,
  )
}
