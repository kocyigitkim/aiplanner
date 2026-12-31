import { blockedByQuestion } from './requirements'
import { verifyEvidence } from './skillEvidence'
import { verifySelection } from './skillSelection'
import { approvedSteps, reviewResults } from './planScope'
import { executionKey } from './planInputs'
import { forecast, finishImpact } from './memoryImpact'
import { guard, setting, set } from './studio'
import { currentDesign, visualCheck } from './standards'
import { key, Store, Item, Status, tree, transaction } from './store'
import { randomUUID } from 'node:crypto'

export type Run = {
  id: string
  task: string
  source: string
  session: string | null
  turn: string | null
  started: number
  ended: number | null
  result: string | null
}
export function active(s: Store, i: Item) {
  return s.all<Run>('SELECT * FROM runs WHERE task=? AND ended IS NULL', i.id)[0] as Run | undefined
}
export function plan(s: Store, project: string) {
  const rows = tree(s.list(project)).items
  const ordered: Item[] = []
  const groups = new Map<string | null, Item[]>()
  for (const row of rows) {
    if (!groups.has(row.parent)) groups.set(row.parent, [])
    groups.get(row.parent)!.push(row)
  }
  function walk(id: string | null) {
    for (const row of groups.get(id) ?? []) {
      ordered.push(row)
      walk(row.id)
    }
  }
  walk(null)
  return ordered
}
export function nextTask(s: Store, items: Item[]) {
  return items.find((i) => i.kind === 'task' && i.status === 'pending' && ready(s, i.id)) ?? null
}
export function ready(s: Store, id: string) {
  return (
    !blockedByQuestion(s, id) &&
    !s.all(
      "SELECT 1 FROM dependencies d JOIN items i ON i.id=d.prerequisite WHERE d.task=? AND (i.status!='done' OR (EXISTS(SELECT 1 FROM preferences WHERE item=i.id AND name='branch') AND NOT EXISTS(SELECT 1 FROM preferences WHERE item=i.id AND name='merged')))",
      id,
    ).length
  )
}
export function dependencies(s: Store, i: Item, ids: string[]) {
  transaction(s.db, () => {
    if (i.kind !== 'task' || active(s, i)) throw Error('Select an inactive task.')
    s.run('DELETE FROM dependencies WHERE task=?', i.id)
    for (const id of new Set(ids)) {
      if (s.get(i.project, id).kind !== 'task') throw Error('Select a task.')
      s.run('INSERT INTO dependencies VALUES(?,?)', i.id, id)
    }
    if (
      s.all(
        `WITH RECURSIVE parents(id) AS (SELECT prerequisite FROM dependencies WHERE task=?
     UNION SELECT d.prerequisite FROM dependencies d JOIN parents p ON d.task=p.id)
     SELECT 1 FROM parents WHERE id=?`,
        i.id,
        i.id,
      ).length
    )
      throw Error('Circular dependency.')
    s.edit(i, {})
  })
}
export function start(
  s: Store,
  i: Item,
  source: string,
  session: string | null = null,
  turn: string | null = null,
) {
  return transaction(s.db, () => {
    const guides = verifySelection(s, i)
    const prior = active(s, i)
    if (prior) {
      if (
        prior.source === source &&
        source === 'MCP' &&
        prior.session === session &&
        prior.turn === turn
      )
        return prior
      throw Error('The task is already active.')
    }
    if (i.kind !== 'task' || !plan(s, i.project).some((x) => x.id === i.id) || !ready(s, i.id))
      throw Error('Check the task scope and prerequisites.')
    if (
      session &&
      turn &&
      s.all(
        'SELECT 1 FROM runs r JOIN items t ON r.task=t.id WHERE t.project=? AND r.session=? AND r.turn=?',
        i.project,
        session,
        turn,
      ).length
    )
      throw Error('Another run uses this session and turn.')
    if (source === 'App Server' || source === 'MCP') guard(s, i)
    const steps = approvedSteps(i)
    currentDesign(s, i)
    s.edit(i, { status: 'running' })
    s.run('DELETE FROM proofs WHERE task=?', i.id)
    s.run(
      'INSERT INTO runs(id,task,source,session,turn,started) VALUES(?,?,?,?,?,?)',
      randomUUID(),
      i.id,
      source,
      session,
      turn,
      Date.now(),
    )
    const run = active(s, i)!
    if (guides.length) set(s, i.id, 'guides:' + run.id, JSON.stringify(guides))
    const scope = executionKey(s, s.get(i.project, i.id))
    if (steps) set(s, i.id, 'quality:' + run.id, 'required')
    if (scope) set(s, i.id, 'plan:' + run.id, scope)
    forecast(s, i, run.id)
    if (setting(s, i.id, 'designBrief'))
      set(s, i.id, 'scope:' + run.id, setting(s, i.id, 'designApproval'))
    if (session && turn)
      s.run(
        'UPDATE activity SET run=? WHERE project=? AND session=? AND turn=? AND run IS NULL',
        run.id,
        i.project,
        session,
        turn,
      )
    return run
  })
}
export function criteria(i: Item) {
  return [
    ...new Set(
      i.criteria
        .split(/[|\n]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ]
}
export function evidenceText(criterion: string, value: string) {
  const prefix = criterion + ' · '
  return value.startsWith(prefix) ? value.slice(prefix.length).trim() || value : value
}
export function acceptanceText(summary: string) {
  const split = summary.indexOf(' — ')
  if (split < 1) return summary
  const criterion = summary.slice(0, split)
  return criterion + ' — ' + evidenceText(criterion, summary.slice(split + 3))
}
export function proof(s: Store, i: Item, run?: string) {
  return Object.fromEntries(
    s
      .all<{ criterion: string; proof: string }>(
        'SELECT * FROM proofs WHERE task=? AND (? IS NULL OR run=?)',
        i.id,
        run ?? null,
        run ?? null,
      )
      .map((p) => [p.criterion, p.proof]),
  ) as Record<string, string>
}
export function note(s: Store, run: string, text: string, tool = 'Note') {
  if (!text.trim()) throw Error('Enter a description.')
  s.run(
    `INSERT INTO activity(id,project,run,source,tool,started,summary)
   SELECT ?,i.project,r.id,r.source,?,?,? FROM runs r JOIN items i ON i.id=r.task WHERE r.id=?`,
    randomUUID(),
    tool,
    Date.now(),
    text.slice(0, 2000),
    run,
  )
}
export function finish(
  s: Store,
  i: Item,
  status: Status,
  evidence: string[] = [],
  reason = '',
  review?: { steps: { step: string; status: string }[]; report: string; testResult?: string },
) {
  return transaction(s.db, () => {
    if (i.kind !== 'task') throw Error('Select a task.')
    const run =
      active(s, i) ??
      s.all<Run>(
        'SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
        i.id,
      )[0]
    if (!run && status === 'done') throw Error('Start the task first.')
    if (run && !run.ended && run.source === 'App Server' && status === 'done')
      throw Error('Wait for the Codex turn to end.')
    if (
      run &&
      status === 'review' &&
      s.all('SELECT 1 FROM checks WHERE run=? AND passed=0', run.id).length
    )
      status = 'failed'
    if (run && (status === 'done' || status === 'review')) {
      const baseline = setting(s, i.id, 'plan:' + run.id)
      if (baseline && baseline !== executionKey(s, s.get(i.project, i.id))) {
        const message = 'The task scope changed. Check the plan and start a new run.'
        if (status === 'done') throw Error(message)
        status = 'blocked'
        note(s, run.id, message)
      }
    }
    if (run && setting(s, i.id, 'quality:' + run.id) === 'required') {
      if (status === 'done') throw Error('Submit the validation results for review first.')
      if (status === 'review') {
        try {
          const required = approvedSteps(i)
          if (
            !required ||
            !review ||
            review.steps.length !== required.length ||
            required.some(
              (step, n) => review.steps[n].step !== step || review.steps[n].status !== 'done',
            )
          )
            throw Error('Complete the approved steps in order before review.')
          const results = reviewResults(
            i,
            review.report,
            run.source === 'MCP' ? review.testResult : undefined,
          )
          for (const [label, result] of results)
            note(s, run.id, label + ' · ' + result, 'Validation')
          set(s, i.id, 'quality:' + run.id, 'reviewed')
        } catch (error) {
          if (run.source === 'MCP') throw error
          status = 'blocked'
          note(s, run.id, (error as Error).message, 'Validation')
        }
      }
    }
    if (run && status === 'review' && review) {
      try {
        for (const row of verifyEvidence(s, i.id, run.id, review.report))
          note(s, run.id, row.id + ' · ' + row.result, 'Skill check')
      } catch (error) {
        if (run.source === 'MCP') throw error
        status = 'blocked'
        note(s, run.id, (error as Error).message, 'Skill check')
      }
    }
    if (reason && run) note(s, run.id, reason)
    if (status === 'done') {
      if (!ready(s, i.id)) throw Error('A prerequisite is missing.')
      if (run.ended && i.status !== 'review') throw Error('Start a new run.')
      visualCheck(s, i, run.id)
      verifyEvidence(s, i.id, run.id)
      const required = criteria(i)
      required.forEach((c, n) => {
        if (evidence[n]?.trim()) {
          s.run(
            'INSERT OR REPLACE INTO proofs VALUES(?,?,?,?)',
            i.id,
            c,
            evidence[n].trim(),
            run.id,
          )
          note(s, run.id, c + ' — ' + evidence[n], 'Acceptance')
        }
      })
      const recorded = proof(s, i)
      if (
        !required.length ||
        required.some((c) => !Object.hasOwn(recorded, c)) ||
        s.all('SELECT 1 FROM checks WHERE run=? AND passed=0', run.id).length
      )
        status = 'review'
      if (status === 'done')
        for (const c of required) {
          s.run(
            "INSERT INTO pm_evidence(run,criterion,origin,inputs,digest) VALUES(?,?,'Approval','[]',?)",
            run.id,
            key(i.id, c),
            key(recorded[c]),
          )
        }
    }
    if (run && !run.ended) finishImpact(s, i, run.id)
    if (run && (!run.ended || i.status === 'review'))
      s.run(
        'UPDATE runs SET ended=coalesce(ended,?),result=? WHERE id=?',
        Date.now(),
        status,
        run.id,
      )
    return s.edit(i, { status })
  })
}
export function history(s: Store, i: Item) {
  return s
    .all<Run>('SELECT * FROM runs WHERE task=? ORDER BY started DESC,rowid DESC', i.id)
    .map((r) => ({
      ...r,
      events: s.all('SELECT * FROM activity WHERE run=? ORDER BY coalesce(started,ended),id', r.id),
    }))
}
