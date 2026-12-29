import type { Step } from './activity'
import { statuses } from './store'

const state = { pending: 'pending', in_progress: 'running', completed: 'done' } as const
export const planTool = {
  type: 'function',
  name: 'update_plan',
  description:
    'Publish all ordered steps to the active Plan Manager task. Update after each step. At most one step in_progress.',
  deferLoading: false,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['plan'],
    properties: {
      explanation: { type: 'string' },
      plan: {
        type: 'array',
        minItems: 1,
        maxItems: 300,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['step', 'status'],
          properties: {
            step: { type: 'string', minLength: 1, maxLength: 500 },
            status: { type: 'string', enum: Object.keys(state) },
          },
        },
      },
    },
  },
}

export function isPlan(p: any) {
  return p?.tool === planTool.name && p.namespace == null
}

export function readPlan(args: any): Step[] | undefined {
  const plan = args?.plan
  if (
    !Array.isArray(plan) ||
    !plan.length ||
    plan.length > 300 ||
    Object.keys(args).some((k) => k !== 'plan' && k !== 'explanation') ||
    ('explanation' in args && typeof args.explanation !== 'string')
  )
    return
  const steps: Step[] = []
  let running = false
  for (const entry of plan) {
    if (
      typeof entry?.step !== 'string' ||
      !entry.step.trim() ||
      entry.step.length > 500 ||
      Object.keys(entry).length !== 2 ||
      typeof entry.status !== 'string' ||
      !Object.hasOwn(state, entry.status)
    )
      return
    const status = state[entry.status as keyof typeof state]
    if (status === 'running') {
      if (running) return
      running = true
    }
    steps.push({ step: entry.step.trim(), status })
  }
  return steps
}

export function planText(steps: Step[]) {
  return steps.map((x) => statuses[x.status] + ' · ' + x.step).join('\n')
}

export function stepProgress(steps: Step[]) {
  const total = steps.length
  if (!total) return
  const done = steps.filter((x) => x.status === 'done').length
  const current = steps.findIndex((x) => x.status === 'running') + 1
  return { done, total, current, percent: Math.round((100 * done) / total) }
}
