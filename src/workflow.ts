import { addRequirement, questions, records } from './requirements'
import { checkEnglish, englishInstructions } from './english'
import { planningInstructions, taskDescription } from './planScope'
import { planningData, planImpact } from './planInputs'
import { Store, Item, key, transaction } from './store'
import { plan, nextTask, dependencies, active } from './tasks'
import { pause } from './queue'
import { report } from './board'
import { randomUUID } from 'node:crypto'
export const modes = ['Planning', 'Development', 'Autopilot']
const legacyModes = new Map(
  ['Planlama', 'Geliştirme', 'Otomatik pilot'].map((name, i) => [name, modes[i]]),
)
export function setup(s: Store) {
  s.db.exec(`CREATE TABLE IF NOT EXISTS pm_modes(project TEXT PRIMARY KEY,mode TEXT);
 CREATE TABLE IF NOT EXISTS pm_versions(id TEXT PRIMARY KEY,project TEXT,created INTEGER,base TEXT,ops TEXT,changes TEXT,state TEXT,prior TEXT,afterHash TEXT);
 CREATE TABLE IF NOT EXISTS pm_requests(project TEXT PRIMARY KEY,sprint TEXT,created INTEGER);`)
}
export function mode(s: Store, p: string) {
  const value =
    s.all<{ mode: string }>('SELECT mode FROM pm_modes WHERE project=?', p)[0]?.mode ?? modes[1]
  return legacyModes.get(value) ?? value
}
function scope(s: Store, p: string) {
  const items = s
    .list(p)
    .filter((i) => i.kind !== 'project')
    .map(({ id, parent, title, description, criteria, position, archived }) => ({
      id,
      parent,
      title,
      description,
      criteria,
      position,
      archived,
    }))
  const links = s.all<{ task: string; prerequisite: string }>(
    'SELECT d.* FROM dependencies d JOIN items i ON i.id=d.task WHERE i.project=? ORDER BY task,prerequisite',
    p,
  )
  return { items, links, requirements: records(s, p) }
}
type Scope = ReturnType<typeof scope>
function apply(s: Store, p: string, ops: any[]) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 500)
    throw Error('Supply 1 to 500 operations.')
  let inspect: ReturnType<typeof planImpact> | undefined
  const aliases = new Map<string, string>(),
    out: string[] = []
  const get = (id: string) => s.get(p, aliases.get(id) ?? id)
  for (const o of ops) {
    if (!o || typeof o !== 'object') throw Error('Invalid operation')
    for (const field of ['title', 'description', 'criteria', 'ref', 'id', 'parent', 'target'])
      if (o[field] !== undefined && (typeof o[field] !== 'string' || o[field].length > 10000))
        throw Error('Invalid field ' + field)
    if (o.title !== undefined && !o.title.trim()) throw Error('Enter a title.')
    if (o.op === 'requirement') {
      if (!Array.isArray(o.tasks) || !o.tasks.length) throw Error('Link the requirement to a task.')
      const targets: Item[] = o.tasks.map(get)
      if (targets.some((t) => active(s, t) || t.status === 'done'))
        throw Error('Select an unfinished task without an active run.')
      const r = addRequirement(s, p, { ...o, tasks: targets.map((t) => t.id) })
      out.push(
        'Requirement · ' +
          [
            r.id,
            r.statement,
            r.status,
            r.source,
            r.owner,
            r.impact,
            ...targets.map((t) => t.title),
          ].join(' · '),
      )
      continue
    }
    if (o.op === 'add') {
      const parent = get(o.parent ?? p)
      const title = o.title?.trim()
      if (!title || parent.archived || parent.kind === 'task')
        throw Error('Invalid title or parent')
      const matches = s
        .list(p)
        .filter(
          (i) =>
            !i.archived &&
            i.parent === parent.id &&
            i.title.toLocaleLowerCase('en-US').replace(/\u0307/g, '') ===
              title.toLocaleLowerCase('en-US').replace(/\u0307/g, ''),
        )
      if (matches.length > 1) throw Error('Ambiguous title ' + title)
      if (!matches.length)
        for (const field of ['title', 'description', 'criteria']) checkEnglish(o[field], field)
      let description = o.description
      if (parent.kind === 'sprint' && !matches.length) {
        if (!o.scope || typeof o.scope !== 'object')
          throw Error('Supply a scope object. ' + planningInstructions)
        description = taskDescription(o.scope, description, o.criteria)
      }
      const item = matches[0] ?? s.create(parent, title, description, o.criteria)
      if (o.ref) {
        if (aliases.has(o.ref) || !/^@[\w-]+$/.test(o.ref)) throw Error('Supply a unique @ref')
        aliases.set(o.ref, item.id)
      }
      out.push(
        (matches.length ? '= Keep · ' : '+ Add · ') +
          parent.title +
          ' → ' +
          item.title +
          (item.criteria ? ' · ' + item.criteria : '') +
          (item.description ? ' · ' + item.description : '') +
          (item.kind === 'task' ? '\n' + (inspect ??= planImpact(s, p))(item).join('\n') : ''),
      )
      continue
    }
    const i = get(o.id)
    if (i.kind === 'project' || active(s, i) || i.archived)
      throw Error('Select an item that you can edit.')
    if (o.op === 'edit') {
      for (const field of ['title', 'description', 'criteria']) checkEnglish(o[field], field)
      const criteria = o.criteria ?? i.criteria
      const description =
        i.kind === 'task' && o.scope
          ? taskDescription(o.scope, o.description, criteria)
          : (o.description ?? i.description)
      const next = s.edit(i, { title: o.title ?? i.title, description, criteria })
      out.push(
        '~ ' +
          [i.title, i.description, i.criteria].join(' · ') +
          ' → ' +
          [next.title, next.description, next.criteria].join(' · '),
      )
    } else if (o.op === 'move') {
      const dest = get(o.target)
      s.move(i, dest)
      out.push(
        '↗ ' + i.title + ' → ' + dest.title + (dest.kind === i.kind ? ' before' : ' at the end'),
      )
    } else if (o.op === 'depends') {
      if (!Array.isArray(o.ids)) throw Error('Supply a dependency list')
      const list: Item[] = o.ids.map(get)
      dependencies(
        s,
        i,
        list.map((t) => t.id),
      )
      out.push(
        '↳ ' + i.title + ' · New prerequisites ' + (list.map((t) => t.title).join(', ') || 'none'),
      )
    } else throw Error('Unknown operation')
  }
  for (const q of questions(s, p)) {
    if (q.blocked.length)
      out.push(
        'Resolve before start · ' +
          q.statement +
          ' · ' +
          q.blocked.map((id) => get(id).title).join(', '),
      )
  }
  return out
}
export function currentPreview(s: Store, p: string) {
  const drafts = s.all<{ id: string; base: string; changes: string }>(
    "SELECT id,base,changes FROM pm_versions WHERE project=? AND state='draft' ORDER BY rowid DESC LIMIT 30",
    p,
  )
  if (!drafts.length) return
  const base = key(key(scope(s, p)), planningData(s, p))
  return drafts.find((d) => d.base === base)
}
export function versions(s: Store, p: string) {
  return s.all<{ id: string; state: string; changes: string; created: number }>(
    'SELECT id,state,changes,created FROM pm_versions WHERE project=? ORDER BY rowid DESC LIMIT 30',
    p,
  )
}
export function workflow(s: Store, p: string, name: string, a: any): unknown {
  const get = (id: string) => s.get(p, id)
  const project = get(p)
  if (name === 'get_context') {
    const items = plan(s, p)
    const running = items.filter((i) => i.kind === 'task' && i.status === 'running')
    const next = running.length ? null : nextTask(s, items)
    const focus = running[0] ?? next
    const summary = ({ id, parent, title }: Item) => ({ id, sprint: parent, title })
    const common = {
      project: { id: project.id, title: project.title },
      mode: mode(s, p),
      language: englishInstructions,
      continuation: { active: running.map(summary), next: next && summary(next) },
    }
    if (a.detail !== undefined && !['compact', 'full'].includes(a.detail))
      throw Error('Select compact or full context.')
    if (a.detail !== 'full' && !a.query?.trim())
      return {
        ...common,
        openQuestions: questions(s, p).length,
        notice: 'Read the selected task before work. Use detail full for the plan and questions.',
      }
    return {
      ...common,
      planning: planningData(s, p, a.query || (focus ? focus.title + ' ' + focus.description : '')),
      questions: questions(s, p),
      planningInstructions:
        planningInstructions +
        ' Check requirement sources. Use the requirement operation for critical assumptions and open questions. Do not confirm a decision.',
      plan: items,
      dependencies: scope(s, p).links,
      chats: s.all(
        'SELECT task,session,turn,started,result,source FROM runs JOIN items ON items.id=runs.task WHERE items.project=? ORDER BY started DESC LIMIT 50',
        p,
      ),
      requests: s.all('SELECT sprint FROM pm_requests WHERE project=?', p),
    }
  }
  if (name === 'plan_history') return versions(s, p)
  if (name === 'sprint_report') {
    const i = get(a.id)
    if (i.kind !== 'sprint') throw Error('Select a sprint')
    return report(s, i)
  }
  return transaction(s.db, () => {
    if (name === 'set_mode') {
      a = { ...a, mode: legacyModes.get(a.mode) ?? a.mode }
      if (!modes.includes(a.mode)) throw Error(modes.join(', '))
      s.run('INSERT OR REPLACE INTO pm_modes VALUES(?,?)', p, a.mode)
      if (a.mode !== modes[2]) {
        s.run('DELETE FROM pm_requests WHERE project=?', p)
        for (const i of plan(s, p).filter((i) => i.kind === 'sprint')) pause(s, i)
      }
      return a.mode
    }
    if (name === 'sprint_control') {
      const i = get(a.id)
      if (i.kind !== 'sprint' || !plan(s, p).some((t) => t.id === i.id))
        throw Error('Select a sprint')
      if (a.action === 'pause') {
        pause(s, i)
        s.run('DELETE FROM pm_requests WHERE project=? AND sprint=?', p, i.id)
        return 'Next task paused'
      }
      if (a.action !== 'start' || mode(s, p) !== modes[2])
        throw Error('Use start or pause in Autopilot mode')
      s.run('INSERT OR REPLACE INTO pm_requests VALUES(?,?,?)', p, i.id, Date.now())
      return 'Waiting for VS Code approval'
    }
    const prior = scope(s, p),
      base = key(prior)
    if (name === 'preview_plan') {
      const ops = JSON.parse(a.operations),
        id = randomUUID()
      s.db.exec('SAVEPOINT preview')
      const changes = apply(s, p, ops)
      s.db.exec('ROLLBACK TO preview; RELEASE preview')
      s.run(
        "INSERT INTO pm_versions VALUES(?,?,?,?,?,?,'draft',NULL,NULL)",
        id,
        p,
        Date.now(),
        key(base, planningData(s, p)),
        a.operations,
        JSON.stringify(changes),
      )
      return { id, changes }
    }
    const row = s.all<{
      state: string
      ops: string
      prior: string
      base: string
      afterHash: string
    }>('SELECT * FROM pm_versions WHERE project=? AND id=?', p, a.id)[0]
    if (!row) throw Error('Version not found')
    if (name === 'apply_plan') {
      if (row.state !== 'draft' || key(base, planningData(s, p)) !== row.base)
        throw Error('The plan changed. Make a new preview.')
      const changes = apply(s, p, JSON.parse(row.ops))
      s.run(
        "UPDATE pm_versions SET state='applied',prior=?,afterHash=? WHERE id=?",
        JSON.stringify(prior),
        key(scope(s, p)),
        a.id,
      )
      return changes
    }
    if (
      name !== 'undo_plan' ||
      row.state !== 'applied' ||
      row.afterHash !== base ||
      plan(s, p).some((i) => i.status === 'running')
    )
      throw Error('Stop all runs before you undo a change. The scope must be the same.')
    const old: Scope & { digest?: string } = JSON.parse(row.prior)
    for (const r of prior.requirements)
      if (!old.requirements?.some((x) => x.id === r.id))
        s.run('DELETE FROM preferences WHERE item=? AND name=?', p, 'requirement:' + r.id)
    if (old.digest) s.run('DELETE FROM imports WHERE project=? AND hash=?', p, old.digest)
    for (const item of prior.items) {
      const was = old.items.find((t) => t.id === item.id)
      const cur = get(item.id)
      if (!was) {
        if (cur.status !== 'pending' || s.all('SELECT 1 FROM runs WHERE task=?', item.id).length)
          throw Error('You cannot undo changes to an item with a run.')
        s.edit(cur, { archived: 1 })
      } else if (key(was) !== key(item)) {
        s.edit(cur, {
          title: was.title,
          description: was.description,
          criteria: was.criteria,
          archived: was.archived,
        })
        s.run('UPDATE items SET parent=?,position=? WHERE id=?', was.parent, was.position, item.id)
      }
    }
    s.run('DELETE FROM dependencies WHERE task IN (SELECT id FROM items WHERE project=?)', p)
    for (const d of old.links) s.run('INSERT INTO dependencies VALUES(?,?)', d.task, d.prerequisite)
    s.run("UPDATE pm_versions SET state='undone' WHERE id=?", a.id)
    return 'Scope restored'
  })
}
export const workflowSpecs: Record<string, [string[], string]> = {
  get_context: [
    [],
    'Call this tool first to continue a plan. Check continuation.active and continuation.next. Use Plan Manager for task selection. Do not use a Markdown backlog. Use detail full for all records. For a new plan, put the proposed file paths and function names in query to get verified lessons.',
  ],
  set_mode: [
    ['mode'],
    'Planning, Development, or Autopilot. Change the mode only at the request of the user.',
  ],
  preview_plan: [
    ['operations'],
    planningInstructions +
      ' Put all fields in the scope object for each new task. Use criteria separated by |. Supply operations as a JSON array. Use op add with title, parent and an optional @ref in ref. Use IDs or earlier references. Use op edit with id and the fields to change. Supply a complete scope to replace task requirements. Use op move with id and target. Use op depends with id and an ids array. Use op requirement after the related tasks. Supply id, statement, owner, source, impact (Critical or Normal), status (Detected, Assumption or Needs clarification) and tasks (IDs or references). Use a project file path as the detected source. Show changes before applying.',
  ],
  apply_plan: [['id'], 'Apply preview id only after user approval.'],
  undo_plan: [['id'], 'Restore previous scope of an applied version on explicit request.'],
  plan_history: [[], 'List plan versions and scope changes'],
  sprint_control: [
    ['id', 'action'],
    'Use start to request approval in VS Code in Autopilot mode. Use pause to stop the queue after the current task.',
  ],
  sprint_report: [['id'], 'Read sprint summary, files, tests and evidence'],
}

