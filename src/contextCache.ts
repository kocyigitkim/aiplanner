import { key, Store } from './store'

const sessions = new WeakMap<Store, Map<string, string>>()
export function conditionalContext(
  s: Store,
  project: string,
  tool: string,
  args: Record<string, unknown>,
  data: object,
  policy: unknown,
) {
  const { ifDigest, ...params } = args
  if (tool === 'get_context') {
    params.detail ??= 'compact'
    if (params.detail === 'compact' && typeof params.query === 'string' && !params.query.trim())
      delete params.query
  }
  const scope = key(
    project,
    tool,
    Object.keys(params)
      .sort()
      .map((k) => [k, params[k]]),
  )
  const digest = key(scope, data, policy)
  const entries = sessions.get(s) ?? new Map<string, string>()
  sessions.set(s, entries)
  const hit = ifDigest === digest && entries.get(scope) === digest
  entries.delete(scope)
  entries.set(scope, digest)
  if (entries.size > 64) entries.delete(entries.keys().next().value!)
  return hit ? { digest, unchanged: true } : { ...data, digest }
}
