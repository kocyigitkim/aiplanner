import { retain, page } from './testEvidence'
import { sourceContext } from './sourceContext'
import {
  taskTools,
  compactWork,
  transferInstructions,
  reuseSections,
  sourceLimit,
} from './workContext'
import { planningInstructions } from './planScope'
import { conditionalContext } from './contextCache'
import { saveUsage } from './usage'
import { bindLaunch, ownedStart, assertOwner, requestTransfer } from './ownership'
import { saveHandoff, readHandoff } from './handoff'
import { requirements } from './requirements'
import { verifiedBuild } from './buildIdentity'
import { checkEnglish } from './english'
import { set, setting } from './studio'
import {
  executionInstructions,
  planned,
  approvedSteps,
  taskEvidenceInstructions,
  taskDescription,
} from './planScope'
import { executionKey } from './planInputs'
import { memoryTools, memoryQuery } from './memoryContext'
import { memoryText } from './memory'
import { taskDesign } from './design'
import { taskPage, setup, mode, workflow, workflowSpecs } from './workflow'
import type { Step } from './activity'
import { readPlan } from './planTool'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { realpathSync } from 'node:fs'
import { Store, key, Item, transaction, permitted } from './store'
import { active, finish, history, note, plan, nextTask, start } from './tasks'
import { execFileSync } from 'node:child_process'

const specs: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(workflowSpecs).map(([k, v]) => [k, v[0]])),
  ...Object.fromEntries(
    memoryTools.map((name) => [
      name,
      name === 'get_file_context'
        ? ['id', 'path']
        : name === 'search_memory'
          ? ['id', 'query']
          : ['id'],
    ]),
  ),
  submit_memory: ['id', 'run', 'note', 'kind', 'reason', 'alternative'],
  get_plan: [],
  get_task: ['id'],
  save_handoff: ['id', 'run'],
  request_handoff: ['id', 'run', 'session'],
  report_progress: ['id', 'run', 'steps'],
  submit_review: ['id', 'run', 'note'],
  get_next_task: [],
  get_task_history: ['id'],
  test_evidence: ['id', 'run'],
  create_phase: ['title'],
  create_sprint: ['parent', 'title'],
  create_task: ['parent', 'title'],
  'plan_manager.update_plan': ['id', 'version', 'title'],
  start_task: ['id'],
  block_task: ['id', 'note'],
  add_task_note: ['id', 'note'],
}
const tools = Object.entries(specs).map(([name, required]) => {
  const fields = [...required]
  const delta = ['get_project_memory', 'get_task_memory', 'get_file_context'].includes(name)
  if (delta) fields.push('cursor')
  if (name === 'test_evidence') fields.push('log', 'exitCode', 'evidenceId', 'offset', 'limit')
  if (name === 'get_file_context') fields.push('symbol', 'sourceDigest')
  if (name === 'get_plan') fields.push('detail', 'offset', 'limit', 'sprint')
  if (name.startsWith('create_') || name === 'plan_manager.update_plan')
    fields.push('description', 'criteria')
  if (name === 'add_task_note') fields.push('run', 'kind', 'reason', 'alternative')
  if (name === 'create_task' || name === 'plan_manager.update_plan') fields.push('scope')
  if (name === 'submit_review') fields.push('evidence')
  if (name === 'report_progress' || name === 'submit_review') fields.push('testResult', 'usage')
  if (name === 'get_task') fields.push('bundle')
  if (name === 'get_context') fields.push('query', 'detail', 'ifDigest', 'work', 'sections')
  if (name === 'analyze_impact') fields.push('path')
  if (name === 'start_task') fields.push('session', 'turn', 'progress', 'path', 'symbol')
  const properties = Object.fromEntries(
    fields.map((k) => [k, k === 'version' ? { type: 'integer' } : { type: 'string' }]),
  )
  return {
    name,
    description:
      name === 'test_evidence'
        ? 'Send Node TAP output and exitCode from the test script. Use evidenceId instead for pages in this run. Use offset and limit up to 4096 characters. This does not replace review.'
        : name === 'get_file_context'
          ? 'Use cursor for memory changes. Set symbol to one name or up to eight comma-separated names in an expected JS or TS file. Follow toolPlan. Send sourceDigest only with a retained result.'
          : name === 'get_task'
            ? 'Set bundle to work to include task memory and impact in one read.'
            : delta
              ? 'Use the previous cursor to receive changed records and removed IDs. Replace the record list when full is true. Read the other fields as current values.'
              : name === 'get_plan'
                ? 'Use detail summary for task IDs and prerequisites. Supply optional sprint, offset and limit as text. Read the selected task with get_task. Omit options for the full plan.'
                : ((name === 'get_context'
                    ? 'Read first. Use work with a task ID or next. Follow task.toolPlan. Read memory and impact. Check continuation.active and next. Use detail full for planningInstructions. Use query for lessons. Send ifDigest only with a saved result. Reuse it if unchanged. With work, set sections to new or return the saved sections value to reuse unchanged memory and impact.'
                    : name === 'preview_plan'
                      ? 'Read get_context with detail full first. Follow planningInstructions. ' +
                        workflowSpecs[name][1].slice(planningInstructions.length + 1)
                      : workflowSpecs[name]?.[1]) ??
                  (name === 'create_task'
                    ? 'Read planningInstructions in get_context with detail full. Supply scope as JSON text. Separate criteria with |.'
                    : name === 'start_task'
                      ? 'Read the task and impact first. For approvedSteps set progress to compact. This starts step 1. For compact progress, include path and symbol for sourceContext to read up to eight comma-separated JS or TS function names from one expected file. Otherwise publish the plan with report_progress.'
                      : name === 'report_progress'
                        ? 'Use the run ID. In compact mode send steps as the completed step number in text, starting at "1". Advance one step per call. In a script, check completed and next before you continue. Use submit_review for the final check. Otherwise send a JSON array of fixed {step,status} entries. Start with one in_progress and the rest pending. Complete one step at a time. Send testResult passed only after tests pass. Optional usage is cumulative JSON with provider, totalTokens and optional model, inputTokens, cachedInputTokens and outputTokens.'
                        : name === 'submit_review'
                          ? 'Follow reviewInstructions. Send evidence as JSON text. Set testResult to passed only after all tests pass. In compact mode this also closes the validation step. Wait for human approval.'
                          : name === 'add_task_note' || name === 'submit_memory'
                            ? 'For a decision or lesson, supply run, kind (Decision or Lesson), note, reason, and alternative. Do not include secrets.'
                            : 'Plan Manager · ' + name)),
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  }
})
function saveProgress(
  s: Store,
  project: string,
  run: string,
  steps: { step: string; status: string }[],
) {
  const now = Date.now()
  const result = s.run(
    "INSERT INTO activity(id,project,run,source,tool,started,ended,result,summary) SELECT ?,?,id,'MCP','update_plan',?,?,'completed',? FROM runs WHERE id=? AND ended IS NULL",
    randomUUID(),
    project,
    now,
    now,
    JSON.stringify(steps),
    run,
  )
  if (!result.changes) throw Error('The run ended.')
}

