import { Store, key, transaction } from './store'
import type { Run } from './tasks'
import { formatter } from './i18n/formatter'
import { language } from './i18n/locale'

const metrics = { en: formatter('en'), tr: formatter('tr'), de: formatter('de'),
  es: formatter('es'), it: formatter('it'), fr: formatter('fr') }
export const metric = (value?: number) => metrics[language].number(value)
export interface Usage {
  provider: 'Codex' | 'Claude Code'
  model?: string
  totalTokens: number
  inputTokens?: number
  cachedInputTokens?: number
  outputTokens?: number
}
export function saveUsage(s: Store, run: Run, data: Usage) {
  const { provider, model, totalTokens, inputTokens, cachedInputTokens, outputTokens } = data
  if (
    !['Claude Code', 'Codex'].includes(provider) ||
    !Number.isSafeInteger(totalTokens) ||
    [totalTokens, inputTokens, cachedInputTokens, outputTokens].some(
      (n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0 || n > totalTokens),
    ) ||
    (inputTokens !== undefined &&
      cachedInputTokens !== undefined &&
      cachedInputTokens > inputTokens) ||
    (model !== undefined && (typeof model !== 'string' || !/^[-\w.:/]{1,128}$/.test(model)))
  )
    throw Error('Check the provider and token counts.')
  return transaction(s.db, () => {
    const prior = readUsage(s, run.id)
    if (prior && totalTokens < prior.totalTokens) return
    if (!s.all('SELECT id FROM runs WHERE id=? AND task=?', run.id, run.task).length)
      throw Error('Check the run ID.')
    const same =
      prior?.provider === provider &&
      prior.totalTokens === totalTokens &&
      (!model || !prior.model || model === prior.model)
        ? prior
        : undefined
    const value = {
      provider,
      model: model ?? same?.model,
      totalTokens,
      inputTokens: inputTokens ?? same?.inputTokens,
      cachedInputTokens: cachedInputTokens ?? same?.cachedInputTokens,
      outputTokens: outputTokens ?? same?.outputTokens,
    }
    s.run(
      "INSERT INTO activity(id,project,run,source,tool,started,summary) SELECT ?,i.project,r.id,r.source,'Tokens',?,? FROM runs r JOIN items i ON i.id=r.task WHERE r.id=? ON CONFLICT(id) DO UPDATE SET summary=excluded.summary",
      key(run.id, 'token-total'),
      Date.now(),
      String(totalTokens),
      run.id,
    )
    s.run(
      'INSERT OR REPLACE INTO preferences VALUES(?,?,?)',
      run.task,
      'usage:' + run.id,
      JSON.stringify(value),
    )
  })
}
export function readUsage(s: Store, run: string): Usage | undefined {
  const row = s.all<{ value: string }>(
    'SELECT p.value FROM preferences p JOIN runs r ON p.item=r.task WHERE r.id=? AND p.name=?',
    run,
    'usage:' + run,
  )[0]
  return row ? JSON.parse(row.value) : undefined
}

type Rates = Record<string, { input: number; cached: number; output: number }>
export function usageSummary(s: Store, runs: Run[], rates: Rates = {}) {
  const unique = new Map(runs.map((r) => [r.id, r]))
  const groups = new Map<string, { tokens: number; count: number; cost: number | undefined }>()
  let measured = 0,
    total = 0
  for (const r of unique.values()) {
    const split = s.all<{ value: string }>(
      'SELECT value FROM preferences WHERE item=? AND name=?',
      r.task,
      'role-usage:' + r.id,
    )[0]
    const rows: (Usage | undefined)[] = split ? JSON.parse(split.value) : [readUsage(s, r.id)]
    let counted = false
    for (const usage of rows) {
      const legacy = usage
        ? undefined
        : s.all<{ summary: string }>(
            "SELECT summary FROM activity WHERE run=? AND tool='Tokens' ORDER BY rowid DESC LIMIT 1",
            r.id,
          )[0]?.summary
      const count =
        usage?.totalTokens ?? (legacy && /^\d+$/.test(legacy) ? Number(legacy) : undefined)
      if (count === undefined) continue
      if (!counted) measured++
      counted = true
      total += count
      const name = (usage?.provider ?? r.source) + '/' + (usage?.model ?? 'Unknown')
      const group = groups.get(name) ?? { tokens: 0, count: 0, cost: 0 }
      group.tokens += count
      group.count++
      const rate = rates[name]
      const { inputTokens: a, cachedInputTokens: b, outputTokens: c } = usage ?? {}
      if (
        group.cost !== undefined &&
        usage?.model &&
        rate &&
        [rate.input, rate.cached, rate.output].every((x) => Number.isFinite(x) && x >= 0) &&
        a !== undefined &&
        b !== undefined &&
        c !== undefined &&
        a + c === count
      )
        group.cost += ((a - b) * rate.input + b * rate.cached + c * rate.output) / 1000000
      else group.cost = undefined
      groups.set(name, group)
    }
  }
  return { measured, total, all: unique.size, groups }
}
export function parseRates(text: string): Rates {
  const rates = JSON.parse(text || '{}')
  if (
    !rates ||
    Array.isArray(rates) ||
    typeof rates !== 'object' ||
    Object.entries(rates).some(
      ([id, r]: [string, any]) =>
        !/^(Codex|Claude Code)\/[-\w.:/]{1,128}$/.test(id) ||
        !r ||
        ![r.input, r.cached, r.output].every((n) => Number.isFinite(n) && n >= 0) ||
        Object.keys(r).length !== 3,
    )
  )
    throw Error('Check the model and all three rates.')
  return rates
}

// Keep the last call separate from the cumulative counter used for budgets.
export function recordModelCall(s: Store, run: Run, total: number, last?: Partial<Usage>) {
  if (!last) return
  const {
    inputTokens: input,
    cachedInputTokens: cached,
    outputTokens: output,
    totalTokens: count,
  } = last
  if (
    input === undefined ||
    cached === undefined ||
    output === undefined ||
    ![input, cached, output, count].every(
      (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0,
    ) ||
    cached > input ||
    input + output !== count ||
    count === 0 ||
    count > total
  )
    return
  const summary =
    'Input · ' +
    input +
    '   Cached · ' +
    cached +
    '   Uncached · ' +
    (input - cached) +
    '   Output · ' +
    output
  s.run(
    "INSERT OR IGNORE INTO activity(id,project,run,source,session,turn,tool,started,summary) SELECT ?,i.project,r.id,'Codex',r.session,r.turn,'Model call',?,? FROM runs r JOIN items i ON i.id=r.task WHERE r.id=? AND r.task=?",
    key(run.id, run.turn, 'model-call', total),
    Date.now(),
    summary,
    run.id,
    run.task,
  )
}
