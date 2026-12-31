import { key } from './store'

// This view cannot approve a test or replace the checks for a run.
export function summarize(log: string, status: string) {
  const footer =
    /^# tests (\d+)\n# suites (\d+)\n# pass (\d+)\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms (\d+(?:\.\d+)?)\s*$/m
  const text = log.replaceAll('\r\n', '\n')
  const m = footer.exec(text)
  const plans = Array.from(text.matchAll(/^1\.\.(\d+)$/gm))
  const results = Array.from(text.matchAll(/^ok (\d+)\b/gm))
  if (
    status !== '0' ||
    !m ||
    plans.length !== 1 ||
    plans[0].index >= m.index ||
    Number(plans[0][1]) !== results.length ||
    results.some((row, index) => Number(row[1]) !== index + 1) ||
    text.slice(m.index + m[0].length).trim() ||
    !text.startsWith('TAP version 13\n') ||
    !Number.isSafeInteger(+m[1]) ||
    +m[1] < 1 ||
    +m[1] !== +m[3] ||
    !Number.isFinite(+m[4]) ||
    /^(?:\s*not ok\b|Bail out!)/m.test(text) ||
    (text.match(/^\s*ok \d+\b/gm) ?? []).length !== +m[1] + +m[2]
  )
    return { log }
  return { passed: +m[1], failed: 0, skipped: 0, durationMs: +m[4] }
}

const logs = new WeakMap<object, Map<string, { run: string; log: string }>>()
export function retain(client: object, run: string, log: string, status: string) {
  const evidenceId = key(run, status, log)
  const files = logs.get(client) ?? new Map<string, { run: string; log: string }>()
  if (Buffer.byteLength(log) > 1000000) throw Error('Keep the large log in a local file.')
  files.set(evidenceId, { run, log })
  if (files.size > 8) files.delete(files.keys().next().value!)
  logs.set(client, files)
  return { evidenceId, ...summarize(log, status) }
}

export function page(client: object, run: string, id: string, offset = '0', limit = '2048') {
  const file = logs.get(client)?.get(id)
  if (!file || file.run !== run) throw Error('Check the evidence ID and run.')
  if (
    !/^(0|[1-9]\d*)$/.test(offset) ||
    !/^[1-9]\d*$/.test(limit) ||
    +limit > 4096 ||
    +offset >= file.log.length
  )
    throw Error('Check the offset and limit.')
  const end = +offset + +limit
  return { text: file.log.slice(+offset, end), next: end < file.log.length ? String(end) : null }
}
