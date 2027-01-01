import { dialogs as displayDialogs } from './i18n'
import { activity } from './roleMonitor'
import { defaults, Profiles, roles, Role, freezeProfiles } from './agentProfiles'
import { parseProfiles, summary, editRole, capabilities } from './agentSettings'
import { workOrders } from './agentRouting'
import * as v from 'vscode'
import { profileChoices } from './agentSettings'
import { onLanguageChange } from './i18n/locale'
import { dialogs, bindLocale, localeScript, tr } from './i18n'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Item, Store, transaction } from './store'
import { executable, trusted } from './observe'
import { plan, active } from './tasks'
import { approvedSteps } from './planScope'
import { setting } from './studio'
import { git } from './git'
import * as o from './orchestrator'
import { Engine } from './orchestratorEngine'

const providers: o.Provider[] = ['Codex', 'Claude Code']
async function chooseLabel(items: string[], options: v.QuickPickOptions) {
  const selected = await v.window.showQuickPick(items.map(id=>({label:tr(id), id})),options)
  return selected?.id
}
const confirm = async (title: string, detail: string, label: string) =>
  (await dialogs(v.window).showWarningMessage(title, { modal: true, detail: tr(detail) }, label)) === label

async function configure(engine: Engine, item: Item, policy: o.Policy, storage: v.Memento) {
  if (!o.policies.includes(policy)) throw Error('Select an execution policy.')
  if (!existsSync(join(engine.root, '.git')))
    throw Error(tr('Open the root folder of a Git repository with an initial commit.'))
  const choices = o.scripts(engine.root)
  if (!o.approvedChecks(choices, choices))
    throw Error(tr('Add an npm test script or a Node.js test file such as tests/example.test.cjs.'))
  const rows = plan(engine.s, item.project)
  const scope = await chooseLabel(['Task', 'Sprint', 'Selected sprints', 'Project'], {
    title: tr('Select the work scope'),
  })
  if (!scope) return
  let ids = [item.project]
  if (scope !== 'Project') {
    const options = rows
      .filter(
        (i) => i.kind === (scope === 'Task' ? 'task' : 'sprint') && o.select(rows, [i.id]).length,
      )
      .map((i) => ({
        label: i.title,
        description: rows.find((r) => r.id === i.parent)?.title,
        id: i.id,
        picked: i.id === item.id || i.id === item.parent,
      }))
    if (!options.length) throw Error('Add a task to the plan first.')
    options.sort((a, b) => Number(b.picked) - Number(a.picked))
    if (scope === 'Selected sprints') {
      const selected = await v.window.showQuickPick(options, {
        canPickMany: true,
        title: tr('Select sprints'),
      })
      if (!selected?.length) return
      ids = selected.map((x) => x.id)
    } else {
      const choice = await v.window.showQuickPick(options, {
        title: tr('Select a ' + scope.toLowerCase()),
      })
      if (!choice) return
      ids = [choice.id]
    }
  }
  const jobs = o.select(rows, ids)
  if (!jobs.length) throw Error('No open tasks in this scope.')
  const missing = jobs.find((j) => !approvedSteps(engine.s.get(item.project, j.id)))
  if (missing) throw Error('Complete the task requirements first. ' + missing.title)
  const strategy = await chooseLabel(
    ['Automatic by task risk', 'Specialist profiles', 'Superpowers', 'Shared settings'],
    {
      title: tr('Select how to assign tasks'),
    },
  )
  if (!strategy) return
  const base = storage.get<Profiles>('agentProfiles') ?? defaults()
  const profiles =
    strategy !== 'Shared settings'
      ? freezeProfiles(base, storage.get<Profiles>('agentProfiles.' + item.project) ?? base)
      : undefined
  const x = o.session(item.project, jobs, policy, profiles)
  x.autoReview = strategy === 'Automatic by task risk'
  x.superpowers = strategy === 'Superpowers'
  if (profiles) {
    x.provider = profiles.roles.backend.provider
    x.reviewer = profiles.roles.reviewer.provider
  } else {
    const provider = await v.window.showQuickPick(providers, { title: tr('Select the developer') })
    if (provider !== 'Codex' && provider !== 'Claude Code') return
    const reviewer = await v.window.showQuickPick(providers, {
      title: tr('Select the independent reviewer'),
    })
    if (reviewer !== 'Codex' && reviewer !== 'Claude Code') return
    x.provider = provider
    x.reviewer = reviewer
  }
  const checks = await v.window.showQuickPick(
    choices.map((label) => ({ label, picked: !label.includes(':') })),
    { canPickMany: true, title: tr('Select the checks. Include a test.') },
  )
  if (!checks) return
  x.commands = checks.map((c) => c.label)
  if (!o.approvedChecks(x.commands, choices)) throw Error('Select at least one test script.')
  if (existsSync(join(engine.root, 'package-lock.json'))) {
    const install = await chooseLabel(
      ['Install locked dependencies', 'Skip installation'],
      {
        title: tr('Prepare each worktree'),
        placeHolder: 'npm ci --ignore-scripts --no-audit --no-fund',
      },
    )
    if (!install) return
    x.install = install.startsWith('Install')
  }
  const limit = await v.window.showQuickPick(['1', '2', '4'], { title: tr('Maximum concurrent tasks') })
  if (!limit) return
  x.limit = Number(limit)
  const budget = await v.window.showInputBox({
    title: tr('Token budget for this run'),
    prompt: tr('Enter 0 for no limit. Active requests can exceed the limit.'),
    value: '0',
    validateInput: (v) => (/^\d{1,10}$/.test(v) ? undefined : 'Enter a whole number.'),
  })
  if (budget === undefined) return
  x.budget = Number(budget)
  const minutes = await v.window.showInputBox({
    title: tr('Time limit per task in minutes'),
    value: '30',
    validateInput: (v) =>
      /^\d+$/.test(v) && +v > 0 && +v <= 1440 ? undefined : 'Enter 1 to 1440 minutes.',
  })
  if (!minutes) return
  x.minutes = Number(minutes)
  if (policy !== 'Supervised') {
    const option = await chooseLabel(
      [
        'Review each task manually',
        'Accept and merge verified ' +
          (policy === 'Assisted' ? 'low-risk' : 'low-risk and normal-risk') +
          ' tasks',
      ],
      { title: tr('Select the acceptance rule for this run') },
    )
    if (!option) return
    x.automatic = option.startsWith('Accept')
  }
  const detail = [
    strategy +
      ' · ' +
      policy +
      ' · ' +
      jobs.length +
      (jobs.length === 1 ? ' task · ' : ' tasks · ') +
      limit +
      (limit === '1' ? ' worker' : ' workers'),
    profiles ? summary(profiles) : x.provider + ' → ' + x.reviewer,
    x.commands.map(o.testCommand).join(', '),
    x.install ? 'Install locked dependencies in each worktree.' : 'Skip dependency installation.',
    'The agents can edit files in separate worktrees. Plan Manager creates local branches and commits.',
    x.automatic
      ? 'Accept eligible tasks and update the local target branch.'
      : 'Wait for manual acceptance and merge.',
    'No push or deployment.',
    ...jobs.slice(0, 8).map((j) =>
      profiles
        ? j.title +
          ' · ' +
          workOrders(engine.s, engine.s.get(item.project, j.id), profiles)
            .map((w) => w.reason)
            .join(' / ')
        : j.title,
    ),
    jobs.length > 8 ? '…' : '',
  ].join('\n')
  if (await confirm('Start this run?', detail, 'Start')) {
    trusted()
    await engine.begin(x)
  }
}

