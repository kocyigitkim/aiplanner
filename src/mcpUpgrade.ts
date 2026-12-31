import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  realpathSync,
  lstatSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

function installation(script: string) {
  const folder = dirname(dirname(script))
  if (!isAbsolute(script) || script !== join(folder, 'out', 'mcp.js')) return
  const match = /^local\.codex-plan-manager-(\d+)\.(\d+)\.(\d+)$/.exec(basename(folder))
  if (!match) return
  return { parent: dirname(folder), version: match.slice(1).map(Number) }
}

// A different extension store can belong to another VS Code installation.
export function olderScript(previous: string, current: string) {
  const from = installation(previous)
  const to = installation(current)
  if (!from || !to || from.parent !== to.parent) return false
  const n = from.version.findIndex((v, i) => v !== to.version[i])
  return n >= 0 && from.version[n] < to.version[n]
}

type Options = {
  home: string
  script: string
  database: string
  command: (name: 'node' | 'codex') => string
  canWrite: (file: string) => boolean
}

// Only edit the two-argument line that the Codex CLI generates. Ask Codex to
// resolve the entry as well. Leave custom TOML and other servers unchanged.
function registration(text: string) {
  const sections = text.split(/^\[mcp_servers\.plan_manager\][ \t]*\r?$/m)
  if (sections.length !== 2 || /"""|'''/.test(text)) return
  const body = sections[1].split(/^[ \t]*\[/m)[0]
  const match = /^args[ \t]*=[ \t]*(\[[^\r\n]*\])[ \t]*\r?$/m.exec(body)
  if (!match) return
  let args: unknown
  try {
    args = JSON.parse(match[1])
  } catch {
    return
  }
  if (!Array.isArray(args) || args.length !== 2 || typeof args[0] !== 'string') return
  const literal = JSON.stringify(args[0])
  if (!match[1].slice(1).trimStart().startsWith(literal)) return
  const offset = text.length - sections[1].length + match.index + match[0].indexOf(literal)
  return { script: args[0], database: args[1], offset, length: literal.length }
}

export async function upgradeCodex(options: Options) {
  const { home, script, database, command, canWrite } = options
  const file = join(home, 'config.toml')
  if (!installation(script) || !isAbsolute(home) || !canWrite(file)) return false
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (!info?.isFile() || info.nlink !== 1 || !(info.mode & 0o200)) return false
  const before = readFileSync(file, 'utf8')
  if (before.includes('\uFFFD')) return false
  const entry = registration(before)
  if (!entry || entry.database !== database || !olderScript(entry.script, script)) return false
  if (!lstatSync(script).isFile()) return false
  const { stdout } = await promisify(execFile)(
    command('codex'),
    ['mcp', 'get', 'plan_manager', '--json'],
    { cwd: dirname(database), env: { ...process.env, CODEX_HOME: home }, timeout: 10000 },
  )
  const { enabled, transport } = JSON.parse(stdout)
  if (
    !enabled ||
    transport?.type !== 'stdio' ||
    transport.command !== command('node') ||
    JSON.stringify(transport.args) !== JSON.stringify([entry.script, database])
  )
    return false
  const after =
    before.slice(0, entry.offset) +
    JSON.stringify(script) +
    before.slice(entry.offset + entry.length)
  return replaceConfig(file, before, after, info, canWrite)
}

function replaceConfig(
  file: string,
  before: string,
  after: string,
  info: import('node:fs').Stats,
  canWrite: Options['canWrite'],
) {
  // The CLI call can overlap edits, trust changes, or another window's upgrade.
  const temp = file + '.' + randomUUID() + '.tmp'
  let created = false
  try {
    writeFileSync(temp, after, { flag: 'wx', mode: info.mode & 0o600 })
    created = true
    const latest = lstatSync(file)
    if (
      !canWrite(file) ||
      !latest.isFile() ||
      latest.nlink !== 1 ||
      latest.ino !== info.ino ||
      latest.mode !== info.mode ||
      readFileSync(file, 'utf8') !== before
    )
      return false
    renameSync(temp, file)
    created = false
    return true
  } finally {
    if (created) unlinkSync(temp)
  }
}

export const claudeConfig = () => join(process.env.CLAUDE_CONFIG_DIR || homedir(), '.claude.json')

export function localClaudeEntry(data: any, root: string) {
  return data?.projects?.[root]?.mcpServers?.plan_manager
}

export function upgradeClaude(
  options: Omit<Options, 'home'>,
  folder: string,
  file = claudeConfig(),
) {
  const { script, database, command, canWrite } = options
  if (!installation(script) || !isAbsolute(file) || !isAbsolute(folder) || !canWrite(file))
    return false
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (!info?.isFile() || info.nlink !== 1 || !(info.mode & 0o200)) return false
  const root = realpathSync.native(folder)
  const before = readFileSync(file, 'utf8')
  if (before.includes('\uFFFD')) return false
  let data
  try {
    data = JSON.parse(before)
  } catch {
    return false
  }
  const entry = localClaudeEntry(data, root)
  if (
    entry?.type !== 'stdio' ||
    !Array.isArray(entry.args) ||
    entry.args.length !== 2 ||
    entry.args[1] !== database ||
    typeof entry.args[0] !== 'string' ||
    !olderScript(entry.args[0], script) ||
    entry.command !== command('node') ||
    !lstatSync(script, { throwIfNoEntry: false })?.isFile()
  )
    return false

  // Patch a single JSON string. Serializing the whole profile can change
  // unrelated number literals, whitespace or escaped characters.
  const previous = JSON.stringify(entry.args[0])
  const replacement = JSON.stringify(script)
  for (
    let pos = before.indexOf(previous);
    pos !== -1;
    pos = before.indexOf(previous, pos + previous.length)
  ) {
    const candidate = before.slice(0, pos) + replacement + before.slice(pos + previous.length)
    if (localClaudeEntry(JSON.parse(candidate), root)?.args?.[0] !== script) continue
    return replaceConfig(
      file,
      before,
      candidate,
      info,
      (path) => canWrite(path) && realpathSync.native(folder) === root,
    )
  }
  return false
}
