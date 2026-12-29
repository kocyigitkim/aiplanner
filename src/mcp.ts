import { checkEnglish } from './english'
import { setting } from './studio'
import {
  executionInstructions,
  planned,
  planningInstructions,
  approvedSteps,
  evidenceInstructions,
  taskEvidenceInstructions,
  taskDescription,
} from './planScope'
import { executionKey } from './planInputs'
import { memoryTools, memoryQuery } from './memoryContext'
import { memoryText } from './memory'
import { taskDesign } from './design'
import { setup, mode, workflow, workflowSpecs } from './workflow'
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
  report_progress: ['id', 'run', 'steps'],
  submit_review: ['id', 'run', 'note'],
  get_next_task: [],
  get_task_history: ['id'],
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
  if (name.startsWith('create_') || name === 'plan_manager.update_plan')
    fields.push('description', 'criteria')
  if (name === 'add_task_note') fields.push('run', 'kind', 'reason', 'alternative')
  if (name === 'create_task' || name === 'plan_manager.update_plan') fields.push('scope')
  if (name === 'submit_review') fields.push('evidence')
  if (name === 'report_progress' || name === 'submit_review') fields.push('testResult')
  if (name === 'analyze_impact') fields.push('path')
  if (name === 'start_task') fields.push('session', 'turn')
  const properties = Object.fromEntries(
    fields.map((k) => [k, k === 'version' ? { type: 'integer' } : { type: 'string' }]),
  )
  return {
    name,
    description:
      workflowSpecs[name]?.[1] ??
      (name === 'create_task'
        ? 'Supply scope as a JSON string and two criteria separated by |. ' + planningInstructions
        : name === 'start_task'
          ? 'First call get_context and then get_task for this id. Call analyze_impact before start_task. Immediately publish a plan via report_progress. Never complete tasks. Only submit_review for human approval.'
          : name === 'report_progress'
            ? 'Use start_task result id as run. steps is a JSON string array of at least two fixed {step,status} entries. If get_task returns approvedSteps, use these exact steps in this order. Begin with first in_progress, rest pending. Advance one completed step per call, next in_progress. For a structured task, include testResult set to passed on the final update only after all tests pass. Otherwise call block_task.'
            : name === 'submit_review'
              ? 'Use start_task result id as run. For structured tasks, set testResult to passed only if all tests passed. Otherwise call block_task. For tasks with approvedSteps, supply evidence as a JSON string. ' +
                evidenceInstructions
              : name === 'add_task_note' || name === 'submit_memory'
                ? 'For a decision or lesson, supply run, kind (Decision or Lesson), note, reason, and alternative. Do not include secrets.'
                : 'Plan Manager · ' + name),
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  }
})
// One Store per stdio server. A read in another client cannot authorize a start.
const checks = new WeakMap<Store, Map<string, string>>()
const reads = new WeakMap<Store, Map<string, Map<string, number>>>()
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
    const result = name === 'get_plan' ? plan(s, project) : workflow(s, project, name, a)
    contexts.set(project, new Map())
    checks.set(s, new Map())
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
  if (memoryTools.includes(name)) {
    const result = memoryQuery(s, i, name, a)
    if (name === 'analyze_impact' && contexts.get(project)?.get(i.id) === i.version)
      checks.get(s)?.set(i.id, executionKey(s, i))
    return result
  }
  switch (name) {
    case 'get_task': {
      const steps = approvedSteps(i)
      contexts.get(project)?.set(i.id, i.version)
      return {
        ...i,
        design: taskDesign(s, i),
        executionInstructions,
        approvedSteps: steps,
        reviewInstructions: steps ? taskEvidenceInstructions(i) : undefined,
      }
    }
    case 'report_progress':
    case 'submit_review':
      return transaction(s.db, () => {
        const run = active(s, i)
        if (!run || run.source !== 'MCP' || run.id !== a.run)
          throw Error('An active MCP run is necessary.')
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
        if (name === 'submit_review') {
          if (
            previous.length < 2 ||
            !previous.every((x) => x.status === 'done') ||
            !reports.some((r) =>
              JSON.parse(r.summary).some((x: { status: string }) => x.status === 'running'),
            )
          )
            throw Error('Use report_progress to report progress and then completion of all steps.')
          checkTests()
          return permitted(s, i.id, 'review', () =>
            finish(s, i, 'review', [], a.note, { steps: previous, report: a.evidence }),
          )
        }
        const steps = readPlan({ plan: JSON.parse(a.steps) })
        if (!steps || steps.length < 2 || new Set(steps.map((x) => x.step)).size !== steps.length)
          throw Error('Supply at least two different steps.')
        const required = approvedSteps(i)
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
        if (previous.length && done === last) return steps
        const now = Date.now()
        const result = s.run(
          "INSERT INTO activity(id,project,run,source,tool,started,ended,result,summary) SELECT ?,?,id,'MCP','update_plan',?,?,'completed',? FROM runs WHERE id=? AND ended IS NULL",
          randomUUID(),
          project,
          now,
          now,
          JSON.stringify(steps),
          run.id,
        )
        if (!result.changes) throw Error('The run ended.')
        return steps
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
      const result = permitted(s, i.id, 'start', () => start(s, i, 'MCP', a.session, a.turn))
      seen.set(i.id, get(i.id).version)
      return result
    }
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
  const task = process.argv[3]
  const allowed = new Set([
    'get_context',
    'get_task',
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
            serverInfo: { name: 'plan-manager', version: require('../package.json').version },
          }
        else if (msg.method === 'tools/list') result = { tools: exposed }
        else if (msg.method === 'ping') result = {}
        else if (msg.method === 'tools/call') {
          try {
            if (
              task &&
              (!allowed.has(msg.params.name) ||
                (msg.params.name !== 'get_context' && msg.params.arguments?.id !== task))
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