export class Monitor {
  private panels = new Map<string, v.WebviewPanel>()
  private engines = new Map<string, Engine>()
  private configuring = new Set<string>()
  private snapshots = new Map<string, () => void>()
  private timers = new Map<string, NodeJS.Timeout>()
  private content = new Map<string, string>()
  private scheme = v.workspace.registerTextDocumentContentProvider('pm-orchestrator', {
    provideTextDocumentContent: (u) => this.content.get(u.toString()) ?? '',
  })
  constructor(
    private ctx: v.ExtensionContext,
    private refresh: (p: string) => void,
  ) {}
  dispose() {
    for (const e of this.engines.values()) e.dispose()
    for (const timer of this.timers.values()) clearTimeout(timer)
    for (const panel of this.panels.values()) panel.dispose()
    this.scheme.dispose()
  }
  private changed(p: string) {
    if (this.timers.has(p)) return
    this.timers.set(
      p,
      setTimeout(() => {
        this.timers.delete(p)
        this.refresh(p)
        this.snapshots.get(p)?.()
      }, 100),
    )
  }
  private async diff(root: string, j: o.Job, file: string) {
    if (!o.verifiedPath(j, file) || !j.base || !j.commit)
      throw Error('Wait for a verified file revision.')
    const read = async (rev: string) => {
      const uri = v.Uri.parse('pm-orchestrator:/' + randomUUID() + '/' + encodeURIComponent(file))
      const spec = rev + ':' + file
      const text = await git(root, 'show', spec).catch(async (e) => {
        if (await git(root, 'ls-tree', rev, '--', file)) throw e
        return ''
      })
      this.content.set(uri.toString(), text)
      return uri
    }
    await v.commands.executeCommand(
      'vscode.diff',
      await read(j.base),
      await read(j.commit),
      file + ' · Task changes',
    )
  }
  private async profiles(e: Engine, project: string) {
    const storage = this.ctx.globalState,
      key = 'agentProfiles.' + project
    const base = storage.get<Profiles>('agentProfiles') ?? defaults()
    const stored = storage.get<Profiles>(key)
    const current = stored ? freezeProfiles(base, stored) : freezeProfiles(base)
    const pick = async (title: string, choices: string[]) => {
      const selected = await v.window.showQuickPick(profileChoices(title, choices, tr), {
        title: title.split(' · ').map(key=>tr(key)).join(' · '),
      })
      return selected?.id
    }
    const action = await pick('Agent profiles · ' + (stored ? 'Project limits' : 'User defaults'), [
      'Edit user defaults',
      'Limit this project',
      'Preview assignments',
      'Import user defaults',
      'Export profiles',
      'Reset project limits',
    ])
    if (!action) return
    if (action === 'Preview assignments') {
      const tasks = plan(e.s, project).filter(
        (i) => i.kind === 'task' && i.status !== 'done' && !i.archived,
      )
      const lines = tasks.map((i) => {
        try {
          return (
            i.title +
            ' · ' +
            workOrders(e.s, i, current)
              .map((w) => w.reason)
              .join(' / ')
          )
        } catch {
          return i.title + ' · Check the file rules and required skills.'
        }
      })
      await displayDialogs(v.window).showInformationMessage('Preview assignments', {
        modal: true,
        detail: summary(current) + '\n\n' + (lines.join('\n') || 'No pending tasks.'),
      })
      return
    }
    if (action === 'Export profiles') {
      const uri = await v.window.showSaveDialog({ filters: { JSON: ['json'] } })
      if (uri)
        await v.workspace.fs.writeFile(
          uri,
          Buffer.from(JSON.stringify(parseProfiles(JSON.stringify(current)), null, 2)),
        )
      return
    }
    if (action === 'Reset project limits') {
      if (await confirm('Reset project limits?', summary(base), 'Reset'))
        await storage.update(key, undefined)
      return
    }
    const local = action === 'Limit this project'
    let next: Profiles | undefined
    if (action === 'Import user defaults') {
      const files = await v.window.showOpenDialog({
        canSelectMany: false,
        filters: { JSON: ['json'] },
      })
      if (!files?.length) return
      next = parseProfiles(Buffer.from(await v.workspace.fs.readFile(files[0])).toString())
    } else {
      const role = await pick('Select the role', [...roles])
      if (!role) return
      next = await editRole(
        local ? current : base,
        role as Role,
        pick,
        (title, value) => v.window.showInputBox({ title, value }),
        (p) => capabilities(p, e.host.bin(p.provider), e.root),
      )
    }
    if (!next) return
    if (local) freezeProfiles(base, next)
    else if (stored) freezeProfiles(next, stored)
    if (await confirm('Save the profiles for future runs?', summary(next), 'Save')) {
      trusted()
      await storage.update(local ? key : 'agentProfiles', next)
    }
  }
  private async handle(e: Engine, item: Item, m: any) {
    trusted()
    const x = e.x,
      s = e.s,
      p = item.project
    if (m?.action === 'profiles' && m.run === x?.id) {
      if (this.configuring.has(p)) return
      this.configuring.add(p)
      try {
        await this.profiles(e, p)
      } finally {
        this.configuring.delete(p)
      }
      return
    }
    if (!o.valid(x, m)) return
    if (m.action === 'start') {
      if (this.configuring.has(p) || e.running) return
      this.configuring.add(p)
      try {
        await configure(e, item, m.policy, this.ctx.globalState)
      } finally {
        this.configuring.delete(p)
      }
      return
    }
    if (!x) return
    if (m.action === 'pause') return e.pause()
    if (m.action === 'resume') return e.resume()
    if (m.action === 'stop') {
      if (
        (await confirm('Stop the run?', 'Keep the task branches and the test results.', 'Stop')) &&
        e.x === x &&
        o.valid(x, m)
      )
        e.stop()
      return
    }
    const j = x.jobs.find((j) => j.id === m.id)
    if (!j) return
    const i = s.get(p, j.id)
    if (m.action === 'details') return v.commands.executeCommand('pm.details', i)
    if (m.action === 'diff') return this.diff(e.root, j, m.file)
    if (m.action === 'accept' && i.status === 'review') {
      if (
        await confirm(
          'Review the task evidence.',
          [i.title, j.review, ...(j.proof || []), j.commit].join('\n'),
          'Continue',
        )
      )
        await v.commands.executeCommand('pm.complete', i)
    }
    if (m.action === 'merge' && i.status === 'done') await v.commands.executeCommand('pm.merge', i)
    if (m.action === 'retry' && ['failed', 'blocked', 'cancelled'].includes(i.status)) {
      if (e.running || x.phase !== 'Paused')
        throw Error('Pause the run and wait for all active tasks to stop.')
      if (
        !(await confirm(
          'Prepare a new attempt?',
          'Keep the previous worktree. Use the current task requirements. Select Resume to start.',
          'Retry',
        ))
      )
        return
      transaction(s.db, () => {
        if (
          active(s, i) ||
          e.x !== x ||
          e.running ||
          x.phase !== 'Paused' ||
          (setting(s, i.id, 'branch') && setting(s, i.id, 'branch') !== j.branch)
        )
          throw Error('Check the current task and branch.')
        if (j.cwd) o.event(x, 'Keep the previous worktree at ' + j.cwd, j)
        for (const key of ['branch', 'path', 'merged', 'reviewBase', 'reviewTarget', 'reviewed'])
          s.run('DELETE FROM preferences WHERE item=? AND name=?', i.id, key)
        const next = s.edit(i, { status: 'pending' })
        Object.assign(j, {
          status: 'pending',
          version: next.version,
          run: undefined,
          started: undefined,
          ended: undefined,
          base: undefined,
          branch: undefined,
          cwd: undefined,
          commit: undefined,
          review: undefined,
          attempts: 0,
          recovery: undefined,
          summary: undefined,
          assignments: undefined,
          error: undefined,
          proof: undefined,
          files: [],
          checks: [],
        })
        o.save(s, x)
      })
    }
    e.sync()
    this.changed(p)
  }
  open(i: Item, s: Store) {
    trusted()
    const p = i.project,
      media = v.Uri.joinPath(this.ctx.extensionUri, 'media')
    return o.panelFor(this.panels, p, () => {
      const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', p)[0].root
      const allow = () =>
        v.workspace.isTrusted &&
        !!v.workspace.workspaceFolders?.some(
          (f) => f.uri.scheme === 'file' && s.project(f.uri.fsPath, f.name).id === p,
        )
      const engine =
        this.engines.get(p) ??
        new Engine(
          s,
          root,
          {
            dir: join(this.ctx.globalStorageUri.fsPath, 'worktrees', p),
            allow,
            bin: (provider) => executable(provider === 'Codex' ? 'codex' : 'claude'),
            notify: () => this.changed(p),
          },
          o.acquire(s, p),
        )
      this.engines.set(p, engine)
      const title = s.get(p, p).title
      const panel = v.window.createWebviewPanel(
        'pm.orchestrator',
        tr('Orchestrator') + ' · ' + title,
        v.ViewColumn.Active,
        { enableScripts: true, localResourceRoots: [media], retainContextWhenHidden: true },
      )
      const w = panel.webview,
        uri = (f: string) => w.asWebviewUri(v.Uri.joinPath(media, f)),
        nonce = randomUUID()
      let last = '',
        lastLive = ''
      const deliver = (value: unknown) => {
        const reset = () => {
          last = ''
          lastLive = ''
        }
        void Promise.resolve(w.postMessage(value)).then((ok) => {
          if (ok === false) reset()
        }, reset)
      }
      const send = () => {
        if (!panel.visible || !allow()) return
        engine.sync()
        const x = engine.x
        const snapshot = {
          kind: 'snapshot',
          roles: x?.profiles
            ? Object.fromEntries(x.jobs.map((j) => [j.id, activity(x, j)]))
            : undefined,
          title,
          x,
          reports: o.reports(s, p),
          edges: o.graph(s, p),
          progress: o.progress(x?.jobs || []),
          tokens: o.usage(x?.jobs || []),
          pending: x
            ? []
            : plan(s, p)
                .filter((i) => i.kind === 'sprint')
                .map((i) => i.title),
        }
        const key = JSON.stringify(snapshot)
        const live = Object.fromEntries(engine.live)
        const liveKey = JSON.stringify(live)
        if (last !== key) {
          last = key
          deliver({ ...snapshot, live })
        } else if (lastLive !== liveKey) {
          deliver({ kind: 'checks', id: x?.id, live })
        }
        lastLive = liveKey
      }
      this.snapshots.set(p, send)
      const timer = setInterval(() => {
        if (engine.running || engine.x?.phase === 'Paused') send()
      }, 1200)
      panel.onDidChangeViewState(() => {
        last = ''
        send()
      })
      const locale = bindLocale(w)
      const caption = onLanguageChange(() => { panel.title = tr('Orchestrator') + ' · ' + title })
      w.onDidReceiveMessage(async (m) => {
        try {
          if (!allow()) throw Error('Open the trusted project first.')
          if (m?.action === 'sync') {
            locale.ready()
            last = ''
            send()
            return
          }
          await this.handle(engine, i, m)
          send()
        } catch (err) {
          void displayDialogs(v.window).showErrorMessage((err as Error).message)
        }
      })
      w.html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}'"><link rel="stylesheet" href="${uri('compact.css')}"><link rel="stylesheet" href="${uri('orchestrator.css')}"></head><body><main id="app">Open the project plan.</main><script nonce="${nonce}">${localeScript()}</script><script nonce="${nonce}" src="${uri('orchestrator.js')}"></script></body></html>`
      panel.onDidDispose(() => {
        caption.dispose()
        locale.dispose()
        clearInterval(timer)
        this.snapshots.delete(p)
        this.panels.delete(p)
      })
      return panel
    })
  }
}