export function recordImport<T>(
  s: Store,
  p: string,
  label: string,
  write: () => T,
  digest?: string,
) {
  return transaction(s.db, () => {
    setup(s)
    const prior = scope(s, p),
      result = write(),
      after = scope(s, p)
    if (key(prior) !== key(after))
      s.run(
        "INSERT INTO pm_versions VALUES(?,?,?,?,?,?,'applied',?,?)",
        randomUUID(),
        p,
        Date.now(),
        key(prior),
        '[]',
        JSON.stringify([label + ' · ' + (after.items.length - prior.items.length) + ' items']),
        JSON.stringify({ ...prior, digest }),
        key(after),
      )
    return result
  })
}

export function taskPage(
  s: Store,
  p: string,
  a: { sprint?: string; offset?: string; limit?: string },
) {
  const offset = Number(a.offset ?? 0),
    limit = Number(a.limit ?? 10)
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  )
    throw Error('Enter a nonnegative offset and a limit from 1 to 50.')
  if (a.sprint !== undefined && s.get(p, a.sprint).kind !== 'sprint')
    throw Error('Select a sprint.')
  const tasks = plan(s, p).filter((t) => t.kind === 'task' && (!a.sprint || t.parent === a.sprint))
  const items = tasks
    .slice(offset, offset + limit)
    .map(({ id, parent, title, status, version }) => ({
      id,
      sprint: parent,
      title,
      status,
      version,
      prerequisites: s
        .all<{ prerequisite: string }>(
          'SELECT prerequisite FROM dependencies WHERE task=? ORDER BY prerequisite',
          id,
        )
        .map((r) => r.prerequisite),
    }))
  return { items, nextOffset: offset + limit < tasks.length ? String(offset + limit) : null }
}
