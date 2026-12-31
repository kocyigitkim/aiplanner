import { checkEnglish } from './english'
import { memoryPath, memoryText } from './memory'
import { localFile, projectRoot } from './memoryGit'
import { Store, transaction } from './store'

export const states = ['Confirmed', 'Detected', 'Assumption', 'Needs clarification'] as const
export type Requirement = {
  id: string
  revision: number
  statement: string
  status: (typeof states)[number]
  source: string
  owner: string
  impact: 'Critical' | 'Normal'
  tasks: string[]
  answer?: string
}
function field(value: unknown) {
  const text = memoryText(value, 500)
  checkEnglish(text, 'requirement')
  if (/[\r\n]/.test(text)) throw Error('Use one line for each requirement field.')
  return text
}
export function records(s: Store, p: string): Requirement[] {
  return s
    .all<{ value: string }>(
      "SELECT value FROM preferences WHERE item=? AND name GLOB 'requirement:*' ORDER BY name",
      p,
    )
    .map((r) => JSON.parse(r.value))
}
export function requirements(s: Store, p: string) {
  return records(s, p).map((r) => {
    if (r.status === 'Detected') {
      try {
        localFile(projectRoot(s, p), r.source)
      } catch {
        return { ...r, status: 'Needs clarification' as const, missing: true }
      }
    }
    return r
  })
}
export function addRequirement(
  s: Store,
  p: string,
  input: Omit<Requirement, 'revision' | 'answer'>,
) {
  return transaction(s.db, () => {
    const { id, status, impact } = input
    if (
      typeof id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ||
      !states.includes(status) ||
      status === 'Confirmed' ||
      !['Critical', 'Normal'].includes(impact)
    )
      throw Error('Supply a valid requirement. Only a user can confirm it.')
    if (
      !Array.isArray(input.tasks) ||
      input.tasks.some(
        (t) => typeof t !== 'string' || s.get(p, t).kind !== 'task' || s.get(p, t).archived,
      )
    )
      throw Error('Select tasks from this project.')
    if (records(s, p).some((r) => r.id === id)) throw Error('This requirement ID already exists.')
    const source = status === 'Detected' ? memoryPath(input.source) : field(input.source)
    if (status === 'Detected') localFile(projectRoot(s, p), source)
    const r: Requirement = {
      id,
      revision: 1,
      status,
      impact,
      statement: field(input.statement),
      owner: field(input.owner),
      source,
      tasks: [...new Set(input.tasks)].sort(),
    }
    s.run('INSERT INTO preferences VALUES(?,?,?)', p, 'requirement:' + id, JSON.stringify(r))
    return r
  })
}
// Called by the local decision command only. Never accept a decision from a plan payload.
export function decideRequirement(
  s: Store,
  p: string,
  id: string,
  revision: number,
  answer?: string,
) {
  return transaction(s.db, () => {
    const prior = records(s, p).find((r) => r.id === id)
    if (!prior || prior.revision !== revision)
      throw Error('The requirement changed. Read the current revision.')
    const next: Requirement = {
      ...prior,
      revision: revision + 1,
      status: answer === undefined ? 'Needs clarification' : 'Confirmed',
      answer: answer === undefined ? undefined : field(answer),
    }
    s.run(
      'INSERT INTO preferences VALUES(?,?,?)',
      p,
      'requirementHistory:' + id + ':' + revision,
      JSON.stringify(prior),
    )
    s.run(
      'UPDATE preferences SET value=? WHERE item=? AND name=?',
      JSON.stringify(next),
      p,
      'requirement:' + id,
    )
    return next
  })
}

export function questions(s: Store, p: string) {
  const groups = new Map<string, Requirement[]>()
  for (const r of requirements(s, p)) {
    if (r.status !== 'Assumption' && r.status !== 'Needs clarification') continue
    const k = r.statement.trim().toLowerCase().replace(/\s+/g, ' ')
    const group = groups.get(k) ?? []
    group.push(r)
    groups.set(k, group)
  }
  return [...groups.values()].map((group) => ({
    statement: group[0].statement,
    refs: group.map(({ id, revision }) => ({ id, revision })),
    tasks: [...new Set(group.flatMap((r) => r.tasks))],
    blocked: [...new Set(group.filter((r) => r.impact === 'Critical').flatMap((r) => r.tasks))],
  }))
}
export function blockedByQuestion(s: Store, id: string) {
  const p = s.all<{ project: string }>('SELECT project FROM items WHERE id=?', id)[0]?.project
  return p && questions(s, p).some((q) => q.blocked.includes(id))
}