function progressAt(names: string[], completed: number): Step[] {
  return names.map((step, index) => ({
    step,
    status: index < completed ? 'done' : index === completed ? 'running' : 'pending',
  }))
}

// One Store per stdio server. A read in another client cannot authorize a start.
const checks = new WeakMap<Store, Map<string, string>>()
const reads = new WeakMap<Store, Map<string, Map<string, number>>>()
// Return a copy so that a display client cannot modify the protocol.
export function toolSchemas() {
  return structuredClone(tools.map(({ name, inputSchema }) => ({ name, inputSchema })))
}

export function call(s: Store, project: string, name: string, a: Record<string, any>) {
  if (name === 'complete_task')
    throw Error(
      'Human approval required. After submit_review, use Accept with evidence in VS Code.',
    )
  if (
    !Object.hasOwn(specs, name) ||
    specs[name].some((k) =>
      k === 'version' ? !Number.isInteger(a[k]) : typeof a[k] !== 'string' || !a[k].trim(),
    )
  )
    throw Error('Invalid tool or field.')
  const schema = tools.find((t) => t.name === name)!.inputSchema
  for (const [k, value] of Object.entries(a)) {
    if (!Object.hasOwn(schema.properties, k)) throw Error('Unknown field.')
    if (k !== 'version' && typeof value !== 'string') throw Error('Enter text.')
  }
  for (const field of ['title', 'description', 'criteria', 'note', 'reason', 'alternative'])
    checkEnglish(a[field], field)
  setup(s)
  if (!reads.has(s)) reads.set(s, new Map())
  const contexts = reads.get(s)!
  if (name === 'get_context' || name === 'get_plan') {
    if (name === 'get_plan' && a.detail !== undefined && !['full', 'summary'].includes(a.detail))
      throw Error('Select summary or full.')
    const result =
      name === 'get_plan'
        ? a.detail === 'summary' ||
          a.sprint !== undefined ||
          a.limit !== undefined ||
          a.offset !== undefined
          ? taskPage(s, project, a)
          : plan(s, project)
        : workflow(s, project, name, a)
    contexts.set(project, new Map())
    checks.set(s, new Map())
    if (name === 'get_context') {
      let data = result as object
      if (
        a.sections !== undefined &&
        (!a.work || !/^(new|[a-f0-9]{64}\.[a-f0-9]{64})$/.test(a.sections))
      )
        throw Error('Check work and sections.')
      if (a.work !== undefined) {
        if (!a.work.trim() || a.query !== undefined || a.detail === 'full')
          throw Error('Use compact context and a task ID or next. Omit query.')
        const { continuation } = data as { continuation: { next: { id: string } | null } }
        const id = a.work === 'next' ? continuation.next?.id : a.work
        const task = id
          ? (call(s, project, 'get_task', { id, bundle: 'work' }) as Item &
              Parameters<typeof compactWork>[0] & {
                memory: unknown
                executionInstructions?: string
              })
          : null
        // A completed task cannot start. Retain the scope, criteria and evidence links.
        if (task?.status === 'done') delete task.executionInstructions
        if (task) compactWork(task, (data as { language: string }).language)
        data = {
          ...data,
          task: task && a.sections ? reuseSections(project, task, a.sections) : task,
        }
      }
      return conditionalContext(
        s,
        project,
        name,
        a,
        data,
        ['designMode', 'designRules', 'system', 'skillCatalog'].map((k) => setting(s, project, k)),
      )
    }
    return result
  }
  if (Object.hasOwn(workflowSpecs, name)) return workflow(s, project, name, a)
  if (name === 'start_task' && mode(s, project) === 'Planning')
    throw Error('You cannot start work in Planning mode.')
  const get = (id: string) => s.get(project, id)
  if (name === 'get_next_task') return nextTask(s, plan(s, project))
  if (name.startsWith('create_')) {
    const parent = get(name === 'create_phase' ? project : a.parent)
    const kinds: Record<string, Item['kind']> = {
      create_phase: 'project',
      create_sprint: 'phase',
      create_task: 'sprint',
    }
    if (parent.kind !== kinds[name]) throw Error('Invalid parent item.')
    if (name === 'create_task') {
      if (mode(s, project) === 'Planning') throw Error('Use preview_plan in Planning mode.')
      const fields = JSON.parse(a.scope || '{}')
      return s.create(
        parent,
        a.title,
        taskDescription(fields, a.description, a.criteria),
        a.criteria,
      )
    }
    return s.create(parent, a.title, a.description, a.criteria)
  }
  const i = get(a.id)
  if (name === 'plan_manager.update_plan') {
    const criteria = a.criteria ?? i.criteria
    const description =
      i.kind === 'task' && a.scope !== undefined
        ? taskDescription(JSON.parse(a.scope), a.description, criteria)
        : (a.description ?? i.description)
    if (i.kind === 'task' && active(s, i))
      throw Error('Stop the active run before you edit the task.')
    return s.edit(
      { ...i, version: a.version },
      {
        title: a.title,
        description,
        criteria,
      },
    )
  }
  if (i.kind !== 'task') throw Error('Select a task.')
  if (name === 'test_evidence') {
    const run = active(s, i)
    if (!run || run.id !== a.run || run.source !== 'MCP') throw Error('Check the active MCP run.')
    assertOwner(s, i, run)
    if (a.evidenceId) return page(s, run.id, a.evidenceId, a.offset, a.limit)
    if (!a.log || !a.exitCode) throw Error('Supply the log and exit code.')
    return retain(s, run.id, a.log, a.exitCode)
  }
  if (memoryTools.includes(name)) {
    const result = memoryQuery(s, i, name, a)
    if (name === 'get_file_context' && a.symbol) {
      const report = memoryQuery(s, i, 'analyze_impact', {}) as { risk: string; proposed: string[] }
      const limit = sourceLimit(report.risk, report.proposed.length)
      return { ...result, source: sourceContext(s, i, a.path, a.symbol, a.sourceDigest, limit) }
    }
    if (name === 'analyze_impact' && contexts.get(project)?.get(i.id) === i.version)
      checks.get(s)?.set(i.id, executionKey(s, i))
    return result
  }
  if (name === 'request_handoff') {
    if (
      contexts.get(project)?.get(i.id) !== i.version ||
      checks.get(s)?.get(i.id) !== executionKey(s, i)
    )
      throw Error('Read the task and analyze its impact first.')
    return requestTransfer(s, i, a.run, a.session)
  }
  if (['save_handoff', 'block_task', 'submit_memory', 'add_task_note'].includes(name)) {
    return transaction(s.db, () => {
      const current = active(s, i)
      if (current) assertOwner(s, i, current)
      return writeNote()
    })
  }
  function writeNote() {
    switch (name) {
      case 'save_handoff':
        return saveHandoff(s, i, a.run)
      case 'block_task':
        if (active(s, i)?.source !== 'MCP') throw Error('An active MCP run is necessary.')
        return finish(s, i, 'blocked', [], a.note)
      case 'submit_memory':
      case 'add_task_note': {
        const run = active(s, i)
        if (!run) throw Error('No active run.')
        if (a.kind !== undefined) {
          if (run.source !== 'MCP' || a.run !== run.id || !['Decision', 'Lesson'].includes(a.kind))
            throw Error('Check the finding type and active MCP run.')
          const summary =
            memoryText(a.note, 600) +
            '\nReason · ' +
            memoryText(a.reason, 600) +
            '\nAlternative · ' +
            memoryText(a.alternative, 600)
          note(s, run.id, summary, a.kind)
        } else note(s, run.id, a.note)
        return { ok: true }
      }
    }
  }
  switch (name) {
    case 'get_task': {
      if (a.bundle !== undefined && a.bundle !== 'work') throw Error('Select the work bundle.')
      const steps = approvedSteps(i)
      const bundle =
        a.bundle === 'work'
          ? {
              memory: memoryQuery(s, i, 'get_task_memory', {}),
              impact: memoryQuery(s, i, 'analyze_impact', {}),
            }
          : undefined
      contexts.get(project)?.set(i.id, i.version)
      if (bundle && contexts.has(project)) checks.get(s)?.set(i.id, executionKey(s, i))
      const activeRun = active(s, i)?.id
      return {
        ...bundle,
        toolPlan:
          bundle && (i.status === 'pending' || i.status === 'running')
            ? taskTools(steps, bundle.impact as { risk: string; proposed: string[] })
            : undefined,
        ...i,
        activeRun,
        handoff: readHandoff(s, i),
        requirements: requirements(s, project).filter((r) => r.tasks.includes(i.id)),
        design: taskDesign(s, i),
        executionInstructions:
          executionInstructions +
          transferInstructions(
            { status: i.status, activeRun },
            ' For an active MCP run in a new session, call request_handoff with id, run and session. Wait for the user to approve the transfer in VS Code. Call request_handoff again to check ownership. Read the current steps before resuming. Do not start a second run.',
          ),
        approvedSteps: steps,
        reviewInstructions: steps ? taskEvidenceInstructions(i, 'MCP') : undefined,
      }
    }
    case 'report_progress':
    case 'submit_review':
      return transaction(s.db, () => {
        const run = active(s, i)
        if (!run || run.source !== 'MCP' || run.id !== a.run)
          throw Error('An active MCP run is necessary.')
        assertOwner(s, i, run)
        if (a.usage !== undefined) saveUsage(s, run, JSON.parse(a.usage))
        const compact = setting(s, i.id, 'progress:' + run.id) === 'compact'
        const required = approvedSteps(i)
        const reports = s.all<{ summary: string }>(
          "SELECT summary FROM activity WHERE run=? AND tool='update_plan' AND source='MCP' AND result='completed' ORDER BY rowid",
          run.id,
        )
        const previous: { step: string; status: string }[] = JSON.parse(
          reports.at(-1)?.summary ?? '[]',
        )
        function checkTests() {
          if (!setting(s, i.id, 'plan:' + a.run)) return
          if (
            a.testResult !== 'passed' ||
            s.all('SELECT 1 FROM checks WHERE run=? AND passed=0', a.run).length
          )
            throw Error(
              'Run the tests. Set testResult to passed only if all tests pass. If a test fails or cannot run, call block_task.',
            )
        }
        const current = previous.findIndex((step) => step.status === 'running')
        if (
          compact &&
          required &&
          current >= 0 &&
          current < required.length - 1 &&
          (name === 'submit_review' ||
            (/^[1-9]\d*$/.test(a.steps) && Number(a.steps) > current + 1))
        ) {
          throw Error(
            `Finish step ${current + 1}. Call report_progress with steps set to "${current + 1}". Report each implementation step in order. Then run the tests and use submit_review.`,
          )
        }
        if (name === 'submit_review') {
          const validate =
            compact &&
            required &&
            previous.length === required.length &&
            previous.every(
              (x, n) =>
                x.step === required[n] &&
                x.status === (n === required.length - 1 ? 'running' : 'done'),
            )
          if (validate) {
            previous[previous.length - 1].status = 'done'
          }
          if (
            previous.length < 2 ||
            !previous.every((x) => x.status === 'done') ||
            !reports.some((r) =>
              JSON.parse(r.summary).some((x: { status: string }) => x.status === 'running'),
            )
          )
            throw Error('Use report_progress to report progress and then completion of all steps.')
          checkTests()
          if (validate) saveProgress(s, project, run.id, previous)
          const reviewed = permitted(s, i.id, 'review', () =>
            finish(s, i, 'review', [], a.note, {
              steps: previous,
              report: a.evidence,
              testResult: a.testResult,
            }),
          )
          if (validate && reviewed.status !== 'review')
            throw Error('Check the task scope before review.')
          return compact ? { id: reviewed.id, status: reviewed.status } : reviewed
        }
        const count =
          compact && required && /^[1-9]\d*$/.test(a.steps) ? Number(a.steps) : undefined
        if (count !== undefined && required && count >= required.length)
          throw Error('Use submit_review after validation.')
        const entries = count === undefined ? JSON.parse(a.steps) : undefined
        // Some MCP clients use title for an approved step. Keep the exact sequence check below.
        const progressPlan =
          required && Array.isArray(entries) && entries.length === required.length
            ? entries.map((entry) =>
                typeof entry?.title === 'string' &&
                Object.hasOwn(entry, 'status') &&
                Object.keys(entry).length === 2
                  ? { step: entry.title, status: entry.status }
                  : entry,
              )
            : entries
        const steps =
          count !== undefined && required
            ? progressAt(required, count)
            : readPlan({ plan: progressPlan })
        if (!steps)
          throw Error(
            'Supply step and status for each entry. Use pending, in_progress or completed.',
          )
        if (steps.length < 2 || new Set(steps.map((x) => x.step)).size !== steps.length)
          throw Error('Supply at least two different steps.')
        if (!required) for (const entry of steps) checkEnglish(entry.step, 'progress')
        if (
          required &&
          (steps.length !== required.length || required.some((step, n) => steps[n].step !== step))
        )
          throw Error('Use the exact approvedSteps from get_task in the same order.')
        const done = steps.filter((x) => x.status === 'done').length
        const last = previous.filter((x) => x.status === 'done').length
        if (
          previous.length &&
          (previous.length !== steps.length || previous.some((x, n) => x.step !== steps[n].step))
        )
          throw Error('Keep the step names and sequence.')
        if (
          steps.some(
            (x, n) => x.status !== (n < done ? 'done' : n === done ? 'running' : 'pending'),
          ) ||
          (!previous.length ? done !== 0 : done < last || done > last + 1)
        )
          throw Error(
            'Set the first step to in_progress and the others to pending. Complete one step per call. Set the next step to in_progress.',
          )
        if (done === steps.length) checkTests()
        if (!previous.length || done !== last) saveProgress(s, project, run.id, steps)
        return count === undefined ? steps : { completed: count, next: count + 1 }
      })
    case 'get_task_history':
      return history(s, i)
    case 'start_task': {
      const seen = contexts.get(project)
      if (seen?.get(i.id) !== i.version)
        throw Error('Call get_context first. Then call get_task to read the current task.')
      if (i.status === 'done' || i.status === 'review')
        throw Error('A person must decide after review or acceptance.')
      if (planned(i.description) && checks.get(s)?.get(i.id) !== executionKey(s, i))
        throw Error('Call analyze_impact for the current task before you start.')
      const names = a.progress === 'compact' ? approvedSteps(i) : undefined
      if (a.progress !== undefined && !names)
        throw Error('Use compact progress only for approved steps.')
      const includeSource = a.path !== undefined || a.symbol !== undefined
      if (includeSource && (!names || !a.path || !a.symbol))
        throw Error('Supply both path and symbol with compact progress.')
      const result = transaction(s.db, () => {
        const prior = active(s, i)
        const run = ownedStart(s, i, () =>
          permitted(s, i.id, 'start', () => start(s, i, 'MCP', a.session, a.turn)),
        )
        if (names && !prior) {
          set(s, i.id, 'progress:' + run.id, 'compact')
          saveProgress(s, project, run.id, progressAt(names, 0))
        }
        const compact = setting(s, i.id, 'progress:' + run.id) === 'compact'
        if (!includeSource) return compact ? { ...run, progress: 'compact' } : run
        if (!compact) throw Error('Keep the existing progress mode.')
        // Read only after the start checks. Roll back the start if the read fails.
        const report = memoryQuery(s, i, 'analyze_impact', {}) as { risk: string; proposed: string[] }
        const limit = sourceLimit(report.risk, report.proposed.length)
        const source = sourceContext(s, i, a.path, a.symbol, undefined, limit)
        return { ...run, progress: 'compact', sourceContext: source }
      })
      seen.set(i.id, get(i.id).version)
      return result
    }
  }
}
export function configure(
  codex: string,
  node: string,
  script: string,
  db: string,
  install: boolean,
  cwd: string,
) {
  const cli = (...args: string[]) =>
    execFileSync(codex, ['mcp', ...args], { cwd, encoding: 'utf8', timeout: 15000 })
  const name = 'plan_manager'
  const row = JSON.parse(cli('list', '--json')).find((r: any) => r.name === name)
  if (
    row &&
    (row.transport.command !== node ||
      JSON.stringify(row.transport.args) !== JSON.stringify([script, db]))
  )
    throw Error('Another MCP entry has this name.')
  if (install && !row) cli('add', name, '--', node, script, db)
  if (!install && row) cli('remove', name)
}
if (require.main === module) {
  const buildId = verifiedBuild() ?? null
  const task = process.argv[3]
  const allowed = new Set([
    'get_context',
    'get_task',
    'save_handoff',
    'request_handoff',
    'start_task',
    'report_progress',
    'submit_review',
    'block_task',
    'add_task_note',
    'submit_memory',
    ...memoryTools,
  ])
  const exposed = task ? tools.filter((t) => allowed.has(t.name)) : tools
  const s = new Store(process.argv[2])
  if (task && process.argv[4]) bindLaunch(s, process.argv[4])
  const project = key(realpathSync.native(process.cwd()))
  createInterface({ input: process.stdin })
    .on('line', (line) => {
      let id: string | number | null = null
      try {
        const msg = JSON.parse(line)
        if (msg.id == null) return
        id = msg.id
        let result: unknown
        if (msg.method === 'initialize')
          result = {
            protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(
              msg.params.protocolVersion,
            )
              ? msg.params.protocolVersion
              : '2025-06-18',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'plan-manager',
              version: require('../package.json').version,
              buildId,
            },
          }
        else if (msg.method === 'tools/list') result = { tools: exposed }
        else if (msg.method === 'ping') result = {}
        else if (msg.method === 'tools/call') {
          try {
            if (
              task &&
              (!allowed.has(msg.params.name) ||
                (msg.params.name === 'get_context'
                  ? msg.params.arguments?.work !== undefined && msg.params.arguments.work !== task
                  : msg.params.arguments?.id !== task))
            )
              throw Error('You can only change the selected task.')
            s.get(project, project)
            const value = call(s, project, msg.params.name, msg.params.arguments ?? {})
            result = { content: [{ type: 'text', text: JSON.stringify(value) }] }
          } catch (e) {
            result = { isError: true, content: [{ type: 'text', text: String(e) }] }
          }
        } else throw Error('Unknown method.')
        console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
      } catch (e) {
        console.log(
          JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: String(e) } }),
        )
      }
    })
    .on('close', () => s.dispose())
}
