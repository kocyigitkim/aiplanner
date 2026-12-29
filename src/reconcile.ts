import { Store, transaction } from './store'
import { Server } from './server'
import { realpathSync } from 'node:fs'

type Pending = { id: string; task: string; started: number }
export function evidence(threads: any[], r: Pending) {
  const hits = threads.flatMap((t) =>
    t.source !== 'vscode'
      ? []
      : t.turns
          .filter(
            (turn: any) =>
              turn.id &&
              turn.items.some((a: any) => {
                if (
                  a.type !== 'mcpToolCall' ||
                  a.server !== 'plan_manager' ||
                  a.tool !== 'start_task' ||
                  a.status !== 'completed' ||
                  a.arguments?.id !== r.task
                )
                  return false
                try {
                  const result = JSON.parse(a.result.content[0].text)
                  return (
                    result.id === r.id &&
                    result.task === r.task &&
                    result.source === 'MCP' &&
                    result.started === r.started
                  )
                } catch {
                  return false
                }
              }),
          )
          .map((turn: any) => ({ session: t.id, turn: turn.id })),
  )
  return hits.length === 1 ? hits[0] : undefined
}

export async function reconcile(
  s: Store,
  project: string,
  cwd: string,
  bin: () => string,
  valid: () => boolean,
) {
  const rows = s.all<Pending>(
    `SELECT r.id,r.task,r.started FROM runs r JOIN items i ON i.id=r.task
 WHERE i.project=? AND r.source='MCP' AND r.session IS NULL AND r.turn IS NULL
 AND r.started>? ORDER BY r.started DESC LIMIT 20`,
    project,
    Date.now() - 86400000,
  )
  if (!rows.length || !valid()) return false
  const server = new Server(
    bin(),
    cwd,
    () => {},
    async () => false,
    () => {},
  )
  try {
    await server.init()
    const { data } = await server.request('thread/list', {
      cwd,
      limit: 50,
      sourceKinds: ['vscode'],
      archived: false,
      sortKey: 'updated_at',
    })
    const threads: any[] = []
    const since = Math.min(...rows.map((x) => x.started)) - 60000
    for (const t of data) {
      if (!valid()) return false
      if (t.source !== 'vscode' || t.updatedAt * 1000 < since) continue
      const { thread } = await server.read(t.id)
      if (thread.id === t.id && realpathSync.native(thread.cwd) === cwd) threads.push(thread)
    }
    if (!valid()) return false
    return transaction(s.db, () => {
      let changed = false
      for (const r of rows) {
        const hit = evidence(threads, r)
        if (!hit) continue
        const { session, turn } = hit
        const update = s.db
          .prepare(
            `UPDATE runs SET session=?,turn=? WHERE id=? AND session IS NULL AND turn IS NULL
    AND NOT EXISTS(SELECT 1 FROM runs WHERE session=? AND turn=? AND source!='MCP')`,
          )
          .run(session, turn, r.id, session, turn)
        if (!update.changes) continue
        // A single Codex turn can explicitly start multiple tasks. Never guess which owns generic hook events.
        const calls = threads
          .find((t) => t.id === session)
          ?.turns.find((t: any) => t.id === turn)
          ?.items.filter(
            (a: any) =>
              a.type === 'mcpToolCall' && a.server === 'plan_manager' && a.tool === 'start_task',
          )
        if (calls?.length === 1)
          s.run(
            'UPDATE activity SET run=? WHERE project=? AND session=? AND turn=? AND run IS NULL',
            r.id,
            project,
            session,
            turn,
          )
        changed = true
      }
      return changed
    })
  } finally {
    server.close()
  }
}
