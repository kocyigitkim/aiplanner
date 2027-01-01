import { dialogs as localizedDialogs, tr as localText } from './i18n'
import * as v from 'vscode'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { chatFiles, writeChatFiles } from './chatGuidance'
import { executable, home, trusted, Register } from './observe'
import { upgradeClaude, upgradeCodex } from './mcpUpgrade'
import { Store } from './store'
import { Changes } from './events'

export function chatSetup(
  ctx: v.ExtensionContext,
  store: Store,
  folders: Map<string, string>,
  bus: Changes,
  register: Register,
) {
  const seen = new Set<string>()
  const key = (id: string) => 'chatGuidance.' + id
  const active = (id: string) =>
    store.all("SELECT 1 FROM items WHERE project=? AND status='running' LIMIT 1", id).length > 0
  const root = (id: string) => {
    trusted()
    const path = folders.get(id)
    if (!path) throw Error(localText('Open the project folder.'))
    return path
  }
  async function enable(id: string) {
    const path = root(id)
    const files = chatFiles(path, v.workspace.getConfiguration('aiPlanner').get('conversationLanguage'))
    const names = files.filter((f) => f.before !== f.after).map((f) => f.name)
    if (names.length) {
      const answer = await localizedDialogs(v.window).showInformationMessage(
        'Use Plan Manager for tasks in new chats?',
        {
          modal: true,
          detail: [
            path,
            names.join(', '),
            'Add project instructions for Codex and Claude Code. Keep the existing text. If MCP is unavailable, the instructions tell the assistant to stop.',
          ].join('\n'),
        },
        'Add instructions',
      )
      if (answer !== 'Add instructions') return
      if (root(id) !== path || active(id))
        throw Error(localText('Wait for the task to stop. Check the project folder.'))
      if (
        files.some((f) =>
          v.workspace.textDocuments.some((doc) => doc.isDirty && doc.uri.fsPath === f.path),
        )
      )
        throw Error(localText('Save the instruction files first.'))
      writeChatFiles(files)
    }
    await ctx.workspaceState.update(key(id), true)
    const action = await localizedDialogs(v.window).showInformationMessage(
      'The chat instructions are ready. Check the MCP connection before you open a new chat.',
      'Set up Codex',
      'Set up Claude Code',
    )
    if (action)
      await v.commands.executeCommand(
        action === 'Set up Codex' ? 'pm.installMcp' : 'pm.connectClaude',
        store.get(id, id),
      )
  }
  register('chatSetup', (i) => enable(i.project))
  register('connectClaude', async (i) => {
    const path = root(i.project)
    const script = ctx.asAbsolutePath('out/mcp.js')
    if (
      (await localizedDialogs(v.window).showWarningMessage(
        'Connect Claude Code to Plan Manager?',
        {
          modal: true,
          detail: [
            path,
            script,
            'Add a local MCP server for this project. New chats can read the plan and update tasks. Keep existing connections.',
          ].join('\n'),
        },
        'Connect',
      )) !== 'Connect'
    )
      return
    if (root(i.project) !== path) return
    try {
      await promisify(execFile)(
        executable('claude'),
        [
          'mcp',
          'add',
          '--scope',
          'local',
          'plan_manager',
          '--',
          executable('node'),
          script,
          store.path,
        ],
        { cwd: path, timeout: 15000 },
      )
    } catch {
      throw Error(
        'Check the Claude Code CLI and the existing connection. Run claude mcp get plan_manager in the project folder.',
      )
    }
    void localizedDialogs(v.window).showInformationMessage(
      'Claude Code has a local MCP connection. Open a new chat in the project folder.',
    )
  })
  let checked = false
  let disposed = false
  ctx.subscriptions.push({
    dispose: () => {
      disposed = true
    },
  })
  const checkedRoots = new Set<string>()
  const options = () => ({
    home,
    script: ctx.asAbsolutePath('out/mcp.js'),
    database: store.path,
    command: executable,
    canWrite: (file: string) =>
      !disposed &&
      v.workspace.isTrusted &&
      folders.size > 0 &&
      !v.workspace.textDocuments.some((doc) => doc.isDirty && doc.uri.fsPath === file),
  })
  function offer() {
    if (!v.workspace.isTrusted) return
    const installed = ctx.extension?.id === 'local.codex-plan-manager'
    if (!checked && folders.size && installed) {
      checked = true
      void upgradeCodex(options()).then(
        (changed) => {
          if (changed && !disposed)
            void localizedDialogs(v.window).showInformationMessage(
              'Plan Manager updated the Codex MCP path. Open a new chat to use the new version.',
            )
        },
        () => {
          if (!disposed)
            void localizedDialogs(v.window).showWarningMessage(
              'Plan Manager could not update the Codex MCP path. Check the connection before you start a new task.',
            )
        },
      )
    }
    for (const [id, path] of folders) {
      if (installed && !checkedRoots.has(path)) {
        checkedRoots.add(path)
        try {
          if (upgradeClaude(options(), path))
            void localizedDialogs(v.window).showInformationMessage(
              'Plan Manager updated the local Claude Code MCP path. Open a new chat to use the new version.',
            )
        } catch {
          void localizedDialogs(v.window).showWarningMessage(
            'Plan Manager could not update the Claude Code MCP path. Check the local connection.',
          )
        }
      }
      if (seen.has(id) || ctx.workspaceState.get(key(id))) continue
      if (active(id)) continue
      seen.add(id)
      try {
        if (chatFiles(path, v.workspace.getConfiguration('aiPlanner').get('conversationLanguage')).every((f) => f.before === f.after)) continue
      } catch {
        continue
      }
      void localizedDialogs(v.window).showInformationMessage(
          localText('Use Plan Manager in new chats for {project}?', { project: store.get(id, id).title }),
          'Set up',
          'Do not ask again',
        )
        .then(async (answer) => {
          if (answer === 'Do not ask again') await ctx.workspaceState.update(key(id), true)
          if (answer === 'Set up' && folders.has(id))
            await v.commands.executeCommand('pm.chatSetup', store.get(id, id))
        })
    }
  }
  ctx.subscriptions.push(bus.subscribe(offer))
  offer()
}
