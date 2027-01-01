import { regional } from './i18n/locale'
import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { planningInstructions, taskLaunchInstructions } from './planScope'
import { currentDesign } from './standards'
import { mode } from './workflow'
import * as v from 'vscode'
import { reconcile } from './reconcile'
import { realpathSync } from 'node:fs'
import { Store, Item } from './store'
import { trusted, executable, Register } from './observe'
import { Server } from './server'
import { active, Run, plan } from './tasks'
import { backgroundReport } from './reportWorker'

export function ide(
  s: Store,
  register: Register,
  roots: () => Item[],
  show: (i: Item) => void,
  refresh: () => void,
) {
  const text = async (content: string) =>
    v.window.showTextDocument(
      await v.workspace.openTextDocument({ language: 'plaintext', content }),
      { preview: true },
    )
  register('delay', async (i) => {
    const project = s.get(i.project, i.project)
    const tasks = plan(s, i.project).filter((t) => t.kind === 'task' && t.status !== 'done')
    if (!tasks.length) return displayDialogs(v.window).showInformationMessage('No tasks remain.')
    const pick = await v.window.showQuickPick(
      tasks.map((t) => ({ label: t.title, description: t.status, id: t.id })),
      { title: displayText('Select a task for the delay preview') },
    )
    if (!pick) return
    const input = await v.window.showInputBox({
      prompt: displayText('Enter the delay in minutes.'),
      value: '10',
      validateInput: (x) =>
        /^\d+$/.test(x) && Number(x) <= 525600 ? undefined : 'Enter 0 to 525600 minutes.',
    })
    if (input)
      await text(await backgroundReport(s, project, { id: pick.id, minutes: Number(input) }))
  })
  register('report', async (i) =>
    text(await backgroundReport(s, i.kind === 'task' ? s.get(i.project, i.parent!) : i)),
  )
  register('projects', async () => {
    const choice = await v.window.showQuickPick(
      roots().map((p) => ({
        label: p.title,
        description: plan(s, p.project)
          .filter((i) => i.status === 'running')
          .map((i) => i.title)
          .join(', '),
        detail: s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', p.id)[0].root,
        p,
      })),
      { title: displayText('Open projects') },
    )
    if (choice) show(choice.p)
  })
  register('native', async (i) => {
    trusted()
    if (i.kind !== 'task' || active(s, i) || i.status === 'done' || i.status === 'review')
      throw Error('Select a task that is ready to start.')
    if (mode(s, i.project) !== 'Planning') currentDesign(s, i)
    const message =
      mode(s, i.project) === 'Planning'
        ? 'Read the scope with plan_manager get_context. ' +
          i.title +
          ' Use preview_plan to propose phases, sprints, tasks, and criteria for this scope. Wait for approval. ' +
          planningInstructions +
          ' '
        : taskLaunchInstructions(i.id)
    if (
      (await displayDialogs(v.window).showInformationMessage(
        'Copy the task and open a new Codex chat?',
        {
          modal: true,
          detail:
            displayText('Paste the text into the chat. Send the message. The connection requires Plan Manager MCP.'),
        },
        'Open chat',
      )) !== 'Open chat'
    )
      return
    await v.env.clipboard.writeText(message)
    show(i)
    await v.commands.executeCommand('chatgpt.openSidebar')
    await v.commands.executeCommand('chatgpt.newChat')
  })
  register('conversation', (i) => openConversation(i, false))
  register('openThread', (i) => openConversation(i, true))
  async function openConversation(i: Item, direct: boolean) {
    trusted()
    const runs = s.all<Run>(
      'SELECT * FROM runs WHERE task=? AND session IS NOT NULL ORDER BY started DESC',
      i.id,
    )
    if (!runs.length) throw Error('No linked chat. Use Links to connect a session and a turn.')
    const r =
      direct || runs.length === 1
        ? runs[0]
        : (
            await v.window.showQuickPick(
              runs.map((r) => ({
                label: new Date(r.started).toLocaleString(regional()),
                description: r.session!,
                r,
              })),
            )
          )?.r
    if (!r?.session) return
    const id = r.session
    const action = direct
      ? 'Open in the Codex editor (experimental)'
      : await v.window.showQuickPick(
          ['Chat history', 'Open in the Codex editor (experimental)', 'Copy chat ID'],
          { title: i.title },
        )
    if (!action) return
    if (action.includes('kopyala')) return v.env.clipboard.writeText(id)
    const cwd = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    const server = new Server(
      executable('codex'),
      cwd,
      () => {},
      async () => false,
      () => {},
    )
    try {
      await server.init()
      const { thread } = await server.read(id)
      if (
        thread.id !== id ||
        realpathSync.native(thread.cwd) !== cwd ||
        (r.turn && !thread.turns.some((t: any) => t.id === r.turn))
      )
        throw Error('Cannot verify the project or turn.')
      if (action.includes('deneysel') && /^[a-f0-9-]{36}$/i.test(id)) {
        try {
          const ext = v.extensions.getExtension('openai.chatgpt')
          if (ext?.packageJSON.version === '26.1218.51550') {
            await ext.activate()
            await v.commands.executeCommand(
              'vscode.openWith',
              v.Uri.from({ scheme: 'openai-codex', authority: 'route', path: '/local/' + id }),
              'chatgpt.conversationEditor',
            )
            return
          }
        } catch {}
        displayDialogs(v.window).showInformationMessage('Cannot open the editor. The history is read-only.')
      }
      const lines = [i.title, id]
      for (const t of thread.turns) {
        lines.push('', '── ' + t.status + ' ──')
        for (const x of t.items ?? []) {
          if (x.type === 'agentMessage') lines.push('Codex · ' + x.text)
          if (x.type === 'userMessage')
            lines.push('You · ' + x.content.map((c: any) => c.text ?? '').join(' '))
          if (x.type === 'commandExecution')
            lines.push('Command · ' + x.command + ' · ' + (x.exitCode ?? x.status))
          if (x.type === 'fileChange')
            lines.push('Files · ' + x.changes.map((c: any) => c.path).join(', '))
          if (x.type === 'dynamicToolCall') lines.push('Tool · ' + x.tool + ' · ' + x.status)
        }
      }
      await text(lines.join('\n\n'))
    } finally {
      server.close()
    }
  }

  let stopped = false,
    busy = false
  const retry = new Map<string, number>()
  async function sync() {
    if (stopped || busy || !v.workspace.isTrusted) return
    busy = true
    try {
      for (const p of roots()) {
        const cwd = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', p.id)[0].root
        const valid = () =>
          !stopped &&
          v.workspace.isTrusted &&
          !!v.workspace.workspaceFolders?.some(
            (f) => f.uri.scheme === 'file' && realpathSync.native(f.uri.fsPath) === cwd,
          )
        const run = s.all<{ id: string }>(
          "SELECT r.id FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND r.source='MCP' AND r.session IS NULL AND r.turn IS NULL AND r.started>? ORDER BY r.started DESC LIMIT 1",
          p.id,
          Date.now() - 86400000,
        )[0]
        if (!run || Date.now() < (retry.get(run.id) ?? 0)) continue
        retry.set(run.id, Date.now() + Math.min(60000, 2000 * 2 ** (attempts.get(run.id) ?? 0)))
        attempts.set(run.id, Math.min(5, (attempts.get(run.id) ?? 0) + 1))
        if (await reconcile(s, p.id, cwd, () => executable('codex'), valid)) refresh()
      }
    } catch (e) {
      if (!stopped) console.warn('Plan Manager MCP', e instanceof Error ? e.message : 'sync')
    } finally {
      busy = false
    }
  }
  const attempts = new Map<string, number>()
  const timer = setInterval(sync, 2000).unref()
  return {
    dispose() {
      stopped = true
      clearInterval(timer)
    },
  }
}
