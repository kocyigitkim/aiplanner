import { tr as displayText } from './i18n'
import { dialogs as localizedDialogs, tr as localText } from './i18n'
import { registry } from './designRegistry'
import { appServerInstructions, approvedSteps, taskEvidenceInstructions } from './planScope'
import { contextFor } from './memoryContext'
import { impactContext } from './memoryContext'
import { linkLifecycle } from './activity'
import { designFindings } from './standards'
import { designMode, taskDesign } from './design'
import { alternative, rejectedModel, plannerModel } from './model'
import { reserve, guard, setting, set } from './studio'
import { checkpoint, isolate } from './git'
import { ready } from './tasks'
import { mode, setup } from './workflow'
import * as v from 'vscode'
import { Store, Item } from './store'
import { Server, Live, record } from './server'
import { Register, executable, trusted } from './observe'
import { active, start, finish, Run, plan, note } from './tasks'
import { prompt } from './manage'
import { claimRun, queue, save, next, Queue, pause, decide, Decision } from './queue'

export function execute(
  ctx: v.ExtensionContext,
  s: Store,
  register: Register,
  refresh: () => void,
  show: (i: Item) => void,
  stream?: (i: Item, live: Live) => void,
) {
  setup(s)
  const sessions = new Map<string, Server>(),
    data = new Map<string, Live>()
  let pending = false,
    closed = false,
    playing: Item | undefined
  let timerRefresh: NodeJS.Timeout | undefined
  const stop = (sprint: Item) => {
    if (playing?.id === sprint.id) playing = undefined
    pause(s, sprint)
    if (!closed) refresh()
  }
  function connect(i: Item, run: Run, claim: ReturnType<typeof claimRun>) {
    trusted()
    const cwd =
      setting(s, i.id, 'path') ||
      s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', i.project)[0].root
    if (
      !v.workspace.workspaceFolders?.some(
        (f) => f.uri.scheme === 'file' && s.project(f.uri.fsPath, f.name).id === i.project,
      )
    )
      throw Error(localText('The project is closed.'))
    const seconds =
      v.workspace.getConfiguration?.('planManager').get<number>('approvalTimeoutSeconds', 0) ?? 0
    const live = new Live()
    live.runId = run.id
    live.setPlan(claim.steps)
    live.connecting = true
    if (data.size >= 10) data.delete(data.keys().next().value!)
    data.set(i.id, live)
    const required = approvedSteps(i)
    const server: Server = new Server(
      executable('codex'),
      cwd,
      (method, p) => {
        if (closed || !run.session || p.threadId !== run.session) return
        if (method === 'turn/started' && !run.turn) {
          run.turn = p.turn.id
          s.run('UPDATE runs SET turn=? WHERE id=?', run.turn, run.id)
          note(s, run.id, 'Turn started', 'Codex')
        }
        if (!record(s, run, live, method, p)) return
        if (method === 'turn/completed') {
          if (setting(s, i.id, 'designBrief') && live.diff) {
            const report = designFindings(
              live.diff,
              registry(s, i.project).definition,
              designMode(s, i.project),
            )
            set(s, i.id, 'findings:' + run.id, JSON.stringify(report))
            if (report.issues.length || report.review)
              note(s, run.id, [...report.issues, ...report.files].join(' · '), 'Design check')
          }
          const result =
            p.turn.status === 'interrupted'
              ? 'cancelled'
              : live.denied
                ? 'blocked'
                : p.turn.status !== 'completed' || live.failed
                  ? 'failed'
                  : 'review'
          if (active(s, i)?.id === run.id) {
            const saved = finish(s, s.get(i.project, i.id), result, [], '', {
              steps: live.plan,
              report: live.lastMessage,
            })
            if ((saved.status === 'failed' || saved.status === 'blocked') && playing) stop(playing)
          }
          sessions.delete(i.id)
          server.close()
          if (
            result === 'failed' &&
            rejectedModel(p.turn.error?.message) &&
            !playing &&
            !setting(s, i.id, 'branch')
          ) {
            const failed = s.get(i.project, i.id)
            void alternative()
              .then((next) => {
                if (next && !closed && s.get(i.project, i.id).version === failed.version)
                  return launch(failed, false, next)
              })
              .catch((e) => localizedDialogs(v.window).showErrorMessage(String(e)))
          }
          if (result !== 'review' && playing) stop(playing)
        }
        if (
          stream &&
          (method.endsWith('/delta') || method.endsWith('/outputDelta')) &&
          (live.output || live.preview || live.commands)
        ) {
          stream(i, live)
          return
        }
        if (!timerRefresh)
          timerRefresh = setTimeout(() => {
            timerRefresh = undefined
            if (!closed) refresh()
          }, 80)
      },
      async (method, p, signal) => {
        const current = () =>
          !closed &&
          !signal.aborted &&
          v.workspace.isTrusted &&
          !!run.turn &&
          p.threadId === run.session &&
          p.turnId === run.turn &&
          sessions.get(i.id) === server &&
          active(s, i)?.id === run.id
        if (!current()) return false
        const detail = [
          i.title,
          p.cwd ?? p.grantRoot ?? cwd,
          p.reason,
          p.command,
          ...(live.changes.get(p.itemId) ?? []),
          p.itemId,
          seconds > 0
            ? `${seconds} seconds to respond. The system rejects late requests.`
            : 'A decision is necessary. Close the window to reject the request.',
        ]
          .filter(Boolean)
          .join('\n')
        live.pendingApprovals++
        refresh()
        const clear = () => {
          live.pendingApprovals--
          if (!closed && sessions.get(i.id) === server) refresh()
        }
        signal.addEventListener('abort', clear, { once: true })
        try {
          const answer = await localizedDialogs(v.window).showWarningMessage(
            method.includes('fileChange') ? 'Allow the file change?' : 'Allow the command?',
            { modal: true, detail },
            'Allow once',
          )
          return answer === 'Allow once' && current()
        } finally {
          signal.removeEventListener('abort', clear)
          if (!signal.aborted) clear()
        }
      },
      () => {
        claim.release()
        live.connected = false
        live.connecting = false
        if (closed || sessions.get(i.id) !== server) return
        sessions.delete(i.id)
        if (playing) stop(playing)
        if (active(s, i)?.id === run.id)
          note(s, run.id, 'Connection lost. Check the status again.', 'Connection')
        refresh()
      },
      (reason) => {
        if (closed || sessions.get(i.id) !== server) return
        live.denied = true
        note(
          s,
          run.id,
          reason === 'timeout'
            ? 'Time expired. The system rejected the request.'
            : 'Request denied.',
          'Permission',
        )
        if (playing) stop(playing)
        refresh()
      },
      seconds * 1000,
      required
        ? (steps) => {
            const done = steps.filter((x) => x.status === 'done').length
            const prior = live.plan.filter((x) => x.status === 'done').length
            return (
              steps.length === required.length &&
              done >= prior &&
              done <= prior + (live.plan.length ? 1 : 0) &&
              steps.every(
                (x, n) =>
                  x.step === required[n] &&
                  x.status === (n < done ? 'done' : n === done ? 'running' : 'pending'),
              )
            )
          }
        : undefined,
    )
    sessions.set(i.id, server)
    return server
  }
  async function launch(i: Item, isolated = false, override?: string) {
    trusted()
    if (i.kind !== 'task' || pending || (!isolated && (sessions.size || preparing)) || active(s, i))
      throw Error(localText('A run is active or no task is selected.'))
    if (mode(s, i.project) === 'Planning') throw Error(localText('Select Development or Autopilot first.'))
    guard(s, i)
    const run = reserve(s, i, () => start(s, i, 'App Server'))
    pending = true
    let server: Server | undefined
    try {
      const claim = claimRun(s, s.get(i.project, i.id), run)
      try {
        server = connect(i, run, claim)
      } catch (error) {
        claim.release()
        throw error
      }
      show(i)
      refresh()
      await server.init()
      const model = override ?? plannerModel()
      if (model) note(s, run.id, model, 'Model')
      run.session = await server.thread(undefined, undefined, model)
      s.run('UPDATE runs SET session=? WHERE id=?', run.session, run.id)
      const title = [
        s.get(i.project, i.project).title,
        s.get(i.project, i.parent!).title.split(' — ')[0],
        i.title,
      ].join(' · ')
      void server
        .request('thread/name/set', { threadId: run.session, name: title.slice(0, 160) })
        .catch(() => {})
      const steps = approvedSteps(i)
      const turn = await server.turn(
        run.session,
        prompt(i) +
          taskDesign(s, i) +
          '\nCurrent run ID · ' +
          run.id +
          '\n' +
          appServerInstructions +
          '\n' +
          impactContext(s, i, run.id, contextFor(s, i)) +
          (setting(s, i.project, 'memory')
            ? '\nProject note · ' + setting(s, i.project, 'memory')
            : '') +
          (mode(s, i.project) === 'Autopilot'
            ? '\nRun the applicable tests after the changes. Give the results and evidence for each criterion.'
            : '') +
          (steps
            ? '\nUse update_plan with these exact step names in order. Start with the first step in_progress and the others pending. Complete one step per update. Set the next step to in_progress. Mark all steps completed only after validation passes. ' +
              JSON.stringify(steps) +
              '\nIf all checks pass, return only JSON in the final message. ' +
              taskEvidenceInstructions(i)
            : '\nFor work with multiple steps, use update_plan. Update the plan after each step.'),
      )
      run.turn = turn
      s.run('UPDATE runs SET turn=? WHERE id=?', turn, run.id)
      linkLifecycle(s, i.project, run.id, run.session, turn)
    } catch (e) {
      if (!closed && !run.session && active(s, i)?.id === run.id)
        finish(s, s.get(i.project, i.id), 'failed')
      server?.close()
      if (!closed) refresh()
      throw e
    } finally {
      pending = false
    }
  }
  let preparing = false
  register('parallel', async (sprint) => {
    trusted()
    if (
      sprint.kind !== 'sprint' ||
      playing ||
      pending ||
      sessions.size ||
      preparing ||
      mode(s, sprint.project) === 'Planning'
    )
      throw Error(localText('Select a sprint when no development session is active.'))
    const candidates = plan(s, sprint.project).filter(
      (i) =>
        i.parent === sprint.id &&
        i.status === 'pending' &&
        ready(s, i.id) &&
        !setting(s, i.id, 'path'),
    )
    const picks = await localizedDialogs(v.window).showQuickPick(
      candidates.map((i) => ({ label: i.title, i })),
      {
        canPickMany: true,
        placeHolder: displayText('Select 2 to 4 independent tasks. Each task uses a separate Codex session.'),
      },
    )
    if (!picks) return
    if (picks.length < 2 || picks.length > 4) throw Error(localText('Select 2 to 4 tasks.'))
    const root = s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', sprint.project)[0]
      .root
    if (!ctx.globalStorageUri || preparing || playing || pending || sessions.size)
      throw Error(localText('The session changed.'))
    preparing = true
    try {
      trusted()
      for (const { i } of picks) guard(s, i)
      const cp = await checkpoint(root)
      set(s, sprint.project, 'checkpoint', cp.ref)
      for (const { i } of picks) {
        if (closed || playing || pending || s.get(i.project, i.id).version !== i.version)
          throw Error(localText('The task or queue changed.'))
        const branch = await isolate(root, ctx.globalStorageUri.fsPath, i.id, cp.head)
        set(s, i.id, 'path', branch.path)
        set(s, i.id, 'branch', branch.branch)
        await launch(i, true)
      }
    } finally {
      preparing = false
      refresh()
    }
  })
  register('develop', launch)
  register('repair', async (i) => {
    if (i.status !== 'failed') throw Error(localText('Select a failed task.'))
    const failed = s.all<{ name: string }>(
      'SELECT name FROM checks WHERE passed=0 AND run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1)',
      i.id,
    )
    const errors = s.all<{ tool: string; exitCode: number }>(
      'SELECT tool,exitCode FROM activity WHERE run=(SELECT id FROM runs WHERE task=? ORDER BY started DESC,rowid DESC LIMIT 1) AND exitCode!=0 ORDER BY started DESC LIMIT 5',
      i.id,
    )
    await launch({
      ...i,
      description:
        i.description +
        '\nExamine the last error. Correct it and repeat the applicable tests. Failed tests ' +
        JSON.stringify(failed.map((c) => c.name)) +
        '\nPrevious tool results ' +
        JSON.stringify(errors),
    })
  })
  async function reconnect(i: Item) {
    trusted()
    const run = active(s, i)
    if (
      pending ||
      playing ||
      preparing ||
      run?.source !== 'App Server' ||
      !run.session ||
      sessions.size
    )
      throw Error(localText('Select a disconnected run.'))
    const claim = claimRun(s, i, run)
    let server: Server | undefined
    try {
      server = connect(i, run, claim)
      refresh()
      await server.init()
      const { thread } = await server.read(run.session)
      if (closed || sessions.get(i.id) !== server || thread.id !== run.session)
        throw Error(localText('The session changed. Check the current run.'))
      trusted()
      claim.check()
      const turn = run.turn
        ? thread.turns.find((x: any) => x.id === run.turn)
        : thread.turns.length === 1
          ? thread.turns[0]
          : undefined
      if (!turn) throw Error(localText('Cannot verify the turn. The system did not restart it.'))
      if (!run.turn) {
        run.turn = turn.id
        s.run('UPDATE runs SET turn=? WHERE id=?', run.turn, run.id)
      }
      const live = data.get(i.id)!
      for (const item of turn.items ?? [])
        record(s, run, live, item.status === 'inProgress' ? 'item/started' : 'item/completed', {
          threadId: run.session,
          turnId: run.turn,
          item,
        })
      // A partial thread response must not hide confirmed steps.
      const completed = (plan: Live['plan']) => plan.filter((step) => step.status === 'done').length
      if (
        claim.steps.length &&
        (!live.plan.length || completed(live.plan) < completed(claim.steps))
      )
        live.setPlan(claim.steps)
      live.connecting = false
      if (turn.status === 'inProgress') {
        await server.thread(run.session, turn.id)
        live.connected = sessions.get(i.id) === server
      } else {
        finish(
          s,
          i,
          turn.status === 'completed'
            ? live.denied
              ? 'blocked'
              : live.failed
                ? 'failed'
                : 'review'
            : turn.status === 'interrupted'
              ? 'cancelled'
              : 'failed',
          [],
          '',
          { steps: live.plan, report: live.lastMessage },
        )
        sessions.delete(i.id)
        server.close()
      }
      refresh()
    } catch (e) {
      if (server) server.close()
      else claim.release()
      throw e
    }
  }
  register('reconnect', reconnect)
  for (const steer of [true, false])
    register(steer ? 'steer' : 'interrupt', async (i) => {
      trusted()
      const run = active(s, i),
        server = sessions.get(i.id)
      if (!run?.turn || !run.session || !server) throw Error(localText('No active turn.'))
      if (!steer) return server.interrupt(run.session, run.turn)
      const text = await localizedDialogs(v.window).showInputBox({ prompt: displayText('Send instructions to the active turn') })
      if (text) await server.steer(run.session, run.turn, text)
    })
  register('queue', async (i) => {
    trusted()
    if (preparing || i.kind !== 'sprint' || playing || pending || sessions.size)
      throw Error(localText('Select a sprint and pause the current queue.'))
    const scope = plan(s, i.project).filter((t) => t.parent === i.id && t.status !== 'done')
    if (!scope.length) return
    if (
      (await localizedDialogs(v.window).showWarningMessage(
        'Run the sprint in sequence?',
        { modal: true, detail: scope.map((t) => t.title).join('\n') },
        'Start',
      )) !== 'Start'
    )
      return
    if (playing || pending || sessions.size) throw Error(localText('Another run started.'))
    if (mode(s, i.project) === 'Planning')
      throw Error(localText('You cannot start a sprint in Planning mode.'))
    save(s, { sprint: i.id, state: 'running', tasks: scope.map((t) => t.id) })
    playing = i
    refresh()
  })
  register('pause', stop)
  register('resume', async (i) => {
    trusted()
    let q = queue(s, i)
    if (!q || ['cancelled', 'done'].includes(q.state) || playing || sessions.size || pending)
      throw Error(localText('Select a paused queue.'))
    if (q.state === 'running') {
      pause(s, i)
      q.state = 'paused'
    }
    const tasks = q.tasks.map((id) => s.get(i.project, id))
    if (tasks.some((t) => t.parent !== i.id || t.archived)) throw Error(localText('The queue scope changed.'))
    const open = tasks.filter((t) => active(s, t))
    if (open.length) {
      if (open.length !== 1 || active(s, open[0])?.source !== 'App Server')
        throw Error(localText('Check the active provider session before you resume the queue.'))
      // Restore the existing run only. Keep the queue paused for review.
      return reconnect(open[0])
    }
    if (tasks.some((t) => t.status === 'review'))
      throw Error(localText('Review the task before you resume the queue.'))
    const failed = tasks.find((t) => ['failed', 'blocked', 'cancelled'].includes(t.status))
    if (failed) {
      const choice = await localizedDialogs(v.window).showQuickPick(['Try again', 'Skip', 'Cancel queue'], {
        title: failed.title,
      })
      if (!choice) return
      q = decide(s, i, failed, choice as Decision)
      refresh()
      if (q.state === 'cancelled') return
    }
    if (playing || sessions.size || pending) throw Error(localText('Another run started.'))
    q.state = 'running'
    save(s, q)
    playing = i
    refresh()
  })
  const timer = setInterval(async () => {
    const i = playing
    if (!i || pending || sessions.size) return
    try {
      const q: Queue | undefined = queue(s, i)
      if (!q || q.state !== 'running') {
        playing = undefined
        refresh()
        return
      }
      const task = next(s, i, q)
      if (task) await launch(task)
      else {
        playing = undefined
        refresh()
        localizedDialogs(v.window).showInformationMessage(
          queue(s, i)?.state === 'done'
            ? 'Queue complete.'
            : 'Queue paused. Check the evidence and prerequisites before you resume.',
        )
      }
    } catch (e) {
      if (!closed) {
        stop(i)
        localizedDialogs(v.window).showErrorMessage(String(e))
      }
    }
  }, 1500)
  ctx.subscriptions.push({
    dispose: () => {
      closed = true
      if (playing) pause(s, playing)
      clearInterval(timer)
      clearTimeout(timerRefresh)
      for (const server of sessions.values()) server.close()
    },
  })
  return data
}
