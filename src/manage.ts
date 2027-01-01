import { tr as displayText } from './i18n'
import { dialogs as localizedDialogs, tr as localText } from './i18n'
import { pendingTransfer, confirmTransfer } from './ownership'
import { evidenceLinks } from './review'
import { key as criterionKey } from './store'
import { requiredChecks, verifyEvidence } from './skillEvidence'
import { recordDesign } from './designMemory'
import { compareScreens, saveBaseline } from './visualRegression'
import { registry } from './designRegistry'
import { newFiles } from './designCompliance'
import { checkEnglish } from './english'
import { claudeArgs } from './claude'
import { designFindings, inspectAudit, sources, signature, currentDesign } from './standards'
import { designMode } from './design'
import { setting, set } from './studio'
import { git, managedHead, cleanHead } from './git'

import * as v from 'vscode'
import { join } from 'node:path'
import {
  realpathSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { Store, Item, key, permitted, transaction } from './store'
import { home, trusted, executable, Register } from './observe'
import { configure } from './mcp'
import { recordImport, mode } from './workflow'
import { parsePlan, importPlan } from './import'
import { active, ready, note, criteria, dependencies, finish, plan, start } from './tasks'
export function prompt(i: Item) {
  return [i.title, 'Task ' + i.id, i.description, 'Acceptance criteria', i.criteria].join('\n')
}
export function manage(ctx: v.ExtensionContext, s: Store, register: Register, refresh: () => void) {
  register('transfer', async (item) => {
    trusted()
    const list = plan(s, item.project)
      .filter((t) => t.kind === 'task' && t.status === 'running')
      .flatMap((t) => {
        const x = pendingTransfer(s, t)
        return x ? [{ label: t.title, description: x.session, detail: x.request, t, x }] : []
      })
    if (!list.length) return localizedDialogs(v.window).showInformationMessage('No session requested a transfer.')
    const pick = await localizedDialogs(v.window).showQuickPick(list, { title: displayText('Select a transfer request') })
    if (!pick) return
    if (
      (await localizedDialogs(v.window).showWarningMessage(
        'Transfer this active task?',
        {
          modal: true,
          detail: [
            pick.label,
            pick.description,
            pick.detail,
            'The previous session will lose write access to this run.',
          ].join('\n'),
        },
        'Transfer',
      )) !== 'Transfer'
    )
      return
    trusted()
    confirmTransfer(s, pick.t, pick.x.request)
    refresh()
  })
  register('claude', async (item) => {
    trusted()
    const i = s.get(item.project, item.id)
    const folder = v.workspace.workspaceFolders?.find(
      (f) => f.uri.scheme === 'file' && key(realpathSync.native(f.uri.fsPath)) === i.project,
    )
    if (!folder || i.kind !== 'task') throw Error(localText('Select a task in an open project.'))
    const transfer = active(s, i)?.source === 'MCP' && i.status === 'running'
    if (
      mode(s, i.project) === 'Planning' ||
      (!transfer &&
        (!['pending', 'failed', 'blocked', 'cancelled'].includes(i.status) || active(s, i))) ||
      !ready(s, i.id)
    )
      throw Error(localText('The task is not ready.'))
    if (setting(s, i.id, 'path')) throw Error(localText('Claude Code cannot run in a separate worktree.'))
    const cli = executable('claude')
    const args = claudeArgs(executable('node'), ctx.asAbsolutePath('out/mcp.js'), s.path, i.id)
    const answer = await localizedDialogs(v.window).showWarningMessage(
      transfer ? 'Request a transfer to Claude Code?' : 'Run with Claude Code?',
      {
        modal: true,
        detail:
          i.title +
          '\nClaude can read the plan, change files, and run tests. CLI permissions and fees apply.',
      },
      'Run',
    )
    if (answer !== 'Run') return
    trusted()
    v.window
      .createTerminal({
        name: 'Plan Manager · Claude Code',
        cwd: folder.uri,
        shellPath: cli,
        shellArgs: args,
      })
      .show()
  })
  for (const install of [true, false])
    register(install ? 'installMcp' : 'removeMcp', async () => {
      trusted()
      const file = ctx.asAbsolutePath('out/mcp.js'),
        action = install ? 'Install' : 'Remove'
      const detail = `User configuration for plan_manager · ${file}\n${s.path}\nThe tools require an open project root.`
      if (
        (await localizedDialogs(v.window).showWarningMessage(
          'Change the Codex MCP configuration?',
          { modal: true, detail },
          action,
        )) === action
      ) {
        configure(
          executable('codex'),
          executable('node'),
          file,
          s.path,
          install,
          ctx.globalStorageUri.fsPath,
        )
        localizedDialogs(v.window).showInformationMessage('Plan Manager MCP configuration updated.')
      }
    })
  register('chat', async (i) => {
    let opened = false
    if ((await v.commands.getCommands(true)).includes('chatgpt.openSidebar')) {
      try {
        await v.commands.executeCommand('chatgpt.openSidebar')
        opened = true
      } catch {
        /* The IDE extension can be installed but unavailable in Restricted Mode. */
      }
    }
    void localizedDialogs(v.window).showInformationMessage(
        opened
          ? 'Paste the task message into the chat.'
          : 'The Codex sidebar is unavailable. You can copy the task instructions.',
        'Copy',
      )
      .then((choice) => (choice === 'Copy' ? v.env.clipboard.writeText(prompt(i)) : undefined))
    return opened
  })
  const bindings = join(home, 'plan-manager', 'bindings')
  const owner = key(s.path)
  function validBinding(i: Item) {
    return i.kind === 'task' && i.status !== 'done' && plan(s, i.project).some((x) => x.id === i.id)
  }
  // Only revoke files created by this database. Other VS Code profiles share CODEX_HOME.
  if (existsSync(bindings) && lstatSync(bindings).isDirectory()) {
    for (const name of readdirSync(bindings)) {
      if (!/^[0-9a-f]{64}\.json$/.test(name)) continue
      const file = join(bindings, name)
      try {
        if (!lstatSync(file).isFile()) continue
        const data = JSON.parse(readFileSync(file, 'utf8'))
        if (data.owner !== owner || data.binding + '.json' !== name) continue
        const item = s.all<Item>(
          'SELECT * FROM items WHERE project=? AND id=?',
          data.project,
          data.task,
        )[0]
        if (!item || !validBinding(item) || prompt(item) !== data.context)
          rmSync(file, { force: true })
      } catch {
        void localizedDialogs(v.window).showWarningMessage(
          'Cannot verify the chat link. Remove it and make a new link.',
        )
      }
    }
  }
  for (const add of [true, false])
    register(add ? 'bind' : 'unbind', async (i) => {
      trusted()
      if (i.kind !== 'task') return
      const session = await localizedDialogs(v.window).showInputBox({ prompt: displayText('Local Codex session ID') })
      if (!session?.trim()) return
      const dir = bindings,
        binding = key(i.project, session.trim()),
        path = join(dir, binding + '.json')
      if (existsSync(dir) && !lstatSync(dir).isDirectory()) throw Error(localText('Invalid link directory.'))
      if (!add) {
        rmSync(path, { force: true })
        return
      }
      if (
        (await localizedDialogs(v.window).showWarningMessage(
          'Add the task scope to new messages in this session?',
          { modal: true, detail: prompt(i) },
          'Link',
        )) !== 'Link'
      )
        return
      trusted()
      const current = s.get(i.project, i.id)
      if (!validBinding(current) || current.version !== i.version)
        throw Error(localText('The task is closed or changed.'))
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(
        path,
        JSON.stringify({ owner, binding, project: i.project, task: i.id, context: prompt(i) }),
        { mode: 0o600, flag: 'wx' },
      )
    })
  register('import', async (i) => {
    const uri = (
      await v.window.showOpenDialog({ filters: { Markdown: ['md', 'txt'] }, canSelectMany: false })
    )?.[0]
    if (!uri) return
    const phases = parsePlan(Buffer.from(await v.workspace.fs.readFile(uri)).toString())
    const preview = phases
      .map(
        (p) =>
          p.name +
          '\n' +
          p.sprints
            .map((sp) => '  ' + sp.name + '\n' + sp.tasks.map((t) => '    • ' + t).join('\n'))
            .join('\n'),
      )
      .join('\n')
    await v.window.showTextDocument(await v.workspace.openTextDocument({ content: preview }), {
      preview: true,
    })
    if (
      (await localizedDialogs(v.window).showInformationMessage(
        'Add the tasks in the preview as pending tasks?',
        { modal: true, detail: s.get(i.project, i.project).title },
        'Import',
      )) === 'Import'
    ) {
      if (!recordImport(s, i.project, 'Markdown', () => importPlan(s, i, phases), key(phases)))
        localizedDialogs(v.window).showInformationMessage('This plan is already in the project.')
      refresh()
    }
  })
  register('dependencies', async (i) => {
    if (i.kind !== 'task') return
    const ids = s.all<{ prerequisite: string }>(
      'SELECT prerequisite FROM dependencies WHERE task=?',
      i.id,
    )
    const choices = plan(s, i.project)
      .filter((p) => p.kind === 'task' && p.id !== i.id)
      .map((p) => ({
        label: p.title,
        description: p.id,
        picked: ids.some((d) => d.prerequisite === p.id),
      }))
    const selected = await localizedDialogs(v.window).showQuickPick(choices, {
      canPickMany: true,
      title: displayText('Prerequisites'),
    })
    if (selected) {
      dependencies(
        s,
        i,
        selected.map((p) => p.description),
      )
      refresh()
    }
  })
  register('complete', async (i) => {
    if (i.kind !== 'task') return
    const path = setting(s, i.id, 'path')
    if (path) trusted()
    const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    const base = path ? await cleanHead(root) : ''
    const target = path ? await git(root, 'branch', '--show-current') : ''
    const reviewed = path ? await managedHead(root, path, setting(s, i.id, 'branch')) : ''
    if (!criteria(i).length) throw Error(localText('Add acceptance criteria first.'))
    let review: { verify: () => Promise<void>; stage: () => void; accept: () => void } | undefined
    if (setting(s, i.id, 'designBrief')) {
      currentDesign(s, i)
      const run = s.all<{ id: string }>(
        'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
        i.id,
      )[0]
      if (!run) throw Error(localText('No runs.'))
      trusted()
      const system = registry(s, i.project).definition
      const mode = designMode(s, i.project)
      const prior = JSON.parse(setting(s, i.id, 'findings:' + run.id) || 'null')
      const collect = async () => {
        const dir = path || root
        let diff = '',
          extra = ''
        try {
          diff = await git(
            dir,
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            path ? base + '...' + reviewed : 'HEAD',
            '--',
            '.',
          )
          extra = await git(dir, 'ls-files', '--others', '--exclude-standard', '-z', '--', '.')
        } catch {
          if (!prior)
            throw Error(localText('Cannot verify the design scope. Check the Git diff and the project files.'))
          return prior
        }
        if (extra) diff += '\n' + newFiles(dir, extra.split('\0').filter(Boolean))
        const current = designFindings(diff, system, mode)
        if (prior) {
          current.issues.push(...prior.issues)
          current.files.push(...prior.files)
        }
        return current
      }
      const report = await collect()
      if (report.issues.length) {
        note(s, run.id, report.issues.join(' · '), 'Design check')
        throw Error(report.issues.join(' · '))
      }
      const file = await localizedDialogs(v.window).showInputBox({
        prompt: displayText('Path to the JSON design report relative to the project'),
      })
      if (!file) return
      const guides = sources(s, i.project)
      const { hash, samples, screen, skillChecks } = inspectAudit(
        path || root,
        file,
        mode,
        guides,
        system,
      )
      const comparison = compareScreens(s, i.project, screen ?? i.id, samples)
      if (mode === 'Locked' && comparison.changes.some((c) => c.result === 'Changed'))
        throw Error(localText('The screen changed in Locked mode.'))
      const lines = comparison.changes.map((c) => c.theme + ' · ' + c.width + ' px · ' + c.result)
      lines.push(
        ...skillChecks.map(
          (c) =>
            c.name +
            ' · ' +
            c.element +
            ' · ' +
            c.theme +
            ' · ' +
            c.width +
            ' px · ' +
            c.check +
            ' · ' +
            c.value,
        ),
      )
      const choice = await localizedDialogs(v.window).showWarningMessage(
        'Accept all nine images and the changes?',
        {
          modal: true,
          detail: [screen ?? i.title, ...lines, file, hash, ...report.files].join('\n'),
        },
        'Accept',
        'Reject',
      )
      if (choice === 'Reject') {
        const reason = await localizedDialogs(v.window).showInputBox({ prompt: displayText('Reason for rejection') })
        if (reason?.trim()) {
          currentDesign(s, i)
          transaction(s.db, () => {
            recordDesign(s, i, run.id, screen ?? i.id, 'rejected', reason)
            set(s, i.id, 'visual:' + run.id, '')
          })
          refresh()
        }
        return
      }
      if (choice !== 'Accept') return
      const reason = await localizedDialogs(v.window).showInputBox({
        prompt: displayText('Reason for design acceptance'),
        placeHolder: displayText('Give the result that supports this decision.'),
      })
      if (!reason?.trim()) return
      review = {
        verify: async () => {
          currentDesign(s, i)
          if (report.hash !== (await collect()).hash) throw Error(localText('The design scope changed.'))
          if (hash !== inspectAudit(path || root, file, mode, guides, system).hash)
            throw Error(localText('The report changed.'))
        },
        stage: () => {
          const latest = s.all<{ id: string }>(
            'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
            i.id,
          )[0]
          if (latest?.id !== run.id) throw Error(localText('The run changed. Review the task again.'))
          set(s, i.id, 'visual:' + run.id, signature(s, i))
          set(
            s,
            i.id,
            'audit:' + run.id,
            JSON.stringify({ file, hash, skillChecks, changes: comparison.changes }),
          )
        },
        accept: () => {
          saveBaseline(s, i.project, comparison)
          recordDesign(s, i, run.id, screen ?? i.id, 'accepted', reason)
        },
      }
    }
    const checks = s.all<{ name: string; duration: number }>(
      'SELECT name,duration FROM checks WHERE passed=1 AND run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)',
      i.id,
    )

    const attempt = s.all<{ id: string }>(
      'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
      i.id,
    )[0]
    const links = attempt ? evidenceLinks(s, i, attempt.id) : []
    const draft = links.length
      ? ''
      : checks.map((c) => c.name + ' passed · ' + c.duration + ' ms').join(' · ')
    const extra: unknown[] = []
    if (attempt && !setting(s, i.id, 'skillResults:' + attempt.id)) {
      for (const c of requiredChecks(s, i.id, attempt.id)) {
        const result = await localizedDialogs(v.window).showInputBox({ prompt: c.id + ' · ' + c.check })
        if (!result) return
        extra.push({ ...c, run: attempt.id, status: 'passed', result })
      }
    }
    const evidence: string[] = []
    for (const prompt of criteria(i)) {
      const text = await localizedDialogs(v.window).showInputBox({
        prompt,
        value:
          links.find((x) => x.criterion === criterionKey(i.id, prompt) && x.origin === 'Local')
            ?.state === 'Locally verified'
            ? links
                .filter(
                  (x) =>
                    x.criterion === criterionKey(i.id, prompt) && x.state === 'Locally verified',
                )
                .map((x) => x.command + ' passed · ' + x.duration + ' ms')
                .join(' · ')
            : draft,
        placeHolder: displayText('Verification evidence'),
      })
      if (text === undefined) return
      checkEnglish(text, 'verification evidence')
      evidence.push(text)
    }
    if (path && ((await cleanHead(path)) !== reviewed || (await cleanHead(root)) !== base))
      throw Error(localText('The task branch changed during the review.'))
    const isMcp = s.all(
      "SELECT 1 FROM runs WHERE task=? AND source='MCP' AND id=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)",
      i.id,
      i.id,
    ).length
    if (isMcp) {
      if (i.status !== 'review') throw Error(localText('Wait for MCP to submit the review.'))
      if (
        (await localizedDialogs(v.window).showWarningMessage(
          'Accept the task and its evidence?',
          { modal: true, detail: [i.title, ...evidence].join('\n') },
          'Accept',
        )) !== 'Accept'
      )
        return
    }
    await review?.verify()
    transaction(s.db, () => {
      if (extra.length) verifyEvidence(s, i.id, attempt.id, JSON.stringify({ skills: extra }))
      review?.stage()
      const accept = () => finish(s, i, 'done', evidence)
      const result = isMcp ? permitted(s, i.id, 'accept', accept) : accept()
      if (result.status === 'done') review?.accept()
    })
    if (reviewed && s.get(i.project, i.id).status === 'done') {
      set(s, i.id, 'reviewTarget', target)
      const latest = s.all<{ id: string }>(
        'SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1',
        i.id,
      )[0]
      note(s, latest.id, reviewed + ' → ' + target + ' ' + base, 'Git acceptance')
      set(s, i.id, 'reviewBase', base)
      set(s, i.id, 'reviewed', reviewed)
    }
    refresh()
  })
  register('start', (i) => {
    start(s, i, 'Local')
    refresh()
  })
}
