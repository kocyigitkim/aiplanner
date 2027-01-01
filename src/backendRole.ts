import { basename, extname } from 'node:path'
export function backendOrder(
  files: Record<string, string | null>,
  references: Record<string, string> = {},
) {
  const apis = Object.entries(files).map(([file, text]) => {
    const name = basename(file, extname(file))
    const callers = Object.entries(references)
      .filter(([path, source]) => path !== file && source.includes(name))
      .map(([path]) => path)
    const declarations = Array.from(
      (text || '').matchAll(
        /^\s*(?:export (?:default )?(?:async )?(?:class|interface|type|function|const) |(?:app|router)\.(?:get|post|put|delete)\()([^\n{]{1,180})/gm,
      ),
      (m) => m[0].trim(),
    )
    return { file, callers, declarations }
  })
  return {
    apis,
    instructions:
      'Keep the public contract and the current service boundary. Validate inputs and permissions before a write. Test old clients and denied requests. Report breaking changes for approval.',
  }
}
function compatible(old: unknown, next: unknown): boolean {
  if (old === null || next === null) return old === next
  if (Array.isArray(old))
    return Array.isArray(next) && (!old.length || next.every((v) => compatible(old[0], v)))
  if (typeof old !== 'object') return typeof old === typeof next
  return (
    typeof next === 'object' &&
    !Array.isArray(next) &&
    Object.entries(old).every(
      ([k, v]) => Object.hasOwn(next, k) && compatible(v, (next as Record<string, unknown>)[k]),
    )
  )
}
export function contractReport(before: unknown, after: unknown, status: number, writes: number) {
  const changes = compatible(before, after) ? [] : ['Get approval for the public contract change.']
  if (![401, 403].includes(status) || writes !== 0)
    changes.push('Reject the request before a write.')
  return { ok: !changes.length, changes }
}
