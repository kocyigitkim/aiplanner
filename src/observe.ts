import { regional } from './i18n/locale'
import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { verifiedBuild } from './buildIdentity'
import * as v from 'vscode'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { release, homedir } from 'node:os'
import { join, delimiter, isAbsolute } from 'node:path'
import { existsSync, watch, FSWatcher } from 'node:fs'
import { activityLabel, Store, Item, statuses } from './store'
import { preview, events, readLog } from './hooks'
import { ingest, assign, importSteps, Step } from './activity'
import { Server } from './server'
import { connections, versionNumber } from './diagnostics'

export const home = process.env.CODEX_HOME || join(homedir(), '.codex')
export function executable(name: string) {
  // Use the IDE's CLI and model catalog together when both are available.
  if (name === 'codex' && process.platform === 'darwin' && process.arch === 'arm64') {
    const base = v.extensions.getExtension('openai.chatgpt')?.extensionPath
    const file = base && join(base, 'bin', 'macos-aarch64', 'codex')
    if (file && existsSync(file)) return file
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const file = join(dir, name)
    if (existsSync(file)) return file
  }
  if (name === 'claude') {
    const file = join(
      homedir(),
      '.local',
      'bin',
      process.platform === 'win32' ? 'claude.exe' : 'claude',
    )
    if (existsSync(file)) return file
  }
  throw Error(name + ' not found in PATH.')
}
export function trusted() {
  if (!v.workspace.isTrusted) throw Error('Open a trusted workspace.')
}
export type Register = (id: string, fn: (i: Item) => unknown) => void
const hostId = verifiedBuild()

