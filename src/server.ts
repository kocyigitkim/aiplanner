import { saveUsage, recordModelCall, readUsage } from './usage'
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Store, key } from './store'
import { isPlan, planTool, readPlan, planText } from './planTool'
import type { Step } from './activity'
import { Run } from './tasks'
type Params = Record<string, any>
export type Notice = (method: string, params: Params) => void
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void }
export class Server {
  private proc: ChildProcessWithoutNullStreams
  readonly stopped: Promise<void>
  private seq = 0
  private reportedModel?: string
  private pending = new Map<number, Pending>()
  private closed = false
  private approvals = new Set<AbortController>()
  private scope?: { threadId: string; turnId?: string }
  constructor(
    codex: string,
    readonly cwd: string,
    private notify: Notice,
    private approve: (method: string, p: Params, signal: AbortSignal) => Promise<boolean>,
    private disconnected: () => void,
    private rejected: (reason: 'timeout' | 'declined') => void = () => {},
    private approvalMs = 0,
    private checkPlan?: (steps: Step[]) => boolean,
  ) {
    this.proc = spawn(codex, ['app-server', '--listen', 'stdio://'], { cwd, stdio: 'pipe' })
    this.stopped = new Promise((resolve) => this.proc.once('close', () => resolve()))
    this.proc.stderr.resume()
    this.proc.stdin.on('error', () => this.close())
    this.proc.on('error', () => this.close()).on('exit', () => this.close())
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      try {
        this.receive(JSON.parse(line))
      } catch {
        this.close()
      }
    })
  }
  private send(data: unknown) {
    if (!this.closed) this.proc.stdin.write(JSON.stringify(data) + '\n')
  }
  private receive(m: Params) {
    if (this.closed) return
    if (m.id == null) {
      const scope = this.scope
      if (scope && m.params?.threadId === scope.threadId) {
        if (m.method === 'thread/tokenUsage/updated')
          m.params.model ??= m.params.tokenUsage?.model ?? this.reportedModel
        if (m.method === 'turn/started') scope.turnId ??= m.params.turn?.id
        if (m.method === 'turn/completed' && scope.turnId === m.params.turn?.id)
          this.scope = undefined
      }
      if (m.method) this.notify(m.method, m.params ?? {})
      return
    }
    if (!m.method) {
      const p = this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      if (m.error) p.reject(Error(m.error.message ?? 'App Server error'))
      else p.resolve(m.result)
      return
    }
    if (m.method === 'item/tool/call') {
      const p = m.params
      const steps = readPlan(p?.arguments)
      const success = !!(
        this.scope?.turnId &&
        p?.threadId === this.scope.threadId &&
        p.turnId === this.scope.turnId &&
        p.callId &&
        isPlan(p) &&
        steps &&
        (!this.checkPlan || this.checkPlan(steps))
      )
      const text = success
        ? 'Plan updated.'
        : this.checkPlan
          ? 'Keep the approved steps. Start with the first step in progress. Complete one step per update.'
          : 'Invalid tool, plan or inactive turn.'
      this.send({ id: m.id, result: { success, contentItems: [{ type: 'inputText', text }] } })
      return
    }
    if (
      !['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(
        m.method,
      )
    ) {
      this.send({ id: m.id, error: { code: -32601, message: 'Unsupported request' } })
      return
    }
    void this.decide(m)
  }
  private async decide(m: Params) {
    const controller = new AbortController()
    this.approvals.add(controller)
    let timer: NodeJS.Timeout | undefined
    let decision: boolean | 'timeout' = false
    try {
      const cancelled = new Promise<'timeout'>((resolve) =>
        controller.signal.addEventListener('abort', () => resolve('timeout'), { once: true }),
      )
      if (this.approvalMs > 0) timer = setTimeout(() => controller.abort(), this.approvalMs).unref()
      decision = await Promise.race([
        cancelled,
        this.approve(m.method, m.params, controller.signal),
      ])
    } catch {
      decision = false
    } finally {
      clearTimeout(timer)
      this.approvals.delete(controller)
    }
    if (this.closed) return
    const allowed = decision === true
    this.send({ id: m.id, result: { decision: allowed ? 'accept' : 'decline' } })
    if (!allowed) this.rejected(decision === 'timeout' ? 'timeout' : 'declined')
  }
  request(method: string, params: Params): Promise<any> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(Error('App Server is offline.'))
      const id = ++this.seq
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(Error(method + ' timed out.'))
      }, 30000)
      this.pending.set(id, {
        resolve: (x) => {
          clearTimeout(timer)
          resolve(x)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      this.send({ id, method, params })
    })
  }
  async init() {
    const hello = await this.request('initialize', {
      capabilities: { experimentalApi: true },
      clientInfo: {
        name: 'local_plan_manager',
        title: 'Plan Manager',
        version: require('../package.json').version,
      },
    })
    if (!hello?.userAgent) throw Error('Unsupported Codex App Server version.')
    this.send({ method: 'initialized', params: {} })
    return hello.userAgent
  }
  async hookStatus(command: string) {
    const { data } = await this.request('hooks/list', { cwds: [this.cwd] })
    if (data.length !== 1 || data[0].errors.length) throw Error('Cannot read the hook list.')
    const hooks = data[0].hooks.filter((h: Params) => h.command === command)
    const enabled = hooks.filter((h: Params) => h.enabled === true)
    const count = (status: string) => enabled.filter((h: Params) => h.trustStatus === status).length
    const trusted = count('trusted'),
      untrusted = count('untrusted'),
      modified = count('modified')
    return {
      installed: hooks.length,
      enabled: enabled.length,
      trusted,
      untrusted,
      modified,
      unknown: enabled.length - trusted - untrusted - modified,
      events: hooks.map((h: Params) => String(h.eventName)),
    }
  }
  async thread(id?: string, activeTurn?: string, model?: string) {
    if (id && activeTurn) this.scope = { threadId: id, turnId: activeTurn }
    const params = {
      cwd: this.cwd,
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write',
      approvalsReviewer: 'user',
    }
    const result = id
      ? await this.request('thread/resume', { ...params, threadId: id })
      : await this.request('thread/start', {
          ...params,
          ...(model ? { model } : {}),
          dynamicTools: [planTool],
        })
    this.reportedModel = result.model ?? result.thread.model
    return result.thread.id as string
  }
  read(threadId: string, includeTurns = true) {
    return this.request('thread/read', { threadId, includeTurns })
  }
  async turn(threadId: string, text: string) {
    this.scope = { threadId }
    const { turn } = await this.request('turn/start', {
      threadId,
      cwd: this.cwd,
      input: [{ type: 'text', text, text_elements: [] }],
    })
    if (this.scope) this.scope.turnId ??= turn.id
    return turn.id as string
  }
  steer(threadId: string, expectedTurnId: string, text: string) {
    return this.request('turn/steer', {
      threadId,
      expectedTurnId,
      input: [{ type: 'text', text, text_elements: [] }],
    })
  }
  interrupt(threadId: string, turnId: string) {
    return this.request('turn/interrupt', { threadId, turnId })
  }
  close() {
    if (this.closed) return
    this.closed = true
    for (const request of this.approvals) request.abort()
    this.proc.stdin.end()
    const kill = setTimeout(() => this.proc.kill(), 2500)
    void this.stopped.then(() => clearTimeout(kill))
    for (const p of this.pending.values()) p.reject(Error('Connection to Codex App Server lost.'))
    this.pending.clear()
    this.disconnected()
  }
}

