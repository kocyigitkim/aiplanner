import { Store, transaction } from './store'
import { Server } from './server'
import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'

type Pending = { id: string; task: string; started: number }
function canonical(path: unknown) {
  if (typeof path !== 'string' || !isAbsolute(path)) return
  try {
    return realpathSync.native(path)
  } catch {
    // A thread can refer to a folder that no longer exists.
    return undefined
  }
}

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
  const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', project)[0]?.root
  if (!root || canonical(cwd) !== root) return false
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
    root,
    () => {},
    async () => false,
    () => {},
  )
  try {
    await server.init()
    const { data } = await server.request('thread/list', {
      cwd: root,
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
      if (t.cwd != null && canonical(t.cwd) !== root) continue
      const { thread } = await server.read(t.id)
      if (thread?.id === t.id && canonical(thread.cwd) === root) threads.push(thread)
    }
    return transaction(s.db, () => {
      // The window or a folder link can change while the server reads the threads.
      if (!valid() || canonical(cwd) !== root || canonical(root) !== root) return false
      const local = threads.filter((t) => canonical(t.cwd) === root)
      let changed = false
      for (const r of rows) {
        const hit = evidence(local, r)
        if (!hit) continue
        const { session, turn } = hit
        const update = s.db
          .prepare(
            `UPDATE runs SET session=?,turn=? WHERE id=? AND task=? AND source='MCP'
    AND session IS NULL AND turn IS NULL
    AND EXISTS(SELECT 1 FROM items i JOIN projects p ON p.id=i.project
               WHERE i.id=runs.task AND p.id=? AND p.root=?)
    AND NOT EXISTS(SELECT 1 FROM runs other JOIN items i ON i.id=other.task
                   WHERE other.session=? AND other.turn=? AND (other.source!='MCP' OR i.project!=?))`,
          )
          .run(session, turn, r.id, r.task, project, root, session, turn, project)
        if (!update.changes) continue
        // A single Codex turn can explicitly start multiple tasks. Never guess which owns generic hook events.
        const calls = local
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
