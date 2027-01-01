import type { Profile } from './agentProfiles'
import type { Server } from './server'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export type Capability = { id: string; efforts: string[]; preferred?: boolean }
export type Selection = { requestedModel: string; selectedModel: string; effort: string }
export function selectModel(p: Profile, models: Capability[]): Selection {
  const find = (name: string) =>
    models.find(
      (m) =>
        (name ? name === m.id : m.preferred) &&
        (p.effort === 'default' || m.efforts.includes(p.effort)),
    )
  const model = find(p.model) || (p.fallback && find(p.fallback))
  if (!model) throw Error('Select a supported model and effort.')
  return { requestedModel: p.model, selectedModel: model.id, effort: p.effort }
}
export async function codexModels(server: Pick<Server, 'request'>): Promise<Capability[]> {
  const auth = await server.request('account/read', { refreshToken: false })
  if (!auth.account) throw Error('Sign in to Codex.')
  const rows: Capability[] = []
  let cursor: string | undefined
  do {
    const page = await server.request('model/list', { cursor, limit: 100 })
    for (const row of page.data)
      if (!row.hidden)
        rows.push({
          id: row.model || row.id,
          preferred: row.isDefault,
          efforts: (row.supportedReasoningEfforts || []).map(
            (v: { reasoningEffort: string }) => v.reasoningEffort,
          ),
        })
    cursor = page.nextCursor
  } while (cursor && rows.length < 1000)
  return rows
}
export async function claudeModels(bin: string, signal: AbortSignal): Promise<Capability[]> {
  const read = async (args: string[]) =>
    (await promisify(execFile)(bin, args, { timeout: 10000, signal })).stdout
  const signed = await read(['auth', 'status', '--json']).catch(() => '{}')
  if (JSON.parse(signed).loggedIn !== true) throw Error('Sign in to Claude Code.')
  const help = await read(['--help'])
  const efforts = help.includes('--effort ') ? ['low', 'medium', 'high'] : []
  const names = help.includes('--model ')
    ? ['opus', 'sonnet', 'haiku'].filter((n) => help.includes(n))
    : []
  return ['', ...names].map((id) => ({ id, preferred: !id, efforts }))
}
