import { regional } from './i18n/locale'
import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { planningInstructions } from './planScope'
import * as v from 'vscode'
import { Store, Item } from './store'
import { setup, workflow, mode, modes, versions, currentPreview } from './workflow'
import { Register } from './observe'
import { button, esc } from './screen'
export function controls(s: Store, i: Item) {
  const m = mode(s, i.project)
  const draft = v.workspace.isTrusted ? currentPreview(s, i.project) : undefined
  return (
    '<div class="pmtools">' +
    button('mode', m) +
    (v.workspace.isTrusted && m === modes[0] ? button('planChat', 'Plan with Codex') : '') +
    button('versions', 'Plan history') +
    button('threads', 'Chats') +
    '</div>' +
    (draft
      ? '<details id="preview"><summary>Plan preview · ' +
        JSON.parse(draft.changes).length +
        '</summary><ul>' +
        JSON.parse(draft.changes)
          .map(
            (c: string) =>
              '<li><details><summary>' +
              esc(c.split(' · ').slice(0, 2).join(' · ')) +
              '</summary><p>' +
              esc(c) +
              '</p></details></li>',
          )
          .join('') +
        '</ul>' +
        button('versions', 'Select and apply a version') +
        '</details>'
      : '')
  )
}
export function modesUI(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  roots: () => Item[],
  refresh: () => void,
  show: (i: Item, r?: string) => void,
) {
  setup(s)
  register('planChat', async (i) => {
    if (!v.workspace.isTrusted) throw Error('Open a trusted project.')
    const ask = await v.window.showInputBox({ prompt: displayText('What change do you want to plan?') })
    if (!ask?.trim()) return
    await v.env.clipboard.writeText(
      'Read the project scope with plan_manager get_context. ' +
        ask +
        ' · Use preview_plan to propose phases, sprints, tasks, dependencies, and acceptance criteria. Wait for approval. ' +
        planningInstructions +
        '  ' +
        s.get(i.project, i.project).title,
    )
    await v.commands.executeCommand('chatgpt.openSidebar')
    await v.commands.executeCommand('chatgpt.newChat')
    void displayDialogs(v.window).showInformationMessage(
      'Plan request copied. Paste it into Codex chat and send it.',
    )
  })
  register('mode', async (i) => {
    const m = (await v.window.showQuickPick(modes.map(id => ({ id, label: displayText(id) })), {
      title: displayText('Work mode') + ' · ' + displayText(mode(s, i.project)),
    }))?.id
    if (m) {
      workflow(s, i.project, 'set_mode', { mode: m })
      refresh()
      show(i)
    }
  })
  register('versions', async (i) => {
    const row = await v.window.showQuickPick(
      versions(s, i.project).map((x) => ({
        label: new Date(x.created).toLocaleString(regional()) + ' · ' + x.state,
        description: JSON.parse(x.changes)[0],
        x,
      })),
      { title: displayText('Scope changes') },
    )
    if (!row) return
    return reviewVersion(s, i, refresh, row.x.id)
  })
  register('threads', async (i) => {
    const rows = s.all<{
      id: string
      task: string
      title: string
      source: string
      started: number
      result: string
      session: string
    }>(
      'SELECT r.*,i.title FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? ORDER BY r.started DESC LIMIT 100',
      i.project,
    )
    const pick = await v.window.showQuickPick(
      rows.map((r) => ({
        label: r.title,
        description: r.source + ' · ' + (r.result || 'Active'),
        detail:
          new Date(r.started).toLocaleString(regional()) +
          ' · ' +
          (r.session || 'Waiting for connection'),
        r,
      })),
      { title: displayText('Project chats'), matchOnDetail: true },
    )
    if (pick) show(s.get(i.project, pick.r.task), pick.r.id)
  })
  const timer = setInterval(() => {
    if (!v.workspace.isTrusted) return
    const pending = s.all<{ project: string; sprint: string; created: number }>(
      'SELECT * FROM pm_requests',
    )
    if (!pending.length) return
    const projects = roots()
    for (const r of pending) {
      if (!projects.some((p) => p.id === r.project)) continue
      if (
        !s.run(
          'DELETE FROM pm_requests WHERE project=? AND created=? AND sprint=?',
          r.project,
          r.created,
          r.sprint,
        ).changes ||
        Date.now() - r.created > 300000
      )
        continue
      const sp = s.get(r.project, r.sprint)
      if (mode(s, r.project) === modes[2]) void v.commands.executeCommand('pm.queue', sp)
    }
  }, 1000)
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) })
}

export async function reviewVersion(s: Store, i: Item, refresh: () => void, id: string) {
  const x = versions(s, i.project).find((v) => v.id === id)
  if (!x) throw Error('Refresh the plan versions.')
  const row = { x }
  const action = row.x.state === 'draft' ? 'Apply' : row.x.state === 'applied' ? 'Undo' : ''
  const detail = JSON.parse(row.x.changes).join('\n')
  if (!action) {
    await displayDialogs(v.window).showInformationMessage(detail)
    return
  }
  if (
    (await displayDialogs(v.window).showWarningMessage(action + '?', { modal: true, detail }, action)) === action
  ) {
    workflow(s, i.project, action === 'Apply' ? 'apply_plan' : 'undo_plan', { id: row.x.id })
    refresh()
  }
}
