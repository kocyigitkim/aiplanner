import * as v from 'vscode'
import { Store, Item } from './store'
import { setup, workflow, mode, modes, versions } from './workflow'
import { Register } from './observe'
import { button, esc } from './screen'
export function controls(s: Store, i: Item) {
  const m = mode(s, i.project)
  const draft = versions(s, i.project).find((x) => x.state === 'draft')
  return (
    '<div class="pmtools">' +
    button('mode', m) +
    (v.workspace.isTrusted && m === modes[0] ? button('planChat', 'Codex ile planla') : '') +
    button('versions', 'Plan geçmişi') +
    button('threads', 'Sohbetler') +
    '</div>' +
    (draft
      ? '<details id="preview" open><summary>Plan önizlemesi</summary><ul>' +
        JSON.parse(draft.changes)
          .map((c: string) => '<li>' + esc(c) + '</li>')
          .join('') +
        '</ul>' +
        button('versions', 'Sürüm seç ve uygula') +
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
    if (!v.workspace.isTrusted) throw Error('Proje güveni gerekli.')
    const ask = await v.window.showInputBox({ prompt: 'Planlamak istediğiniz geliştirme' })
    if (!ask?.trim()) return
    await v.env.clipboard.writeText(
      'plan_manager get_context ile proje kapsamını oku. ' +
        ask +
        ' · preview_plan ile faz, sprint, görev, bağımlılık ve kabul ölçütlerini öner. Onaydan önce uygulama. Proje ' +
        s.get(i.project, i.project).title,
    )
    await v.commands.executeCommand('chatgpt.openSidebar')
    await v.commands.executeCommand('chatgpt.newChat')
    void v.window.showInformationMessage(
      'Plan isteği kopyalandı. Codex sohbetine yapıştırıp gönderin.',
    )
  })
  register('mode', async (i) => {
    const m = await v.window.showQuickPick(modes, { title: 'Çalışma modu · ' + mode(s, i.project) })
    if (m) {
      workflow(s, i.project, 'set_mode', { mode: m })
      refresh()
      show(i)
    }
  })
  register('versions', async (i) => {
    const row = await v.window.showQuickPick(
      versions(s, i.project).map((x) => ({
        label: new Date(x.created).toLocaleString('tr-TR') + ' · ' + x.state,
        description: JSON.parse(x.changes)[0],
        x,
      })),
      { title: 'Kapsam değişiklikleri' },
    )
    if (!row) return
    const action = row.x.state === 'draft' ? 'Uygula' : row.x.state === 'applied' ? 'Geri al' : ''
    const detail = JSON.parse(row.x.changes).join('\n')
    if (!action) {
      await v.window.showInformationMessage(detail)
      return
    }
    if (
      (await v.window.showWarningMessage(action + '?', { modal: true, detail }, action)) === action
    ) {
      workflow(s, i.project, action === 'Uygula' ? 'apply_plan' : 'undo_plan', { id: row.x.id })
      refresh()
    }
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
        description: r.source + ' · ' + (r.result || 'Aktif'),
        detail:
          new Date(r.started).toLocaleString('tr-TR') +
          ' · ' +
          (r.session || 'Bağlantı bekleniyor'),
        r,
      })),
      { title: 'Proje sohbetleri', matchOnDetail: true },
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
