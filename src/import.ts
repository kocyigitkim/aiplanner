import { Store, Item, key, transaction } from './store'
type Sprint = { name: string; tasks: string[] }
type Phase = { name: string; sprints: Sprint[] }
export function parsePlan(text: string) {
  const phases: Phase[] = []
  let phase: Phase | undefined, sprint: Sprint | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^#+\s*/, '').trim()
    if (
      /^(?:Phase|Faz)\s+.+/i.test(line) &&
      (!raw.startsWith('#') || /^#+\s+(?:Phase|Faz)\s/i.test(raw))
    ) {
      phase = { name: line, sprints: [] }
      phases.push(phase)
      sprint = undefined
    } else if (/^Sprint\s+.+/i.test(line) && phase) {
      sprint = { name: line, tasks: [] }
      phase.sprints.push(sprint)
    } else if (/^[-*] \[[ xX]\] .+/.test(line) && sprint) sprint.tasks.push(line.slice(6).trim())
  }
  if (
    !phases.length ||
    phases.some((p) => !p.sprints.length || p.sprints.some((s) => !s.tasks.length))
  )
    throw Error('Check the phase, sprint, and task lines.')
  return phases
}
export function importPlan(s: Store, i: Item, phases: Phase[]) {
  return transaction(s.db, () => {
    if (!s.run('INSERT OR IGNORE INTO imports VALUES(?,?)', i.project, key(phases)).changes)
      return false
    for (const phase of phases) {
      const p = s.create(s.get(i.project, i.project), phase.name)
      for (const sprint of phase.sprints) {
        const parent = s.create(p, sprint.name)
        for (const title of sprint.tasks) s.create(parent, title)
      }
    }
    return true
  })
}
