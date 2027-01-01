import type { Session, Job, Reply, Provider } from './orchestrator'
import type { Role } from './agentProfiles'
import type { Usage } from './usage'
export type Charge = Omit<Reply, 'text'> & {
  role: string
  provider: Provider
  ms?: number
  attempt?: number
  specialist?: Role
}
export function totals(calls: Charge[]) {
  const rows = new Map<string, Usage>()
  for (const c of calls) {
    if (c.tokens == null) continue
    if (!Number.isSafeInteger(c.tokens) || c.tokens < 0) throw Error('Check the reported usage.')
    const model = c.reportedModel,
      provider = c.provider,
      key = JSON.stringify([provider, model])
    const prior = rows.get(key)
    const sum = (n: number | undefined, m: number | undefined) =>
      m == null || (prior && n == null) ? undefined : (n || 0) + m
    rows.set(key, {
      provider,
      model,
      totalTokens: (prior?.totalTokens || 0) + c.tokens,
      inputTokens: sum(prior?.inputTokens, c.input),
      cachedInputTokens: sum(prior?.cachedInputTokens, c.cached),
      outputTokens: sum(prior?.outputTokens, c.output),
    })
  }
  return [...rows.values()]
}
export function charge(
  j: Job,
  reply: Reply,
  provider: Provider,
  role: string,
  ms: number,
  specialist?: Role,
) {
  const { text, ...c } = reply
  ;(j.calls ??= []).push({ ...c, role, provider, ms, attempt: j.attempts, specialist })
  if (reply.tokens != null) j.usage = (j.usage || 0) + reply.tokens
  return totals(j.calls)
}
export class Budget {
  private holds = new Map<symbol, { role: Role; amount: number }>()
  check(x: Session, role: Role) {
    const calls = x.jobs.flatMap((j) => j.calls || [])
    const limit = x.profiles?.roles[role].tokens || 0
    if ((limit || x.budget) && calls.some((c) => c.tokens == null))
      throw Error('Check missing token usage.')
    if (
      (limit &&
        calls.filter((c) => c.specialist === role).reduce((n, c) => n + (c.tokens || 0), 0) >
          limit) ||
      (x.budget && x.jobs.reduce((n, j) => n + (j.usage || 0), 0) > x.budget)
    )
      throw Error('The provider exceeded the token budget. Review the result.')
  }
  reserve(x: Session, role: Role, estimate: number) {
    const calls = x.jobs.flatMap((j) => j.calls || []),
      held = [...this.holds.values()]
    const limit = x.profiles?.roles[role].tokens || 0
    if ((x.profiles || x.budget) && calls.some((c) => c.tokens == null))
      throw Error('Check missing token usage before the next call.')
    const used = x.jobs.reduce((n, j) => n + (j.usage || 0), 0)
    const left = x.budget ? x.budget - used - held.reduce((n, h) => n + h.amount, 0) : Infinity
    const local = limit
      ? limit -
        calls.filter((c) => c.specialist === role).reduce((n, c) => n + (c.tokens || 0), 0) -
        held.filter((h) => h.role === role).reduce((n, h) => n + h.amount, 0)
      : Infinity
    const amount = Math.min(left, local, Math.max(1, Math.ceil(estimate)))
    if (amount <= 0 || (x.profiles && amount < estimate))
      throw Error('Review the reserved token budget.')
    const id = Symbol()
    this.holds.set(id, { role, amount })
    return () => this.holds.delete(id)
  }
}
