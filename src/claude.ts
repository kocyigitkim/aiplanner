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
              'Claude Code plan üretemedi. Terminalde claude auth status ile oturumu ve CLI sürümünü kontrol edin.',
            ),
          )
        resolve(text)
      },
    )
    const listener = token.onCancellationRequested(() => child.kill())
    child.stdin?.on('error', () => {}).end(prompt)
  })
}