export function observe(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  refresh: () => void,
) {
  const script = ctx.asAbsolutePath('media/capture.cjs')
  const log = join(home, 'plan-manager', 'events.jsonl')
  for (const install of [true, false])
    register(install ? 'installHooks' : 'removeHooks', async () => {
      trusted()
      const p = preview(home, script, executable('node'), install)
      const action = install ? 'Install' : 'Remove'
      const detail = [
        p.path,
        p.command,
        events.join(', '),
        'Existing entries ' + p.count,
        'This change affects all sessions that use the same CODEX_HOME. The local log contains plan text, file names, and session data. Removal keeps the log.',
      ].join('\n\n')
      if (
        (await displayDialogs(v.window).showWarningMessage(
          'Change the Codex hooks?',
          { modal: true, detail },
          action,
        )) !== action
      )
        return
      p.apply()
      displayDialogs(v.window).showInformationMessage(
        install
          ? 'Hooks installed. Check /hooks and open a new chat.'
          : 'Plan Manager entries removed.',
      )
    })
  register('diagnose', async (i) => {
    const cwd = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    const providers = connections({
      root: cwd,
      project: i.project,
      database: s.path,
      script: ctx.asAbsolutePath('out/mcp.js'),
      version: ctx.extension.packageJSON.version,
      hostId,
      command: executable,
      trusted: () => v.workspace.isTrusted,
    })
    let p: ReturnType<typeof preview> | undefined
    try {
      p = preview(home, script, executable('node'), false)
    } catch {
      // The provider checks can still run if the hook file is invalid.
    }
    const last = s.all<{ t: number }>(
      "SELECT max(coalesce(ended,started)) t FROM activity WHERE source='Hook' AND project=?",
      i.project,
    )[0].t
    const version = async (name: string) => {
      try {
        const mac = name === 'macOS'
        if (!mac && !v.workspace.isTrusted) return 'Unknown'
        return (
          versionNumber(
            (
              await promisify(execFile)(
                mac ? '/usr/bin/sw_vers' : executable(name),
                mac ? ['-productVersion'] : ['--version'],
                { timeout: 3000 },
              )
            ).stdout,
          ) ?? 'Unknown'
        )
      } catch {
        return 'Unknown'
      }
    }
    const versions = Promise.all([
      process.platform === 'darwin'
        ? version('macOS').then((x) => 'macOS ' + x)
        : process.platform + ' ' + release(),
      version('node'),
    ])
    let summary = 'The CLI check requires a trusted workspace.'
    const lines = p
      ? [
          'Hook script ' + (p.script ? 'matches' : 'missing or different'),
          'hooks.json · ' + p.count + '/' + events.length,
        ]
      : ['Check Node.js and the hook file.']
    if (v.workspace.isTrusted && !p) summary = 'Cannot read the hook configuration.'
    if (v.workspace.isTrusted && p) {
      let server: Server | undefined
      let timer: NodeJS.Timeout | undefined
      try {
        server = new Server(
          executable('codex'),
          cwd,
          () => {},
          async () => false,
          () => {},
        )
        timer = setTimeout(() => server?.close(), 8000)
        await server.init()
        const state = await server.hookStatus(p.command)
        const missing = events.filter(
          (e) => !state.events.some((name: string) => name.toLowerCase() === e.toLowerCase()),
        )
        lines.push(
          `CLI · Installed ${state.installed} · Enabled in settings ${state.enabled} · Disabled ${state.installed - state.enabled}`,
          `Trusted and ready (Active) ${state.trusted} · Not approved ${state.untrusted} · Changed ${state.modified} · Unknown ${state.unknown}`,
        )
        if (missing.length) lines.push('Missing events · ' + missing.join(', '))
        summary = !p.script
          ? 'The hook script is missing or different.'
          : missing.length || p.count !== events.length || state.installed !== events.length
            ? 'Hook entries are missing or different.'
            : state.enabled !== state.installed
              ? 'A hook is disabled.'
              : state.modified
                ? 'Check the changed hooks.'
                : state.untrusted
                  ? 'Hook approval pending.'
                  : state.unknown
                    ? 'Hook trust status unknown.'
                    : 'All Plan Manager hooks are active and trusted.'
        if (state.untrusted || state.modified)
          lines.push(
            'Check plan-manager/capture.cjs in Codex /hooks. After approval, start a new session and repeat the check.',
          )
      } catch {
        summary = 'Cannot read the Codex CLI trust status.'
      } finally {
        clearTimeout(timer)
        server?.close()
      }
    }
    const [os, node] = await versions
    lines.unshift(...(await providers))
    lines.push(
      'Last project event · ' + (last ? new Date(last).toLocaleString(regional()) : 'none'),
      [os, 'VS Code ' + v.version, 'Node ' + node].join(' · '),
    )
    await displayDialogs(v.window).showInformationMessage(summary, { modal: true, detail: lines.join('\n') })
  })
  type Row = {
    session: string
    turn: string
    tool: string
    summary: string
    t: number
    result: string
    project: string
  }
  function recent(i: Item, where: string) {
    return s.all<Row>(
      `SELECT *,coalesce(ended,started) t FROM activity WHERE (project=? OR project IS NULL) AND ${where} ORDER BY t DESC LIMIT 200`,
      i.project,
    )
  }
  register('unassigned', (i) =>
    v.window.showQuickPick(
      recent(i, 'run IS NULL').map((r) => ({
        label: r.project ? activityLabel(r.tool) : 'Unknown project · ' + activityLabel(r.tool),
        description: new Date(r.t).toLocaleString(regional()),
        detail: r.project
          ? [r.session, r.turn, r.result].filter(Boolean).join(' · ')
          : 'Unassigned',
      })),
      { title: displayText('Unassigned events') },
    ),
  )
  register('assign', async (i) => {
    const rows = recent(i, 'run IS NULL AND session IS NOT NULL AND turn IS NOT NULL').filter(
      (r) => r.project,
    )
    const choice = await v.window.showQuickPick(
      rows.map((r) => ({
        label: activityLabel(r.tool) + ' · ' + new Date(r.t).toLocaleString(regional()),
        description: r.session + ' / ' + r.turn,
        r,
      })),
      { title: displayText('Link all events in this turn to the task') },
    )
    if (choice) {
      assign(s, i, choice.r.session, choice.r.turn)
      refresh()
    }
  })
  register('steps', async (i) => {
    const rows = recent(i, "tool='update_plan' AND summary!=''").filter((r) => r.project)
    const pick = await v.window.showQuickPick(
      rows.map((r) => ({ label: new Date(r.t).toLocaleString(regional()), description: r.turn, r })),
      { title: displayText('Select a plan update') },
    )
    if (!pick) return
    const steps: Step[] = JSON.parse(pick.r.summary)
    const choices = new Map<string, string>()
    for (const p of steps) {
      const matches = s
        .list(i.project)
        .filter((t) => t.parent === i.id && t.title === p.step.trim())
      if (matches.length < 2) continue
      const selected = await v.window.showQuickPick(
        matches.map((t) => ({ label: t.title, detail: t.description, description: t.id })),
        { title: displayText('Select the matching task') },
      )
      if (!selected) return
      choices.set(p.step.trim(), selected.description)
    }
    const detail =
      'Completed steps stay in review until you add evidence.\n' +
      steps.map((p) => statuses[p.status] + ' · ' + p.step).join('\n')
    if (
      (await displayDialogs(v.window).showInformationMessage(
        i.title + ' Update the matching steps?',
        { modal: true, detail },
        'Apply',
      )) === 'Apply'
    ) {
      importSteps(s, i, steps, choices)
      refresh()
    }
  })
  let lastError = ''
  let watcher: FSWatcher | undefined, burst: NodeJS.Timeout | undefined
  function readEvents() {
    if (!v.workspace.isTrusted || !v.workspace.workspaceFolders?.length) return
    try {
      if (!watcher && existsSync(join(home, 'plan-manager'))) {
        try {
          watcher = watch(join(home, 'plan-manager'), (_event, name) => {
            // macOS can report the directory name when the log first appears.
            if ((!name || name === 'plan-manager' || name.startsWith('events.jsonl')) && !burst)
              burst = setTimeout(() => {
                burst = undefined
                readEvents()
              }, 50)
          })
          watcher.on('error', () => {
            watcher?.close()
            watcher = undefined
          })
        } catch {
          /* Polling remains available on file systems without native notifications. */
        }
      }
      const read = (path: string) => readLog(s, path, (e) => ingest(s, e))
      if (read(log + '.1') + read(log) > 0) refresh()
      lastError = ''
    } catch (error) {
      if (String(error) !== lastError) {
        lastError = String(error)
        displayDialogs(v.window).showWarningMessage(lastError)
      }
    }
  }
  const timer = setInterval(readEvents, 1200)
  readEvents()
  ctx.subscriptions.push({
    dispose: () => {
      watcher?.close()
      clearTimeout(burst)
      clearInterval(timer)
    },
  })
}
