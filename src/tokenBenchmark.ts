type Observation = {
  task: string
  revision: string
  model: string
  provider: string
  passed: boolean
  tokens?: number
}
type Pair = { baseline?: Observation; optimized?: Observation }
export function compareUsage(pairs: Pair[]) {
  let matched = 0,
    baseline = 0,
    optimized = 0
  for (const { baseline: a, optimized: b } of pairs) {
    if (
      !a ||
      !b ||
      a.passed !== true ||
      b.passed !== true ||
      !(['task', 'revision', 'model', 'provider'] as const).every(
        (k) => typeof a[k] === 'string' && a[k].trim() && a[k] === b[k],
      )
    )
      continue
    if (
      a.tokens === undefined ||
      b.tokens === undefined ||
      !Number.isSafeInteger(a.tokens) ||
      !Number.isSafeInteger(b.tokens) ||
      a.tokens <= 0 ||
      b.tokens < 0
    )
      continue
    matched++
    baseline += a.tokens
    optimized += b.tokens
  }
  return {
    matched,
    unmatched: pairs.length - matched,
    baseline: matched ? baseline : null,
    optimized: matched ? optimized : null,
    reductionPercent: baseline
      ? Math.round((10000 * (baseline - optimized)) / baseline) / 100
      : null,
  }
}

// Codex includes cached input in input_tokens and reasoning in output_tokens.
export function codexUsage(events: { type: string; usage?: Record<string, unknown> }[]) {
  const turns = events.filter((e) => e.type === 'turn.completed')
  if (turns.length !== 1 || events.some((e) => e.type === 'turn.failed')) return
  const u = turns[0].usage
  const count = (v: unknown): v is number =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
  const input = u?.input_tokens,
    cached = u?.cached_input_tokens,
    output = u?.output_tokens
  if (
    !count(input) ||
    !count(cached) ||
    !count(output) ||
    cached > input ||
    input === 0 ||
    !count(input + output)
  )
    return
  return { input, cached, uncached: input - cached, output, tokens: input + output }
}

type Counters = Record<string, unknown>
function readCounters(usage: Counters) {
  const value = codexUsage([{ type: 'turn.completed', usage }])
  if (!value || (usage.total_tokens !== undefined && usage.total_tokens !== value.tokens))
    throw Error('Check the model counters.')
  return value
}
export function measureCalls(calls: Counters[], session: Counters) {
  const totals = readCounters(session)
  let prior = 0
  const rows = calls.map((call, index) => {
    const metrics = readCounters(call)
    const growth = metrics.input - prior
    prior = metrics.input
    return { call: index + 1, ...metrics, growth }
  })
  for (const key of ['input', 'cached', 'output'] as const) {
    if (rows.reduce((sum, row) => sum + row[key], 0) !== totals[key])
      throw Error('Check the session totals.')
  }
  return { rows, totals }
}

type Trial = Omit<Observation, 'tokens'> & {
  id: string
  variant: 'A' | 'B'
  browser: boolean
  evidence: boolean
  calls: Counters[]
  session: Counters
}
export function compareTrials(trials: Trial[]) {
  if (
    trials.length !== 4 ||
    trials.map((t) => t.variant).join('') !== 'ABBA' ||
    new Set(trials.map((t) => t.id)).size !== 4
  )
    throw Error('Supply four distinct sessions in A B B A order.')
  const rows = trials.map((t) => {
    if (
      !t.id?.trim() ||
      t.passed !== true ||
      t.evidence !== true ||
      t.browser !== true ||
      !(['task', 'revision', 'model', 'provider'] as const).every(
        (k) => t[k]?.trim() && t[k] === trials[0][k],
      )
    )
      throw Error('Check quality and session identity before comparison.')
    return { ...t, ...measureCalls(t.calls, t.session).totals }
  })
  const comparison = compareUsage([
    { baseline: rows[0], optimized: rows[1] },
    { baseline: rows[3], optimized: rows[2] },
  ])
  if (comparison.matched !== 2) throw Error('Check both pairs.')
  return {
    ...comparison,
    baselineCached: rows[0].cached + rows[3].cached,
    optimizedCached: rows[1].cached + rows[2].cached,
  }
}
