'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const hash = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')
function parse(x) {
  try {
    return JSON.parse(x)
  } catch {
    return x
  }
}
function capture() {
  const e = JSON.parse(fs.readFileSync(0, 'utf8'))
  const event = e.hook_event_name,
    tool = e.tool_name
  const row = {
    time: new Date().toISOString(),
    event,
    tool,
    session: e.session_id,
    turn: e.turn_id,
    id: e.tool_use_id,
    agent: e.agent_id,
    roots: [],
  }
  if (typeof e.cwd === 'string' && path.isAbsolute(e.cwd)) {
    let dir = fs.realpathSync.native(e.cwd)
    while (dir !== path.dirname(dir)) {
      row.roots.push(hash(dir))
      if (fs.existsSync(path.join(dir, '.git'))) break
      dir = path.dirname(dir)
    }
  }
  if (event === 'UserPromptSubmit' && row.session) {
    for (const root of row.roots) {
      const file = path.join(__dirname, 'bindings', hash(root, row.session) + '.json')
      if (!fs.existsSync(file)) continue
      const { context } = JSON.parse(fs.readFileSync(file, 'utf8'))
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: context } }),
      )
      break
    }
  }
  const x = parse(e.tool_input) ?? {},
    r = parse(e.tool_response)
  row.inputKeys = typeof x === 'object' ? Object.keys(x) : typeof x
  row.responseKeys = r && typeof r === 'object' ? Object.keys(r) : typeof r
  if (tool === 'update_plan' && Array.isArray(x.plan))
    row.plan = x.plan
      .slice(0, 300)
      .map((p) => ({ step: String(p.step).slice(0, 500), status: p.status }))
  if (['apply_patch', 'Write', 'Edit'].includes(tool)) {
    const patch = String(typeof x === 'string' ? x : (x.patch ?? x.input ?? x.diff ?? ''))
    row.files = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(
      (m) => m[1],
    )
    if (!row.files.length && typeof (x.file_path ?? x.path) === 'string')
      row.files = [x.file_path ?? x.path]
  }
  if (typeof r?.success === 'boolean') row.success = r.success
  const code = r?.exit_code ?? r?.exitCode ?? r?.metadata?.exit_code
  if (Number.isInteger(code)) row.exitCode = code
  const log = path.join(__dirname, 'events.jsonl')
  if (fs.existsSync(log) && fs.statSync(log).size > 8388608) fs.renameSync(log, log + '.1')
  fs.appendFileSync(log, JSON.stringify(row) + '\n', { mode: 0o600 })
}
try {
  capture()
} catch {
  console.error('Plan Manager olay kaydedemedi.')
}
