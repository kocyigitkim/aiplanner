import { randomUUID, createHash } from 'node:crypto'
import { redact } from './securityReview'
export type Recovery = {
  active?: { id: string; role: string; started: number }
  last?: string
  failures?: string[]
}
export function failure(state: Recovery, issue: string, limit: number) {
  const msg = redact(issue).slice(0, 1600)
  const kind = /review rejected/i.test(msg)
    ? 'Review'
    : /^(test|lint|build|typecheck)/.test(msg)
      ? 'Check'
      : 'Other'
  const digest = createHash('sha256')
    .update(
      msg
        .replace(/\b\d+(?:\.\d+)?\s*(ms|seconds?)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .digest('hex')
  const seen = (state.failures ??= [])
  if (seen.includes(digest)) throw Error('Repeated failure. ' + msg)
  seen.push(digest)
  if (kind === 'Other' || seen.length > Math.min(2, limit)) throw Error(msg)
  return msg
}
export function beginAttempt(state: Recovery, role: string) {
  if (state.active) throw Error('Check the interrupted request before retrying.')
  const id = randomUUID()
  state.active = { id, role, started: Date.now() }
  return id
}
export function endAttempt(state: Recovery, id: string) {
  if (state.active?.id !== id) throw Error('The request owner changed.')
  state.last = id
  delete state.active
}
export function unchanged(expected: string, actual: string) {
  if (expected !== actual)
    throw Error('The worktree changed. Review the conflicting files before retrying.')
}
