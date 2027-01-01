import type { Session, Job } from './orchestrator'
import type { Role } from './agentProfiles'
export function activity(x: Session, j: Job) {
  if (!x.profiles) return
  const active = j.recovery?.active?.role
  const stop = ['failed', 'blocked'].includes(j.status)
  const owner = active || j.blockingRole || (stop ? 'Host checks' : j.calls?.at(-1)?.specialist)
  const orders = (j.assignments || []).map((a) => {
    const p = x.profiles!.roles[a.role as Role]
    return [
      a.role,
      a.files.join(', '),
      a.skills.join(', '),
      p && p.minutes + ' min',
      p?.tokens && p.tokens + ' tokens',
    ]
      .filter(Boolean)
      .join(' · ')
  })
  const requests = (j.calls || []).map((c) =>
    [
      c.role,
      c.provider,
      'Selected model · ' + (c.selectedModel || 'Default'),
      'Reported model · ' + (c.reportedModel || 'Unavailable'),
      (c.tokens ?? 'Unknown') + ' tokens',
      c.input != null ? 'Input ' + c.input : '',
      c.cached != null ? 'Cached ' + c.cached : '',
      c.input != null && c.cached != null && c.input >= c.cached
        ? 'Uncached input ' + (c.input - c.cached)
        : '',
      c.output != null ? 'Output ' + c.output : '',
      c.attempt != null ? 'Attempt ' + c.attempt : '',
      c.ms != null ? c.ms + ' ms' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  )
  return {
    owner,
    orders,
    requests,
    next: stop
      ? 'Check the error.'
      : j.status === 'review'
        ? 'Review the evidence.'
        : j.status === 'done'
          ? 'Check the results.'
          : 'Monitor the task.',
  }
}
