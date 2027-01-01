import { modelForTask, SprintContext, reviewBundle, reviewPath } from './tokenPolicy'
import { workflow, superpowers, specification, finalReview } from './superpowers'
import { beginAttempt, endAttempt, failure, unchanged } from './roleRecovery'
import { Budget, charge } from './roleUsage'
import {
  nativeAgents,
  Reservations,
  prepareRoles,
  develop,
  gates,
  independent,
  summarizeRole,
  Call,
} from './roleScheduler'
import { isolated } from './agentIsolation'
import { redact } from './securityReview'
import { Role } from './agentProfiles'
import { boundary } from './agentIsolation'
import { workOrders } from './agentRouting'
import { freezeProfiles } from './agentProfiles'
import { forecast as captureForecast } from './memoryImpact'
import * as o from './orchestrator'
import { Item, Store, transaction } from './store'
import { git, cleanHead } from './git'
import { active, criteria, finish, note, plan, ready } from './tasks'
import { set, setting } from './studio'
import { approvedSteps, reviewResults, taskEvidenceInstructions } from './planScope'
import { mode } from './workflow'
import { saveUsage } from './usage'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { executionKey } from './planInputs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

type Host = {
  dir: string
  bin: (p: o.Provider) => string
  notify: () => void
  allow: () => boolean
  agent?: typeof o.agent
}
export class Engine {
  readonly live = new Map<string, o.LiveCheck & { stage: string }>()
  private observe(id: string, stage: string) {
    return (check?: o.LiveCheck) => {
      if (check) this.live.set(id, { ...check, stage })
      else this.live.delete(id)
      if (!this.closed) this.host.notify()
    }
  }
  private readonly sprintContext = new SprintContext()
  private budget = new Budget()
  private reservations = new Reservations()
  private workers = new Map<string, AbortController>()
  private finalCheck?: AbortController
  private busy = false
  private closed = false
  private merge = Promise.resolve()
  constructor(
    readonly s: Store,
    readonly root: string,
    readonly host: Host,
    public x?: o.Session,
  ) {}
  get running() {
    return this.busy
  }
  private publish(msg?: string, j?: o.Job) {
    if (!this.x || this.closed) return
    if (msg) o.event(this.x, msg, j)
    o.save(this.s, this.x)
    this.host.notify()
  }
  private check() {
    if (
      this.closed ||
      !this.host.allow() ||
      !this.x ||
      this.x.phase === 'Stopped' ||
      mode(this.s, this.x.project) === 'Planning'
    )
      throw Error('Execution is disabled.')
  }
  async begin(x: o.Session) {
    if (
      this.closed ||
      this.busy ||
      !x.jobs.length ||
      !o.approvedChecks(x.commands, o.scripts(this.root))
    )
      throw Error('Select pending tasks and test scripts.')
    if (
      !o.policies.includes(x.policy) ||
      ![1, 2, 4].includes(x.limit) ||
      !this.host.allow() ||
      mode(this.s, x.project) === 'Planning'
    )
      throw Error('Check the execution settings.')
    if (
      this.s.all(
        'SELECT 1 FROM runs r JOIN items i ON r.task=i.id WHERE i.project=? AND r.ended IS NULL',
        x.project,
      ).length
    )
      throw Error('Finish the current task first.')
    if (x.profiles) {
      x.profiles = freezeProfiles(x.profiles)
      for (const job of x.jobs)
        for (const order of workOrders(this.s, this.s.get(x.project, job.id), x.profiles)) {
          const guard = boundary(
            this.root,
            order.role,
            x.profiles.roles[order.role],
            order.files,
            (msg) => job.events.push(msg),
          )
          for (const file of order.files) guard.read(file)
        }
    }
    const cp = await o.recoveryPoint(this.root)
    x.checkpoint = cp.ref
    x.target = cp.target
    x.owner = process.pid
    o.transition(x, 'Running')
    o.save(this.s, x)
    this.x = x
    this.publish('Saved ' + cp.ref)
    await this.pump()
  }
  pause() {
    o.transition(this.x!, 'Paused')
    this.publish('Paused. Active tasks can finish.')
  }
  stop() {
    this.finalCheck?.abort()
    o.stop(this.x!, this.workers.values())
    this.publish('Stop requested.')
    if (!this.busy) this.end()
  }
  private end() {
    const x = this.x!
    x.ended = Date.now()
    this.publish('Run ' + x.phase.toLowerCase() + '.')
    o.archive(this.s, x)
    this.host.notify()
  }
  dispose() {
    if (!this.x || this.closed) return
    const x = this.x
    this.closed = true
    this.finalCheck?.abort()
    for (const c of this.workers.values()) c.abort()
    if (x.phase === 'Running') o.transition(x, 'Paused')
    if (!x.ended && x.owner === process.pid) {
      x.owner = 0
      o.save(this.s, x)
    }
  }
  sync() {
    const x = this.x
    if (!x || this.closed || x.ended) return
    for (const j of x.jobs) {
      if (this.workers.has(j.id)) continue
      const i = this.s.get(x.project, j.id)
      j.status = i.status
      j.integrated = !!setting(this.s, j.id, 'merged')
      if (j.status === 'done' && setting(this.s, j.id, 'branch') && !j.integrated)
        j.status = 'merge'
    }
  }
  async resume() {
    const x = this.x!
    if (this.busy) throw Error('Wait for the current tasks to stop.')
    this.check()
    this.sync()
    if ((await git(this.root, 'branch', '--show-current')) !== x.target)
      throw Error('Select the original target branch.')
    await cleanHead(this.root)
    o.resume(x)
    this.publish('Resumed.')
    await this.pump()
  }
  private async pump() {
    const x = this.x!
    this.busy = true
    try {
      while (x.phase === 'Running') {
        this.check()
        this.sync()
        if (x.jobs.every((j) => j.status === 'done')) {
          const head = await cleanHead(this.root)
          x.finalChecks = []
          this.publish('Run final project checks.')
          this.finalCheck = new AbortController()
          await o.combined(
            this.root,
            head,
            x.commands,
            this.finalCheck.signal,
            (c) => {
              x.finalChecks.push(c)
              this.publish(c.name + (c.ok ? ' passed.' : ' failed.'))
            },
            !!x.profiles,
            this.root,
            this.observe(x.id, 'Final checks'),
          )
          if (this.closed || x.phase !== 'Running') break
          o.transition(x, 'Complete')
          break
        }
        if (!o.withinBudget(x)) throw Error('Review token usage and the budget.')
        const items = plan(this.s, x.project)
        const get = (j: o.Job) => items.find((i) => i.id === j.id)
        if (
          this.s.all(
            'SELECT 1 FROM runs r JOIN items i ON r.task=i.id WHERE i.project=? AND r.ended IS NULL',
            x.project,
          ).length
        )
          throw Error('Another task is active. Review the active run.')
        const available = o.candidates(this.s, x).filter((j) => get(j))
        const batch = o.batch(x, available, (j) => o.resources(get(j)!))
        if (!batch.length) {
          this.pause()
          this.publish('Review pending decisions, approvals and prerequisites.')
          break
        }
        if ((await git(this.root, 'branch', '--show-current')) !== x.target)
          throw Error('Select the original target branch.')
        const base = await cleanHead(this.root)
        if (x.phase !== 'Running' || this.closed) break
        await Promise.all(batch.map((j) => this.work(j, get(j)!, base)))
        if (
          x.policy !== 'Autonomous' &&
          x.phase === 'Running' &&
          batch.every((j) => j.status === 'done') &&
          !x.jobs.some((j) => j.sprintId === batch[0].sprintId && j.status !== 'done') &&
          x.jobs.some((j) => j.status !== 'done')
        )
          this.pause()
      }
    } catch (e) {
      if (x.phase === 'Running') this.pause()
      this.publish((e as Error).message)
    } finally {
      this.busy = false
      if (this.closed) return
      if (['Stopped', 'Complete'].includes(x.phase)) this.end()
      else this.publish()
    }
  }
  private async work(j: o.Job, item: Item, base: string) {
    const { s, root, host } = this,
      x = this.x!,
      controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(x.minutes * 60000)])
    let release: (() => boolean) | undefined
    this.workers.set(j.id, controller)
    const update = (m: string) => this.publish(m, j)
    try {
      if (
        !approvedSteps(item) ||
        !criteria(item).length ||
        item.version !== j.version ||
        item.parent !== j.sprintId
      )
        throw Error('Review the task plan and start a new session.')
      if (setting(s, j.id, 'branch') && !setting(s, j.id, 'merged'))
        throw Error('Review the existing task branch.')
      if (x.profiles) release = this.reservations.reserve(j.id, o.resources(item))
      const run = o.dispatch(s, x, j)
      const i = s.get(x.project, j.id),
        key = executionKey(s, i)
      const valid = () => {
        this.check()
        signal.throwIfAborted()
        if (
          active(s, i)?.id !== run.id ||
          !ready(s, j.id) ||
          executionKey(s, s.get(x.project, j.id)) !== key
        )
          throw Error('The task or run changed.')
      }
      update('Create a worktree.')
      const cwd = await o.separate(root, host.dir, j, base)
      valid()
      set(s, j.id, 'branch', j.branch!)
      set(s, j.id, 'path', cwd)
      // Compare the result with the worktree that the agent will edit.
      captureForecast(s, i, run.id)
      s.run("DELETE FROM preferences WHERE item=? AND name='merged'", j.id)
      if (x.install && existsSync(join(cwd, 'package-lock.json'))) {
        update('Install locked dependencies.')
        await promisify(execFile)('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
          cwd,
          signal,
        })
      }
      const prompt =
        o.taskInput(s, i, run.id) +
        '\nApproved test commands: ' +
        x.commands.map(o.testCommand).join(', ') +
        '.'
      const manifests = () => git(cwd, 'ls-tree', 'HEAD', '--', 'package.json', 'package-lock.json')
      const originalManifest = await manifests()
      const forecast = JSON.parse(setting(s, i.id, 'forecast:' + run.id) || '{}')
      const files = o.resources(i).filter((path) => !path.startsWith('symbol:'))
      const visual =
        x.autoReview && o.boundaries(files, files, !!setting(s, i.id, 'designBrief')).human
      const route = workflow(x, o.risk(i), forecast.risk, visual)
      const { enabled } = route
      let { risk, needsSpec } = route
      if (x.profiles) update(route.message)
      const assignment = x.profiles
        ? prepareRoles(s, i, cwd, x.profiles, x.commands, update)
        : undefined
      if (assignment)
        j.assignments = assignment.work.map((w) => ({
          role: w.role,
          files: w.files,
          skills: w.skills.map((k) => k.id),
        }))
      const query = async (
        p: o.Provider,
        role: string,
        text: string,
        diff?: string,
        specialist: Role = role === 'Review' || role === 'Final review' ? 'reviewer' : 'tester',
      ) => {
        valid()
        const profile = x.profiles
          ? modelForTask(x.profiles.roles[specialist], risk, !!x.autoReview && !enabled)
          : undefined
        if (profile) {
          p = profile.provider
          role = specialist + ' · ' + role
        }
        if (!o.withinBudget(x)) throw Error('Check the token budget.')
        j.agent = p
        update(role + ' · ' + p)
        const request = {
          id: j.id,
          cwd,
          signal,
          bin: host.bin(p),
          text,
          update,
          readOnly:
            !!profile ||
            role === 'Specification review' ||
            role === 'Evidence' ||
            role === 'Correct evidence',
        }
        const q = diff ? o.reviewRequest(request, diff) : request
        if (profile && redact(q.text) !== q.text)
          throw Error('Remove sensitive data before dispatch.')
        const recovery = (j.recovery ??= {})
        if (recovery.active) throw Error('Check the interrupted request before retrying.')
        const prior = x.jobs
          .flatMap((job) => job.calls || [])
          .filter((c) => c.provider === p && c.specialist === specialist)
          .at(-1)
        const estimate = Math.max(
          prior?.tokens || 0,
          Math.ceil(Buffer.byteLength(q.text) / 3) + 2048,
        )
        const release = this.budget.reserve(x, specialist, estimate)
        const started = Date.now()
        let reply: o.Reply
        const attempt = beginAttempt(recovery, role)
        try {
          this.publish()
          reply = profile
            ? host.agent
              ? await host.agent(p, q)
              : await isolated(q, profile)
            : await (host.agent || o.agent)(p, q)
          endAttempt(recovery, attempt)
          const rows = charge(
            j,
            reply,
            p,
            role,
            Date.now() - started,
            profile ? specialist : undefined,
          )
          if (rows.length) {
            set(s, j.id, 'role-usage:' + run.id, JSON.stringify(rows))
            if (rows.length === 1) saveUsage(s, run, rows[0])
            else s.run('DELETE FROM preferences WHERE item=? AND name=?', j.id, 'usage:' + run.id)
          }
        } finally {
          if (recovery.active) {
            j.blockingRole = role
            delete recovery.active
          }
          release()
        }
        valid()
        if (profile) this.budget.check(x, specialist)
        const response = reply.text
        update(role + ' finished.')
        return { ...reply, text: response.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, '') }
      }
      const dispatch: Call = (role, stage, text) => query(x.provider, stage, text, undefined, role)
      if ((x.autoReview || enabled) && !assignment)
        throw Error('Select a specialist profile for this protected task.')
      const call = enabled ? superpowers(dispatch) : nativeAgents(dispatch)
      let writers = new Set<string>()
      let checks: string[] = []
      let corrected = false
      let fix = '',
        report = '',
        developer = '',
        tested = ''
      while (true) {
        checks = []
        delete j.blockingRole
        if (assignment) {
          const guarded: Call = async (...args) => {
            const snapshot = async () =>
              JSON.stringify([
                await git(cwd, 'status', '--porcelain', '-uall'),
                await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD'),
                assignment.work.map((w) => w.files.map((f) => w.guard.read(f))),
              ])
            const before = await snapshot()
            const answer = await call(...args)
            unchanged(before, await snapshot())
            return answer
          }
          writers = await develop(
            assignment,
            guarded,
            o.taskInput(s, i, run.id, true),
            fix,
            valid,
            this.sprintContext,
            x.id + '-' + j.sprintId,
          )
          developer = [...writers][0]
        } else {
          const result = await query(
            x.provider,
            fix ? 'Repair' : 'Development',
            o.compact(prompt, fix),
          )
          report = result.text
          developer = result.session
        }
        valid()
        if (
          (await git(cwd, 'rev-parse', 'HEAD')) !== base ||
          (await git(cwd, 'branch', '--show-current')) !== j.branch
        )
          throw Error('The agent changed the branch.')
        await git(cwd, 'add', '-N', '--', '.')
        j.files = (await git(cwd, 'diff', '--no-renames', '--name-only', '-z', 'HEAD'))
          .split('\0')
          .filter(Boolean)
        const diff = await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD')
        if (!j.files.length || !diff) throw Error('No file changes to verify.')
        const scope = o.inspectChange(s, i, j.files, diff)
        if (scope.outside.length || scope.issues.length)
          throw Error('Review the scope. ' + [...scope.outside, ...scope.issues].join(', '))
        const notes = assignment ? gates(assignment, j.files, diff) : []
        if (assignment) {
          for (const note of notes) update(note)
          checks.push('File scope', 'Readability', 'Security')
          if (
            assignment.work.some((w) => w.role === 'frontend') &&
            !x.commands.includes('test:visual')
          )
            throw Error('Run the required visual checks.')
          if (
            assignment.work.some((w) => w.role === 'database') &&
            !x.commands.includes('test:integration')
          )
            throw Error('Run the disposable database checks.')
        }
        if (scope.human && risk !== 'critical') {
          risk = 'high'
          if (!needsSpec) {
            needsSpec = true
            update('The change requires a specification review and human approval.')
          }
        }
        j.checks = []
        j.review = undefined
        let issue = ''
        for (const name of x.commands) {
          valid()
          j.agent = 'Local'
          update('Run ' + o.testCommand(name))
          if (
            (await git(cwd, 'diff', 'HEAD', '--', 'package.json', 'package-lock.json')) ||
            (await manifests()) !== originalManifest ||
            (await git(cwd, 'ls-files', '--others', '--', 'package.json', 'package-lock.json'))
          )
            throw Error('Review the test scripts before execution.')
          const c = await o.checkScript(
            cwd,
            name,
            signal,
            !!assignment,
            root,
            this.observe(j.id, 'Task tests'),
          )
          j.checks.push({ ...c, stage: 'Task' })
          update(name + (c.ok ? ' passed.' : ' failed.'))
          if (!c.ok) {
            issue = name + ': ' + c.output
            break
          }
        }
        if (
          !issue &&
          assignment &&
          x.autoReview &&
          !enabled &&
          !assignment.work.some((w) => w.skills.some((g) => g.required)) &&
          reviewPath(risk, j.files, diff, notes) !== 'full'
        ) {
          const requirements = [i.title, i.description, ...criteria(i)].join('\n')
          if (needsSpec) {
            j.blockingRole = 'Specification reviewer'
            update(
              'Specification review passed. ' +
                (await specification(call, requirements, diff, writers)),
            )
          }
          j.blockingRole = 'Independent reviewer'
          const result = await reviewBundle(
            call,
            {
              risk,
              files: j.files,
              diff,
              requirements,
              checks: j.checks,
              notes,
              evidenceFormat: o.criterionList(i) + '\n' + taskEvidenceInstructions(i),
            },
            writers,
            (raw) => reviewResults(i, raw),
            !!x.profiles?.roles.reviewer.retries,
          )
          delete j.blockingRole
          report = result.raw
          j.review = 'Passed: ' + result.reason
          for (const line of result.findings) update(line)
          checks.push('Tests', 'Independent review')
        } else if (!issue) {
          if (assignment) {
            checks.push('Tests')
            const evidence = await call(
              'tester',
              'Evidence',
              prompt +
                '\nUse these verified checks and this diff to report results. Return only the evidence JSON.\n' +
                JSON.stringify(j.checks) +
                '\n' +
                diff,
            )
            if (writers.has(evidence.session)) throw Error('Use a separate test session.')
            writers.add(evidence.session)
            report = evidence.text
          } else if (x.provider === 'Claude Code') {
            const evidence = await query(
              x.provider,
              'Evidence',
              prompt +
                '\nReview the changes. Do not edit files. The host recorded these results: ' +
                JSON.stringify(j.checks) +
                '. Return the final evidence JSON.',
            )
            report = evidence.text
          }
          const correction = !corrected && o.correctionRequest(i, report, j.checks)
          if (correction) {
            corrected = true
            const answer = await query(x.provider, 'Correct evidence', correction)
            if (assignment) {
              if (writers.has(answer.session)) throw Error('Use a separate evidence session.')
              writers.add(answer.session)
            }
            report = o.correctedReport(report, answer.text)
            if (
              (await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD')) !== diff ||
              (await git(cwd, 'ls-files', '--others', '--exclude-standard')) ||
              (await git(cwd, 'rev-parse', 'HEAD')) !== base
            )
              throw Error('The task files changed during the evidence check.')
          }
          reviewResults(i, report)
          if (needsSpec) {
            if (!assignment) writers.add(developer)
            j.blockingRole = 'Specification reviewer'
            const reason = await specification(
              assignment
                ? call
                : (_role, stage, text) => query(x.reviewer, stage, text, undefined, 'reviewer'),
              [i.title, i.description, ...criteria(i)].join('\n'),
              diff,
              writers,
            )
            update('Specification review passed. ' + reason)
            delete j.blockingRole
          }
          if (assignment) {
            for (const r of ['security', 'quality'] as const) {
              j.blockingRole = r
              const opinion = await independent(call, r, diff, {
                requirements: [i.title, i.description, ...criteria(i)].join('\n'),
                checks: j.checks,
                observations: JSON.parse(report).criteria,
              })
              update(r + ' · ' + redact(JSON.parse(opinion.text).reason).slice(0, 250))
              delete j.blockingRole
              if (writers.has(opinion.session)) throw Error('Use a separate review session.')
              writers.add(opinion.session)
            }
          }
          if (assignment || o.reviewLevel(i, x) !== 'Local' || needsSpec) {
            const review = await query(
              x.reviewer,
              enabled ? 'Final review' : 'Review',
              (enabled ? finalReview : '') +
                [i.title, i.description, o.criterionList(i, true), report].join('\n'),
              diff,
            )
            if (writers.has(review.session)) throw Error('Use a separate reviewer.')
            const verdict = o.verdict(review, developer)
            verdict.reason = redact(verdict.reason)
            if (verdict.ok) checks.push('Independent review')
            j.review = (verdict.ok ? 'Passed: ' : 'Rejected: ') + verdict.reason
            if (!verdict.ok) issue = 'Review rejected: ' + verdict.reason
          } else j.review = 'Local checks passed. Review the change.'
        }
        if (!issue) {
          tested = diff
          break
        }
        if (assignment && x.profiles)
          issue = failure(
            (j.recovery ??= {}),
            issue,
            Math.min(...assignment.work.map((w) => x.profiles!.roles[w.role].retries)),
          )
        if (o.repeated(j, issue)) throw Error('Repeated failure. ' + issue)
        fix = o.repair(j, issue, o.permissions(x, risk).repair) || ''
        if (!fix) throw Error(issue)
      }
      valid()
      if ((await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD')) !== tested)
        throw Error('Changes after validation require new checks.')
      await git(cwd, 'add', '--', ...j.files)
      if ((await git(cwd, 'diff', '--cached', '--no-ext-diff', '--no-textconv', 'HEAD')) !== tested)
        throw Error('The staged change differs from the test input.')
      await git(cwd, 'commit', '-m', i.title)
      j.commit = await cleanHead(cwd)
      if ((await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', base, j.commit)) !== tested)
        throw Error('Review the committed changes again.')
      j.error = undefined
      const finalize = async () => {
        valid()
        if ((await git(root, 'branch', '--show-current')) !== x.target)
          throw Error('Check the target branch.')
        const current = await cleanHead(root)
        if (current !== base) {
          await git(root, 'merge-base', '--is-ancestor', base, current)
          const overlap = (await git(root, 'diff', '--name-only', '-z', base, current)).split('\0')
          if (overlap.some((f) => j.files.includes(f))) throw Error('The target files changed.')
        }
        j.agent = 'Local'
        update('Check the combined revision.')
        j.commit = await o.combined(
          cwd,
          current,
          x.commands,
          signal,
          (c) => {
            j.checks.push({ ...c, stage: 'Integration' })
            update('Integration · ' + c.name + (c.ok ? ' passed.' : ' failed.'))
          },
          !!assignment,
          root,
          this.observe(j.id, 'Integration tests'),
        )
        valid()
        if (
          (await git(cwd, 'diff', '--no-ext-diff', '--no-textconv', current, j.commit)) !== tested
        )
          throw Error('Review the combined change again.')
        const proof = JSON.parse(report).criteria
        if (assignment)
          j.summary = summarizeRole(i, j, risk, proof, j.commit, await cleanHead(cwd), checks)
        const auto =
          (!assignment || current === base) &&
          o.canAccept(x, j, risk, proof, criteria(i).length, await cleanHead(cwd))
        for (const c of j.checks)
          s.run(
            'INSERT INTO checks VALUES(?,?,?,?)',
            run.id,
            o.testCommand(c.name),
            c.ok ? 1 : 0,
            c.ms,
          )
        note(s, run.id, j.commit + ' · ' + j.files.join(', '), 'Test')
        j.proof = o.submit(s, i, j, report)
        j.status = 'review'
        if (auto) {
          const approved = () => {
            this.check()
            signal.throwIfAborted()
            return (
              s.get(x.project, j.id).status === 'review' &&
              ready(s, j.id) &&
              executionKey(s, s.get(x.project, j.id)) === key
            )
          }
          await o.integrate(root, j, x.target, current, approved)
          transaction(s.db, () => {
            if (!approved()) throw Error('Review the integrated task.')
            set(s, j.id, 'merged', j.commit!)
            if (finish(s, s.get(x.project, j.id), 'done', j.proof).status !== 'done')
              throw Error('Check the acceptance evidence.')
          })
          j.integrated = true
          j.status = 'done'
        }
        update(auto ? 'Accepted and integrated.' : 'Review the evidence.')
      }
      const pending = this.merge.then(finalize)
      this.merge = pending.catch(() => {})
      await pending
    } catch (e) {
      if (this.closed) return
      j.error = redact((e as Error).message).slice(0, 2000)
      if (j.run && active(s, item)?.id === j.run)
        finish(s, s.get(x.project, j.id), 'blocked', [], j.error)
      j.status = s.get(x.project, j.id).status
      if (
        j.status === 'pending' ||
        j.status === 'review' ||
        j.error.includes('Integration checks')
      ) {
        if (x.phase === 'Running') this.pause()
      }
      update(j.error)
    } finally {
      j.ended = Date.now()
      release?.()
      this.workers.delete(j.id)
      this.publish()
    }
  }
}
