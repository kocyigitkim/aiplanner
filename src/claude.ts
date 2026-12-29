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

// Launch the CLI directly. Task content is retrieved over MCP, never interpolated into a shell.
export function claudeArgs(node: string, script: string, db: string, id: string) {
  const config = {
    mcpServers: { plan_manager: { type: 'stdio', command: node, args: [script, db, id] } },
  }
  return [
    '--strict-mcp-config',
    '--mcp-config',
    JSON.stringify(config),
    '--permission-mode',
    'default',
    'Plan Manager görevi ' +
      id +
      '. Önce plan_manager get_context ve get_task çağır. Görev, tasarım ve kabul kurallarına uy. start_task çağır, reddedilirse dur. Dönen run id ile report_progress kullan. En az iki sabit adım, ilk in_progress diğerleri pending. Her bildirimde tek adımı completed yap ve sıradakini in_progress yap. Son adımda testleri çalıştır. Hepsi başarılıysa tümünü completed bildirip submit_review ile kanıtları sun. Engelde block_task kullan. İnsan onayını bekle.',
  ]
}
