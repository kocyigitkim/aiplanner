import type { Item } from './store'
type Edge = { task: string; prerequisite: string }
type Node = {
  id: string
  title: string
  minutes: number
  estimated: boolean
  parents: string[]
  children: string[]
  start: number
  finish: number
  slack: number
  downstream: number
}
export function dependencyGraph(rows: Item[], links: Edge[], fallback = 30) {
  const nodes = new Map<string, Node>()
  for (const t of rows) {
    if (t.archived || t.kind !== 'task' || t.status === 'done') continue
    const value = Number(/^Estimate · (\d+) min\s*$/m.exec(t.description)?.[1])
    const valid = Number.isSafeInteger(value) && value > 0
    nodes.set(t.id, {
      id: t.id,
      title: t.title,
      minutes: valid ? value : fallback,
      estimated: !valid,
      parents: [],
      children: [],
      start: 0,
      finish: 0,
      slack: 0,
      downstream: 0,
    })
  }
  for (const edge of links) {
    const a = nodes.get(edge.prerequisite),
      b = nodes.get(edge.task)
    if (a && b && !a.children.includes(b.id)) {
      a.children.push(b.id)
      b.parents.push(a.id)
    }
  }
  return nodes
}

export function criticalPath(
  rows: Item[],
  links: Edge[],
  fallback = 30,
  delay?: { id: string; minutes: number },
) {
  const nodes = dependencyGraph(rows, links, fallback)
  if (delay) {
    const task = nodes.get(delay.id)
    if (
      !task ||
      !Number.isSafeInteger(delay.minutes) ||
      delay.minutes < 0 ||
      delay.minutes > 525600
    )
      throw Error('Check the task and the delay in minutes.')
    task.minutes += delay.minutes
  }
  const waiting = new Map([...nodes.values()].map((t) => [t.id, t.parents.length]))
  const order = [...nodes.values()].filter((t) => !t.parents.length)
  let minutes = 0
  for (const task of order) {
    task.finish = task.start + task.minutes
    minutes = Math.max(minutes, task.finish)
    for (const child of task.children) {
      const next = nodes.get(child)!
      next.start = Math.max(next.start, task.finish)
      const n = waiting.get(child)! - 1
      waiting.set(child, n)
      if (!n) order.push(next)
    }
  }
  const cycle: string[] = []
  if (order.length !== nodes.size) {
    for (const t of nodes.values()) {
      if (!waiting.get(t.id)) continue
      const seen = new Set<string>(),
        stack = [...t.children]
      while (stack.length) {
        const id = stack.pop()!
        if (id === t.id) {
          cycle.push(t.id)
          break
        }
        if (seen.has(id)) continue
        seen.add(id)
        for (const child of nodes.get(id)!.children) stack.push(child)
      }
    }
    return { nodes, cycle, minutes: null, critical: [] as string[] }
  }
  const reachable = new Map<string, Set<string>>()
  for (let n = order.length - 1; n >= 0; n--) {
    const t = order[n],
      descendants = new Set<string>()
    let end = minutes
    for (const id of t.children) {
      const child = nodes.get(id)!
      end = Math.min(end, child.start + child.slack)
      descendants.add(id)
      for (const target of reachable.get(id)!) descendants.add(target)
      const left = waiting.get(id)! + 1
      waiting.set(id, left)
      if (left === child.parents.length) reachable.delete(id)
    }
    t.slack = end - t.finish
    t.downstream = descendants.size
    if (t.parents.length) reachable.set(t.id, descendants)
  }
  return { nodes, cycle, minutes, critical: order.filter((t) => !t.slack).map((t) => t.id) }
}
