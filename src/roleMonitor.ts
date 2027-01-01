import type { Session, Job } from './orchestrator'
import type { Role } from './agentProfiles'
import { metric } from './usage'
import { tr } from './i18n'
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
      tr('Selected model') + ' · ' + (c.selectedModel || tr('Default')),
      tr('Reported model') + ' · ' + (c.reportedModel || tr('Unavailable')),
      (c.tokens == null ? tr('Unknown') : metric(c.tokens)) + ' ' + tr('tokens'),
      c.input != null ? tr('Input') + ' ' + c.input : '',
      c.cached != null ? tr('Cached') + ' ' + c.cached : '',
      c.input != null && c.cached != null && c.input >= c.cached
        ? tr('Uncached input') + ' ' + (c.input - c.cached)
        : '',
      c.output != null ? tr('Output') + ' ' + c.output : '',
      c.attempt != null ? tr('Attempt') + ' ' + c.attempt : '',
      c.ms != null ? metric(c.ms) + ' ms' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  )
  return {
    owner,
    orders,
    requests,
    next: stop
      ? tr('Check the error.')
      : j.status === 'review'
        ? tr('Review the evidence.')
        : j.status === 'done'
          ? tr('Check the results.')
          : tr('Monitor the task.'),
  }
}
