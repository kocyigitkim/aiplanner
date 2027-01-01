import type { filePlan } from './projectLayout'
export type PathRule = Pick<
  ReturnType<typeof filePlan>[number],
  'path' | 'owner' | 'reason' | 'existing'
>
const generated =
  /(^|\/)(node_modules|coverage|dist|out|build|\.cache|\.env|\.git|\.aiplanner|test-results|playwright-report)(\/|$)|(^|\/)(?:debug|dump|temp|backup)[.-]|\.(?:bak|log|tmp|dump|orig|swp|trace|vsix)$/i
export function classify(path: string) {
  if (generated.test(path)) return 'artifact'
  if (/(^|\/)(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|requirements\.txt)$/.test(path))
    return 'dependency'
  if (/\.sql$|migrations\//i.test(path)) return 'migration'
  if (/(^|\/)tests?\/|\.(test|spec)\./.test(path)) return 'test'
  return 'source'
}
export function inspectFiles(
  files: string[],
  plan: PathRule[],
  preexisting: string[] = [],
  contents: Record<string, string> = {},
) {
  const reasons: string[] = []
  const seen = new Map<string, string>()
  for (const file of files) {
    const path = plan.find((row) => row.path === file)
    if (preexisting.includes(file)) reasons.push('Preserve the user file: ' + file)
    if (!path?.owner || !path.reason.trim() || plan.filter((v) => v.path === file).length !== 1)
      reasons.push('Check ownership and purpose: ' + file)
    if (classify(file) === 'artifact')
      reasons.push('Keep the generated file outside the commit: ' + file)
    const text = contents[file]?.trim()
    if (text && text.length > 80) {
      if (seen.has(text) && !path?.existing)
        reasons.push('Check the duplicate file: ' + file + ' and ' + seen.get(text))
      seen.set(text, file)
    }
    if (path && !path.existing && contents[file] !== undefined && !text)
      reasons.push('Remove the empty proposed file: ' + file)
  }
  return { ok: !reasons.length, reasons }
}
export function newDependencies(before: string, after: string) {
  const read = (v: string) => JSON.parse(v || '{}').dependencies || {}
  const old = read(before)
  return Object.keys(read(after)).filter((k) => !Object.hasOwn(old, k))
}
