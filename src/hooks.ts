import * as fs from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Store, key, transaction } from './store'

export const events = [
  'PreToolUse',
  'PostToolUse',
  'SessionStart',
  'UserPromptSubmit',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'Interrupt',
]
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
type Hook = { type: string; command?: string; timeout?: number }
type Group = { matcher?: string; hooks: Hook[] }
function read(path: string) {
  if (!fs.existsSync(path)) return null
  if (!fs.lstatSync(path).isFile()) throw Error('Select a regular file.')
  return fs.readFileSync(path, 'utf8')
}
function write(path: string, data: string) {
  const tmp = path + '.' + randomUUID()
  fs.writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' })
  fs.renameSync(tmp, path)
}
export function preview(home: string, script: string, node: string, install: boolean) {
  const path = join(home, 'hooks.json'),
    dir = join(home, 'plan-manager'),
    dest = join(dir, 'capture.cjs')
  if (!isAbsolute(node) || !isAbsolute(home)) throw Error('Use an absolute path.')
  const old = read(path),
    config = JSON.parse(old ?? '{}')
  const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v)
  if (!object(config) || ('hooks' in config && !object(config.hooks)))
    throw Error('Invalid hooks.json')
  const hooks: Record<string, Group[]> = (config.hooks ??= {})
  const command = quote(node) + ' ' + quote(dest) + ' capture'
  let count = 0
  for (const event of events) {
    if (event in hooks && !Array.isArray(hooks[event])) throw Error('Invalid hook list.')
    const list: Group[] = []
    for (const g of hooks[event] ?? []) {
      if (!Array.isArray(g.hooks)) throw Error('Invalid hook group.')
      const rest = g.hooks.filter((h) => {
        if (
          h.type !== 'command' ||
          !(h.command?.includes(quote(dest)) || h.command?.includes(dest))
        )
          return true
        if (!h.command?.endsWith(' ' + quote(dest) + ' capture'))
          throw Error('A different entry uses this script.')
        count++
        return false
      })
      if (rest.length || !g.hooks.length) list.push({ ...g, hooks: rest })
    }
    if (install)
      list.push({
        ...(event.endsWith('ToolUse')
          ? {
              matcher:
                '^(update_plan|apply_patch|Bash|Edit|Write|exec_command|shell|shell_command)$',
            }
          : {}),
        hooks: [{ type: 'command', command, timeout: 5 }],
      })
    if (list.length) hooks[event] = list
    else if (hooks[event]?.length) delete hooks[event]
  }
  const source = read(script),
    previous = read(dest)
  if (!source) throw Error('Cannot find the packaged script.')
  const backup = join(dir, 'hooks.before.json')
  if (!install && count === 0)
    return { path, command, count, script: previous === source, apply() {} }
  return {
    path,
    command,
    count,
    script: previous === source,
    apply() {
      if (read(path) !== old || read(dest) !== previous)
        throw Error('The file changed after the preview.')
      if (fs.existsSync(dir) && !fs.lstatSync(dir).isDirectory()) throw Error('Invalid directory.')
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      if (install && !count && old !== null && !fs.existsSync(backup)) write(backup, old)
      if (install && previous !== source) {
        if (previous && !count) throw Error('The destination contains a different script.')
        write(dest, source)
      }
      if (read(path) !== old) throw Error('Configuration conflict.')
      const original = read(backup)
      if (!install && original !== null) {
        const before = JSON.parse(original)
        for (const event of events)
          if (!hooks[event] && Array.isArray(before.hooks?.[event]) && !before.hooks[event].length)
            hooks[event] = []
        if (!Object.keys(hooks).length && !('hooks' in before)) delete config.hooks
      }
      write(
        path,
        original !== null && JSON.stringify(JSON.parse(original)) === JSON.stringify(config)
          ? original
          : JSON.stringify(config, null, 2) + '\n',
      )
    },
  }
}
const words = (s: unknown) => (typeof s === 'string' ? s.slice(0, 500) : null)
const aliases: Record<string, string> = {
  Bash: 'Bash',
  exec_command: 'Bash',
  shell: 'Bash',
  shell_command: 'Bash',
  apply_patch: 'apply_patch',
  Write: 'apply_patch',
  Edit: 'apply_patch',
  update_plan: 'update_plan',
}
const steps: Record<string, string> = {
  inProgress: 'running',
  in_progress: 'running',
  pending: 'pending',
  completed: 'done',
}
export function normalize(x: any) {
  if (x && typeof x === 'object')
    x = {
      ...x,
      event: events.find(
        (name) =>
          name.toLowerCase() ===
          String(x.event ?? x.hook_event_name ?? x.hookEventName ?? '')
            .replaceAll('_', '')
            .toLowerCase(),
      ),
      tool: x.tool ?? x.tool_name ?? x.toolName,
      session: x.session ?? x.session_id ?? x.sessionId,
      turn: x.turn ?? x.turn_id ?? x.turnId,
      agent: x.agent ?? x.agent_id ?? x.agentId,
      id: x.id ?? x.tool_use_id ?? x.call_id ?? x.callId ?? x.toolUseId,
      exitCode: x.exitCode ?? x.exit_code,
      time: x.time ?? x.timestamp,
    }
  if (
    !x ||
    typeof x.time !== 'string' ||
    !events.includes(x.event) ||
    !Number.isFinite(Date.parse(x.time))
  )
    return
  const lifecycle = !x.event.endsWith('ToolUse')
  if (!lifecycle && (typeof x.tool !== 'string' || !Object.hasOwn(aliases, x.tool))) return
  const tool = lifecycle ? x.event : aliases[x.tool]
  const plan =
    tool === 'update_plan' && Array.isArray(x.plan)
      ? x.plan
          .slice(0, 300)
          .flatMap((p: any) =>
            words(p?.step) && typeof p.status === 'string' && Object.hasOwn(steps, p.status)
              ? [{ step: words(p.step), status: steps[p.status] }]
              : [],
          )
      : []
  const files =
    tool === 'apply_patch' && Array.isArray(x.files)
      ? x.files.slice(0, 500).map(words).filter(Boolean)
      : []
  const code = Number.isSafeInteger(x.exitCode) ? x.exitCode : null
  const result =
    x.event !== 'PostToolUse'
      ? null
      : x.success === false || (code !== null && code !== 0)
        ? 'Failed'
        : x.success === true || code === 0
          ? 'Successful'
          : 'Unknown'
  return {
    event: x.event as string,
    time: Date.parse(x.time),
    tool: tool as string,
    session: words(x.session),
    turn: words(x.turn),
    agent: words(x.agent),
    call: words(x.id),
    code,
    result,
    files,
    plan,
    roots: Array.isArray(x.roots)
      ? (x.roots.filter((v: unknown) => typeof v === 'string').slice(0, 128) as string[])
      : [],
  }
}
export type Event = NonNullable<ReturnType<typeof normalize>>
export function readLog(s: Store, path: string, accept: (e: Event) => void) {
  if (!fs.existsSync(path) || !fs.lstatSync(path).isFile()) return 0
  const fd = fs.openSync(path, 'r')
  try {
    return transaction(s.db, () => {
      const stat = fs.fstatSync(fd)
      const id = key(stat.dev, stat.ino, stat.birthtimeMs)
      const last = s.all<{ offset: number; tail: string }>(
        'SELECT * FROM cursors WHERE id=?',
        id,
      )[0]
      let offset = last?.offset ?? 0
      function tail() {
        const b = Buffer.alloc(Math.min(offset, 128))
        fs.readSync(fd, b, 0, b.length, offset - b.length)
        return key(b.toString('base64'))
      }
      if (last && (stat.size < offset || last.tail !== tail())) offset = 0
      if (stat.size === offset) return 0
      const buffer = Buffer.alloc(Math.min(stat.size - offset, 1024 * 1024))
      const n = fs.readSync(fd, buffer, 0, buffer.length, offset)
      let start = 0,
        count = 0
      for (let k = 0; k < n; k++) {
        if (buffer[k] !== 10) continue
        const line = buffer.toString('utf8', start, k)
        start = k + 1
        let e: Event | undefined
        try {
          e = normalize(JSON.parse(line))
        } catch {
          continue
        }
        if (!e) continue
        const hash = key(e)
        if (s.run('INSERT OR IGNORE INTO receipts VALUES(?,?)', hash, e.time).changes) {
          accept(e)
          count++
        }
      }
      offset += start || (n === 1024 * 1024 ? n : 0)
      s.run('INSERT OR REPLACE INTO cursors VALUES(?,?,?)', id, offset, tail())
      return count
    })
  } finally {
    fs.closeSync(fd)
  }
}
