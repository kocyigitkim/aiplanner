import { randomUUID } from 'node:crypto'
import { taskLaunchInstructions } from './planScope'
import { execFile } from 'node:child_process'
import type { CancellationToken } from 'vscode'

export const planningArgs = [
  '--print',
  '--output-format',
  'text',
  '--no-session-persistence',
  '--disable-slash-commands',
  '--strict-mcp-config',
  '--tools',
  '',
]

export function claudePlan(cli: string, root: string, prompt: string, token: CancellationToken) {
  return new Promise<string>((resolve, reject) => {
    if (token.isCancellationRequested) return resolve('')
    const child = execFile(
      cli,
      planningArgs,
      { cwd: root, timeout: 180000, maxBuffer: 2000000 },
      (error, text) => {
        listener.dispose()
        if (token.isCancellationRequested) return resolve('')
        if (error || !text.trim())
          return reject(
            Error(
              'Claude Code could not make a plan. Check the CLI version. Run claude auth status.',
            ),
          )
        resolve(text)
      },
    )
    const listener = token.onCancellationRequested(() => child.kill())
    child.stdin?.on('error', () => {}).end(prompt)
  })
}

// Launch the CLI directly. Task content is retrieved over MCP, never interpolated into a shell.
export function claudeArgs(node: string, script: string, db: string, id: string) {
  const config = {
    mcpServers: {
      plan_manager: { type: 'stdio', command: node, args: [script, db, id, randomUUID()] },
    },
  }
  return [
    '--strict-mcp-config',
    '--mcp-config',
    JSON.stringify(config),
    '--permission-mode',
    'default',
    taskLaunchInstructions(id) +
      ' Use save_handoff before a transfer. If the handoff requires review, stop. For an active task, request_handoff replaces start_task. Wait for approval in VS Code. Read get_task again. Resume only after the server confirms ownership.',
  ]
}
