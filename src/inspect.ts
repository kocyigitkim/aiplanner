import { regional } from './i18n/locale'
import { tr as displayText, dialogs as displayDialogs } from './i18n'
import { expectedFiles } from './memoryImpact'
import { managedHead } from './git'
import { setting } from './studio'
import * as v from 'vscode'
import { randomUUID } from 'node:crypto'
import { activityLabel, Store, Item } from './store'
import { Register, trusted } from './observe'
import { criteria, Run } from './tasks'
import { Live } from './server'
import { captureTest, TestLink, changes, check, clearHistory, prune, testRun } from './review'

export function inspect(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  refresh: () => void,
  live: Map<string, Live>,
  showDetails: (item: Item, runId: string) => void,
) {
  const docs = new Map<string, string>()
  ctx.subscriptions.push(
    v.workspace.registerTextDocumentContentProvider('pm-change', {
      provideTextDocumentContent: (uri) => docs.get(uri.toString()) ?? '',
    }),
    v.workspace.onDidCloseTextDocument((doc) => docs.delete(doc.uri.toString())),
  )
  async function openDiff(diff?: string) {
    if (!diff) throw Error('No changes are available or the difference exceeds 2 MB.')
    const choices = changes(diff).map((f) => ({
      label: f.file,
      description: `+${f.plus} −${f.minus}`,
      f,
    }))
    const file =
      choices.length === 1
        ? choices[0]
        : await v.window.showQuickPick(choices, { title: displayText('Changes from the Codex turn') })
    if (!file) return
    function uri(lines: string[]) {
      const name = v.Uri.from({ scheme: 'pm-change', path: '/' + randomUUID() })
      docs.set(name.toString(), lines.join('\n'))
      return name
    }
    await v.commands.executeCommand(
      'vscode.diff',
      uri(file.f.before),
      uri(file.f.after),
      file.label + ' · Changed sections',
    )
  }
  register('diff', (i) => openDiff(live.get(i.id)?.diff))
  register('history', async (i) => {
    const rows = s.all<Run & { title: string }>(
      `SELECT r.*,i.title FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? ORDER BY started DESC LIMIT 1000`,
      i.project,
    )
    const picked = await v.window.showQuickPick(
      rows.map((r) => ({
        label: r.title,
        description: new Date(r.started).toLocaleString(regional()),
        detail: r.task + ' · ' + activityLabel(r.source),
        task: r.task,
        runId: r.id,
      })),
      { title: displayText('Find a task or date'), matchOnDescription: true, matchOnDetail: true },
    )
    if (picked) showDetails(s.get(i.project, picked.task), picked.runId)
  })
  register('clearHistory', async (i) => {
    const name = s.get(i.project, i.project).title
    if (
      (await displayDialogs(v.window).showWarningMessage(
        name + ' Delete run history and evidence?',
        {
          modal: true,
          detail: displayText('The local plan, task status, and shared hook log will stay in place.'),
        },
        'Delete history',
      )) === 'Delete history'
    ) {
      clearHistory(s, i.project)
      for (const row of s.list(i.project)) live.delete(row.id)
      refresh()
    }
  })
  const pending = new Map<
    v.TaskExecution,
    { item: Item; run: Run; time: number; label: string; link?: TestLink }
  >()
  register('test', async (i) => {
    trusted()
    const run = testRun(s, i)
    if (!run) throw Error('Start a run first.')
    const tasks = (await v.tasks.fetchTasks()).filter(
      (t) =>
        t.group?.id === v.TaskGroup.Test.id &&
        typeof t.scope === 'object' &&
        t.scope.uri.scheme === 'file' &&
        s.project(t.scope.uri.fsPath, t.scope.name).id === i.project,
    )
    if (!tasks.length) throw Error('This folder has no VS Code test task.')
    const pick = await v.window.showQuickPick(
      tasks.map((task) => ({ label: task.name, description: task.source, task })),
      { title: displayText('Select a test task') },
    )
    if (!pick || testRun(s, s.get(i.project, i.id))?.id !== run.id) return
    const label = await v.window.showInputBox({
      prompt: displayText('Enter a test name. Do not include commands or secrets.'),
      value: pick.label,
    })
    if (!label?.trim()) return
    await runTest(i, run, pick.task, label)
  })
  async function runTest(i: Item, run: Run, task: v.Task, label: string) {
    trusted()
    if (
      task.group?.id !== v.TaskGroup.Test.id ||
      typeof task.scope !== 'object' ||
      task.scope.uri.scheme !== 'file' ||
      s.project(task.scope.uri.fsPath, task.scope.name).id !== i.project
    )
      throw Error('The test task belongs to a different project.')
    if (testRun(s, s.get(i.project, i.id))?.id !== run.id) throw Error('The run changed.')
    const path = setting(s, i.id, 'path')
    if (path) {
      const head = await managedHead(task.scope.uri.fsPath, path, setting(s, i.id, 'branch'))
      const e = task.execution
      if (
        !(e instanceof v.ProcessExecution) ||
        task.definition.dependsOn ||
        [e.process, ...e.args].some(
          (x) =>
            typeof x !== 'string' || x.includes('${') || x.startsWith('/') || x.includes('../'),
        ) ||
        e.options?.env
      )
        throw Error('Select a separate process test with relative arguments for the worktree.')
      task = new v.Task(
        { type: 'pm-test' },
        task.scope,
        task.name,
        'Plan Manager',
        new v.ProcessExecution(e.process, e.args, { cwd: path }),
        task.problemMatchers,
      )
      label += ' · ' + head
      if (testRun(s, s.get(i.project, i.id))?.id !== run.id) throw Error('The run changed.')
    }
    let link: TestLink | undefined
    const choices = criteria(i)
    if (choices.length) {
      const pick = await v.window.showQuickPick(
        [
          { label: 'Run without a criterion', criterion: '' },
          ...choices.map((criterion) => ({ label: criterion, criterion })),
        ],
        { title: displayText('Link the test to an acceptance criterion') },
      )
      if (!pick) return
      if (pick.criterion) {
        const input = await v.window.showInputBox({
          prompt: displayText('Enter the source and test paths. Separate project paths with commas.'),
          value: expectedFiles(i.description).join(', '),
        })
        if (!input?.trim()) return
        link = captureTest(
          s,
          i,
          run,
          pick.criterion,
          input.split(',').map((x) => x.trim()),
          'VS Code task · ' + task.name,
        )
      }
    }
    trusted()
    if (testRun(s, s.get(i.project, i.id))?.id !== run.id) throw Error('The run changed.')
    const time = Date.now()
    const exec = await v.tasks.executeTask(task)
    pending.set(exec, { item: i, run, time, label, link })
  }
  ctx.subscriptions.push(
    v.tasks.onDidEndTask((e) => {
      if (!pending.has(e.execution)) return
      setImmediate(() => {
        const p = pending.get(e.execution)
        if (!p) return
        pending.delete(e.execution)
        check(s, p.run, p.label, undefined, Date.now() - p.time, p.link)
        refresh()
      })
    }),
    v.tasks.onDidEndTaskProcess((e) => {
      const p = pending.get(e.execution)
      if (!p) return
      pending.delete(e.execution)
      check(s, p.run, p.label, e.exitCode, Date.now() - p.time, p.link)
      refresh()
      if (
        e.exitCode !== undefined &&
        e.exitCode !== 0 &&
        s.get(p.item.project, p.item.id).status === 'failed'
      ) {
        void displayDialogs(v.window).showWarningMessage(
            p.label + ' failed. Correct the error and repeat the test in a new run.',
            'Start correction',
          )
          .then((choice) => {
            if (choice && s.get(p.item.project, p.item.id).status === 'failed')
              void v.commands.executeCommand('pm.repair', p.item)
          })
      }
    }),
  )
  const timer = setInterval(
    () => prune(s, v.workspace.getConfiguration('planManager').get('unassignedLimit', 10000)),
    300000,
  )
  ctx.subscriptions.push({
    dispose: () => {
      pending.clear()
      clearInterval(timer)
    },
  })
  return openDiff
}
