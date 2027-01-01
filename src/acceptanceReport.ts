import { redact } from './securityReview'
export type Gate = { name: string; revision: string; ok: boolean; reason: string }
export type Evidence = { revision: string; criterion: number; result: string }
export function acceptance(
  revision: string,
  criteria: string[],
  evidence: Evidence[],
  required: string[],
  checks: Gate[],
) {
  const reasons: string[] = []
  if (!revision || !criteria.length || !required.length)
    reasons.push('Supply the revision, criteria and checks.')
  for (const name of new Set([...required, 'Independent review'])) {
    const matches = checks.filter((c) => c.name === name && c.revision === revision)
    if (!matches.length) reasons.push('Missing check: ' + name)
    else if (matches.some((c) => c.ok !== true))
      reasons.push(...matches.map((c) => name + ' · ' + redact(c.reason)))
  }
  const results = criteria.map((criterion, i) => {
    const rows = evidence.filter((v) => v.revision === revision && v.criterion === i + 1)
    if (rows.length !== 1 || !rows[0].result.trim())
      reasons.push('Check criterion ' + (i + 1) + '.')
    return { criterion: redact(criterion), result: redact(rows[0]?.result || 'Unavailable') }
  })
  return { ok: !reasons.length, reasons, revision, results }
}
export function explain(
  title: string,
  reason: string,
  files: string[],
  risk: string,
  report: ReturnType<typeof acceptance>,
) {
  return [
    'Change · ' + redact(title),
    'Reason · ' + redact(reason),
    'Impact · ' + files.map(redact).join(', '),
    'Verification · ' + (report.ok ? 'All required checks passed.' : report.reasons.join(' ')),
    'Risk · ' + risk,
    'Recovery · Keep the target branch unchanged if a check fails. Use the saved checkpoint for recovery.',
    'Revision · ' + report.revision,
  ]
}
