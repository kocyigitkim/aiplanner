import { execFile } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import { claudeConfig, localClaudeEntry } from './mcpUpgrade'
import { key } from './store'

type Options = {
  root: string
  project: string
  database: string
  script: string
  version: string
  hostId: string | undefined
  command: (name: string) => string
  trusted: () => boolean
  profile?: string
}

type Provider = 'Codex' | 'Claude Code'

// Never include command output or a profile value in the report.
import { tr } from './i18n'
export function versionNumber(value: string) {
  return /^(?:codex-cli |v)?(\d{1,5}\.\d{1,5}(?:\.\d{1,5})?(?:-(?:alpha|beta|rc)(?:\.\d{1,5}){0,3})?)(?: \(Claude Code\))?$/.exec(
    value.trim(),
  )?.[1]
}

function run(file: string, args: string[], cwd: string, signal: AbortSignal, input = '') {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd, signal, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    )
    child.stdin?.on('error', reject)
    child.stdin?.end(input)
  })
}

async function check(provider: Provider, o: Options, limit: number) {
  const codex = provider === 'Codex'
  let prefix = provider + ' · '
  const controller = new AbortController()
  const { signal } = controller
  let stage = 'Project folder'
  let action = 'Open the registered project folder.'
  const failed = (reason: string) => prefix + tr(stage) + ' ' + tr(reason) + '. ' + tr(action)
  let timer: NodeJS.Timeout
  const deadline = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      resolve(failed('timed out'))
      controller.abort()
    }, limit)
  })
  async function inspect() {
    if (!o.trusted()) return prefix + tr('Check unavailable. Open a trusted folder.')
    const root = await realpath(o.root)
    if (key(root) !== o.project || !(await stat(root)).isDirectory())
      return failed('does not match')
    const execute = (file: string, args: string[], input?: string) => {
      signal.throwIfAborted()
      if (!o.trusted()) throw Error('Check workspace trust.')
      return run(file, args, root, signal, input)
    }
    stage = 'CLI'
    action = tr('Check the {provider} installation and PATH.', {provider})
    const cli = o.command(codex ? 'codex' : 'claude')
    const version = versionNumber(await execute(cli, ['--version']))
    if (!version) return failed('version unavailable')
    prefix += 'CLI ' + version + ' · '
    stage = 'MCP registration'
    action = codex
      ? 'Check the Codex entry with `codex mcp get plan_manager`.'
      : 'Check the local entry with `claude mcp get plan_manager`.'
    let entry
    if (codex) {
      const record = JSON.parse(await execute(cli, ['mcp', 'get', 'plan_manager', '--json']))
      if (record.enabled !== true) return failed('is disabled')
      entry = record.transport
      if (entry?.cwd && (await realpath(entry.cwd)) !== root)
        return prefix + 'Project folder does not match. Check the Codex working folder.'
    } else {
      const file = o.profile ?? claudeConfig()
      if (!(await stat(file)).isFile()) return failed('is unavailable')
      entry = localClaudeEntry(JSON.parse(await readFile(file, { encoding: 'utf8', signal })), root)
    }
    if (!entry && !codex)
      return prefix + 'No local MCP entry. Run `Connect Claude Code to this project`.'
    if (entry?.type !== 'stdio' || !Array.isArray(entry.args) || entry.args.length !== 2)
      return failed('does not match')
    if (entry.args[1] !== o.database) return failed('uses a different database')
    stage = 'MCP script'
    if (entry.args[0] !== o.script || !(await stat(o.script)).isFile())
      return failed('does not match the extension')
    stage = 'Node.js'
    action = 'Check the Node.js path in the MCP entry.'
    const node = o.command('node')
    if (entry.command !== node) return failed('does not match')
    stage = 'MCP response'
    action = 'Check Node.js and the installed Plan Manager version.'
    // Probe only the bundled script. Keep the project database closed in the probe.
    const request =
      ['initialize', 'tools/list']
        .map((method, i) => JSON.stringify({ jsonrpc: '2.0', method, id: i + 1, params: {} }))
        .join('\n') + '\n'
    const response = await execute(node, [o.script, ':memory:'], request)
    const [hello, list] = response
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const server = hello?.result?.serverInfo
    if (
      hello?.id !== 1 ||
      server?.name !== 'plan-manager' ||
      list?.id !== 2 ||
      !list?.result?.tools?.some((tool: { name: string }) => tool.name === 'get_context')
    )
      return failed('is invalid')
    if (server.version !== o.version)
      return prefix + 'MCP script version does not match. Reload the extension.'
    if (server.buildId === undefined)
      return prefix + 'The MCP script has no build ID. Update the extension.'
    if (
      !o.hostId ||
      !/^[a-f0-9]{64}$/.test(o.hostId) ||
      typeof server.buildId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(server.buildId)
    )
      return prefix + 'The package is invalid. Reinstall the extension.'
    if (o.hostId !== server.buildId)
      return prefix + 'The MCP build differs. Reload the extension. Start a new chat.'
    return (
      prefix +
      'Script ' +
      o.version +
      ' · Build ' +
      o.hostId.slice(0, 12) +
      ' · ' + tr('Project folder OK · MCP ready (probe only). Open chats were not checked.')
    )
  }
  try {
    return await Promise.race([inspect().catch(() => failed('unavailable')), deadline])
  } finally {
    clearTimeout(timer!)
  }
}

export function connections(options: Options, limit = 8000) {
  return Promise.all(
    (['Codex', 'Claude Code'] as const).map((name) => check(name, options, Math.min(limit, 8000))),
  )
}
