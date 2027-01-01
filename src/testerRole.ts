export function matrix(criteria: string[], commands: string[], files: string[]) {
  if (!criteria.length || !commands.length) throw Error('Map the criteria to approved tests.')
  return criteria.map((criterion, i) => ({
    criterion,
    index: i + 1,
    commands: [...new Set(commands)],
    fixtures: files.filter((f) => /(^|\/)(test|tests|spec|e2e)\/|\.(spec|test)\./.test(f)),
    instructions:
      'Check the expected result and a negative case. Use independent inputs. Do not change the implementation or weaken assertions.',
  }))
}
export type Result = {
  name: string
  revision: string
  exit: number | null
  skipped: boolean
  ms: number
}
export function verifyMatrix(plan: ReturnType<typeof matrix>, revision: string, results: Result[]) {
  const checks = plan.map((row) => {
    const missing = row.commands.filter(
      (c) => !results.some((r) => r.name === c && r.revision === revision),
    )
    const failed = results.filter(
      (r) =>
        row.commands.includes(r.name) && r.revision === revision && (r.exit !== 0 || r.skipped),
    )
    return { index: row.index, missing, failed, ok: !missing.length && !failed.length }
  })
  return {
    revision,
    checks,
    ok: !!revision && checks.length > 0 && checks.every((c) => c.ok),
    results,
  }
}
export function skipped(output: string) {
  return /# skipped [1-9]|# skip\b|\b[1-9]\d* skipped\b|\bskipped:\s*[1-9]|\bno tests? (found|ran)\b/i.test(
    output,
  )
}