export class Live {
  runId = ''
  connecting = false
  connected = false
  pendingApprovals = 0
  steps = ''
  plan: Step[] = []
  setPlan(steps: Step[]) {
    this.plan = steps
    this.steps = planText(steps)
  }
  preview = ''
  final: string | undefined
  commands = ''
  output = ''
  lastMessage = ''
  diff = ''
  changes = new Map<string, string[]>()
  denied = false
  planFailed = false
  toolFailed = false
  get failed() {
    return this.planFailed || this.toolFailed
  }
  get text() {
    return [this.steps, this.final ?? this.preview, this.output].filter(Boolean).join('\n\n')
  }
  update(method: string, p: Params) {
    if (method === 'turn/started') {
      this.connecting = false
      this.connected = true
    }
    if (method === 'turn/completed') {
      this.connecting = false
      this.connected = false
    }
    if (method === 'turn/plan/updated' && Array.isArray(p.plan)) {
      const plan = p.plan.map((x: Params) => ({
        step: x?.step,
        status: x?.status === 'inProgress' ? 'in_progress' : x?.status,
      }))
      const steps = readPlan({ plan })
      if (steps || !plan.length) this.setPlan(steps ?? [])
    }
    if (method === 'item/plan/delta') this.preview = (this.preview + p.delta).slice(-32768)
    if (method === 'item/completed' && p.item.type === 'plan') this.final = p.item.text
    if (method === 'item/commandExecution/outputDelta')
      this.commands = (this.commands + p.delta).slice(-16384)
    if (method === 'item/completed' && p.item.type === 'agentMessage')
      this.lastMessage = p.item.text ?? ''
    if (method === 'item/agentMessage/delta') this.output = (this.output + p.delta).slice(-8192)
    if (
      method === 'item/completed' &&
      p.item.type === 'agentMessage' &&
      p.item.text &&
      !this.output.endsWith(p.item.text.slice(-8192))
    )
      this.output = (this.output + '\n' + p.item.text).trimStart().slice(-8192)
    if (method === 'turn/diff/updated') this.diff = p.diff.length <= 2000000 ? p.diff : ''
  }
}
export function record(s: Store, run: Run, live: Live, method: string, p: Params) {
  if (!run.session || p.threadId !== run.session || (p.turnId ?? p.turn?.id) !== run.turn)
    return false
  live.update(method, p)
  if (method === 'turn/completed' && p.turn?.status === 'failed') {
    const message = String(p.turn.error?.message ?? '')
    const reason = /model.*(not supported|unavailable|not found)/i.test(message)
      ? 'Model unavailable. Check planManager.codexModel.'
      : /quota|usage limit|rate limit/i.test(message)
        ? 'Usage limit reached.'
        : /authenticat|unauthorized/i.test(message)
          ? 'Check your Codex session.'
          : 'The Codex turn failed. Check the connection and model settings.'
    s.run(
      "INSERT OR IGNORE INTO activity(id,project,run,source,tool,started,ended,result,summary) SELECT ?,i.project,r.id,r.source,'Codex',?,?,'failed',? FROM runs r JOIN items i ON i.id=r.task WHERE r.id=?",
      key(run.id, 'turn-failed'),
      Date.now(),
      Date.now(),
      reason,
      run.id,
    )
  }
  if (method === 'thread/tokenUsage/updated') {
    const usage = p.tokenUsage?.total
    if (Number.isSafeInteger(usage?.totalTokens) && usage.totalTokens >= 0) {
      if ((readUsage(s, run.id)?.totalTokens ?? 0) <= usage.totalTokens)
        recordModelCall(s, run, usage.totalTokens, p.tokenUsage.last)
      try {
        saveUsage(s, run, { ...usage, provider: 'Codex', model: p.model ?? usage.model })
      } catch {
        saveUsage(s, run, { provider: 'Codex', totalTokens: usage.totalTokens })
      }
    }
  }
  if (method === 'item/started' || method === 'item/completed') {
    const item = p.item,
      done = method === 'item/completed',
      now = Date.now()
    const plan = item.type === 'dynamicToolCall' && isPlan(item)
    const steps =
      plan && done && item.status === 'completed' && item.success === true
        ? readPlan(item.arguments)
        : undefined
    if (steps) live.setPlan(steps)
    // A shell probe may exit non-zero and be recovered within the same turn.
    // Explicit test failures are checked separately in finish().
    // A rejected plan update can be corrected within the same turn.
    if (plan && done) live.planFailed = !steps
    else if (!plan && item.status === 'failed' && item.type !== 'commandExecution')
      live.toolFailed = true
    if (item.status === 'declined') live.denied = true
    const files = item.type === 'fileChange' ? item.changes.map((c: Params) => c.path) : []
    if (item.type === 'fileChange') live.changes.set(item.id, files)
    const task = s.all<{ project: string }>('SELECT project FROM items WHERE id=?', run.task)[0]
    s.run(
      `INSERT INTO activity(id,project,run,source,session,turn,call,tool,started,ended,result,exitCode,files,summary)
    VALUES(?,?,?,'App Server',?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET ended=coalesce(excluded.ended,ended),result=coalesce(excluded.result,result),
    exitCode=coalesce(excluded.exitCode,exitCode),files=excluded.files,
    summary=CASE WHEN excluded.summary='' THEN summary ELSE excluded.summary END`,
      key(run.id, item.id),
      task.project,
      run.id,
      run.session,
      run.turn,
      item.id,
      plan ? planTool.name : item.type,
      now - (item.durationMs ?? 0),
      done ? now : null,
      done ? (item.status ?? 'Received') : null,
      item.exitCode ?? null,
      JSON.stringify(files),
      steps ? JSON.stringify(steps) : '',
    )
  }
  return true
}
