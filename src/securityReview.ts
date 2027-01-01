const sensitive =
  /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-[a-z]+-|AKIA)[a-z0-9_-]{10,}|\bBearer\s+[a-z0-9._~+/=-]{8,}|\b(?:password|passwd|token|secret|api[_-]?key)["']?\s*[:=]\s*["'][^"']{6,}["']|\w+:\/\/[^/\s]+:[^/\s]+@)/i
export function redact(text: string) {
  return text
    .split('\n')
    .map((line) => (sensitive.test(line) ? '[Removed sensitive data]' : line))
    .join('\n')
}
// Exclude standalone author fields. Keep OAuth and authorization terms.
export function hasAccessTerm(value: string) {
  return /auth|credential/i.test(value.replace(/(?<![a-z0-9])authors?(?![a-z0-9])/gi, ' '))
}
export function securityChecks(paths: string[]) {
  const checks = new Set(['Sensitive data'])
  if (paths.some((p) => hasAccessTerm(p) || /permissions|session|policy/i.test(p)))
    checks.add('Access control')
  if (paths.some((p) => /package.*json|requirements.txt|\.lock$/.test(p)))
    checks.add('Dependencies')
  if (paths.some((p) => /log|config|\.env/.test(p))) checks.add('Private settings')
  return [...checks]
}
export function inspectSecurity(
  diff: string,
  paths: string[],
  scans: Record<string, boolean> = {},
  suppressed: string[] = [],
) {
  const findings: { severity: 'Critical' | 'High'; file: string; line: number; action: string }[] =
    []
  let file = '',
    line = 0
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ b/')) {
      file = redact(row.slice(6))
      continue
    }
    const hunk = /^@@ -[\d,]+ \+(\d+)/.exec(row)
    if (hunk) {
      line = Number(hunk[1])
      continue
    }
    if (row.startsWith('+')) {
      if (sensitive.test(row))
        findings.push({
          severity: 'Critical',
          file,
          line,
          action: 'Remove the credential and rotate it.',
        })
      if (/(?:console\.\w+|logger\.\w+)\(.*\b(password|token|secret)\b/i.test(row))
        findings.push({
          severity: 'High',
          file,
          line,
          action: 'Remove private values from the log.',
        })
    }
    if (/^[+ ]/.test(row)) line++
  }
  const missing = securityChecks(paths).filter((k) => k !== 'Sensitive data' && scans[k] !== true)
  return {
    ok: !findings.length && !missing.length,
    findings,
    missing,
    review:
      suppressed.length && findings.length
        ? 'Request a separate decision with a reason and an expiry date.'
        : '',
  }
}
