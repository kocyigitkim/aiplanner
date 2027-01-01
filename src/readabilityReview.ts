import { changes } from './review'
const branches = (lines: string[]) =>
  lines.filter((v) => /\b(if|case|while|catch|for)\b|&&|\|\|/.test(v)).length
const guards = (lines: string[]) =>
  lines.filter((v) => /\b(assert|validate|authorize|throw|reject|requirePermission)\b/.test(v))
    .length
function repeated(lines: string[]) {
  const seen = new Set<string>()
  return lines
    .map((v, i) => {
      const key = v.trim().replace(/\s+/g, ' ')
      if (key.length < 36 || /^(import |\/\/|\*)/.test(key)) return -1
      if (seen.has(key)) return i
      seen.add(key)
      return -1
    })
    .filter((i) => i >= 0)
}
export function readability(diff: string, baseline = true) {
  const reports = changes(diff).map(({ file, after, before, plus, minus }) => {
    const findings: { line: number; end: number; message: string; blocking: boolean }[] = []
    const positions: number[] = []
    let line = 0
    for (const row of after) {
      const header = /^@@ .*?\+(\d+)/.exec(row)
      if (header) line = Number(header[1])
      positions.push(line)
      if (!header) line++
    }
    const add = (index: number, message: string, blocking = false) => {
      const n = positions[index] || 1
      findings.push({ line: n, end: n, message, blocking })
    }
    if (guards(before) > guards(after))
      add(0, 'Restore the missing guard or demonstrate equivalent validation.', true)
    const delta = baseline ? branches(after) - branches(before) : null
    if (delta !== null && delta > 5) add(0, 'Check nested branches and existing helpers.')
    for (const i of repeated(after).slice(repeated(before).length, 8))
      add(i, 'Check the repeated expression. Reuse a helper if it preserves the contract.')
    after.forEach((v, i) => {
      if (/\bthrow new Error\(\s*['"](?:error|failed|oops)['"]/i.test(v))
        add(i, 'Name the failed operation and the recovery action.')
    })
    return { file, plus, minus, delta, findings }
  })
  return { ok: !reports.some((r) => r.findings.some((f) => f.blocking)), reports }
}
