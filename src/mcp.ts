import { taskDesign } from './design'
import { setup, mode, workflow, workflowSpecs } from './workflow'
import { readPlan } from './planTool'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { realpathSync } from 'node:fs'
import { Store, key, Item, transaction, permitted } from './store'
import { active, finish, history, note, plan, ready, start } from './tasks'
import { execFileSync } from 'node:child_process'

const specs: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(workflowSpecs).map(([k, v]) => [k, v[0]])),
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
  if (name === 'start_task') fields.push('session', 'turn')
  const properties = Object.fromEntries(
    fields.map((k) => [k, k === 'version' ? { type: 'integer' } : { type: 'string' }]),
  )
  return {
    name,
    description:
      workflowSpecs[name]?.[1] ??
      (name === 'start_task'
        ? 'First call get_context and then get_task for this id. Immediately publish a plan via report_progress. Never complete tasks. Only submit_review for human approval.'
        : name === 'report_progress'
          ? 'Use start_task result id as run. steps is a JSON string array of at least two fixed {step,status} entries. Begin with first in_progress, rest pending. Advance one completed step per call, next in_progress. Submit only after all completed.'
          : name === 'submit_review'
            ? 'Use start_task result id as run. Submit for human review.'
            : 'Plan Manager · ' + name),
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  }
})
// One Store per stdio server. A read in another client cannot authorize a start.
const reads = new WeakMap<Store, Map<string, Map<string, number>>>()
export function call(s: Store, project: string, name: string, a: Record<string, any>) {
  if (name === 'complete_task')
    throw Error('İnsan onayı gerekli. submit_review sonrası VS Code’da Kanıtla tamamla kullanın.')
  if (
    !Object.hasOwn(specs, name) ||
    specs[name].some((k) =>
      k === 'version' ? !Number.isInteger(a[k]) : typeof a[k] !== 'string' || !a[k].trim(),
    )
  )
    throw Error('Geçersiz araç veya alan.')
  const schema = tools.find((t) => t.name === name)!.inputSchema
  for (const [k, value] of Object.entries(a)) {
    if (!Object.hasOwn(schema.properties, k)) throw Error('Bilinmeyen alan.')
    if (k !== 'version' && typeof value !== 'string') throw Error('Metin bekleniyor.')
  }
  setup(s)
  if (!reads.has(s)) reads.set(s, new Map())
  const contexts = reads.get(s)!
  if (name === 'get_context' || name === 'get_plan') {
    const result = name === 'get_plan' ? plan(s, project) : workflow(s, project, name, a)
    contexts.set(project, new Map())
    return result
  }
  if (Object.hasOwn(workflowSpecs, name)) return workflow(s, project, name, a)
  if (name === 'start_task' && mode(s, project) === 'Planlama')
    throw Error('Planlama modunda çalışma başlatılamaz.')
  const get = (id: string) => s.get(project, id)
  if (name === 'get_next_task')
    return (
      plan(s, project).find((i) => i.kind === 'task' && i.status === 'pending' && ready(s, i.id)) ??
      null
    )
  if (name.startsWith('create_')) {
    const parent = get(name === 'create_phase' ? project : a.parent)
    const kinds: Record<string, Item['kind']> = {
      create_phase: 'project',
      create_sprint: 'phase',
      create_task: 'sprint',
    }
    if (parent.kind !== kinds[name]) throw Error('Geçersiz üst kayıt.')
    return s.create(parent, a.title, a.description, a.criteria)
  }
  const i = get(a.id)
  if (name === 'plan_manager.update_plan')
    return s.edit(
      { ...i, version: a.version },
      {
        title: a.title,
        description: a.description ?? i.description,
        criteria: a.criteria ?? i.criteria,
      },
    )
  if (i.kind !== 'task') throw Error('Görev bekleniyor.')
  switch (name) {
    case 'get_task':
      contexts.get(project)?.set(i.id, i.version)
      return { ...i, design: taskDesign(s, i) }
    case 'report_progress':
    case 'submit_review':
      return transaction(s.db, () => {
        const run = active(s, i)
        if (!run || run.source !== 'MCP' || run.id !== a.run)
          throw Error('Aktif MCP denemesi gerekli.')
        const reports = s.all<{ summary: string }>(
          "SELECT summary FROM activity WHERE run=? AND tool='update_plan' AND source='MCP' AND result='completed' ORDER BY rowid",
          run.id,
        )
        const previous: { step: string; status: string }[] = JSON.parse(
          reports.at(-1)?.summary ?? '[]',
        )
        if (name === 'submit_review') {
          if (
            previous.length < 2 ||
            !previous.every((x) => x.status === 'done') ||
            !reports.some((r) =>
              JSON.parse(r.summary).some((x: { status: string }) => x.status === 'running'),
            )
          )
            throw Error(
              'Önce report_progress ile ara ilerlemeyi ve tüm adımların tamamlandığını bildirin.',
            )
          return permitted(s, i.id, 'review', () => finish(s, i, 'review', [], a.note))
        }
        const steps = readPlan({ plan: JSON.parse(a.steps) })
        if (!steps || steps.length < 2 || new Set(steps.map((x) => x.step)).size !== steps.length)
          throw Error('En az iki farklı adım gerekli.')
        const done = steps.filter((x) => x.status === 'done').length
        const last = previous.filter((x) => x.status === 'done').length
        if (
          previous.length &&
          (previous.length !== steps.length || previous.some((x, n) => x.step !== steps[n].step))
        )
          throw Error('Adım adları ve sırası değişemez.')
        if (
          steps.some(
            (x, n) => x.status !== (n < done ? 'done' : n === done ? 'running' : 'pending'),
          ) ||
          (!previous.length ? done !== 0 : done < last || done > last + 1)
        )
          throw Error(
            'İlk bildirimde ilk adım in_progress, kalanlar pending olmalı. Her çağrıda bir adımı tamamlayıp sıradakini in_progress yapın.',
          )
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
        if (!result.changes) throw Error('Deneme sona erdi.')
        return steps
      })
    case 'get_task_history':
      return history(s, i)
    case 'start_task': {
      const seen = contexts.get(project)
      if (seen?.get(i.id) !== i.version)
        throw Error('Önce get_context ile planı, ardından get_task ile güncel görevi okuyun.')
      if (i.status === 'done' || i.status === 'review')
        throw Error('İnceleme veya kabul sonrasında insan kararı gerekli.')
      const result = permitted(s, i.id, 'start', () => start(s, i, 'MCP', a.session, a.turn))
      seen.set(i.id, get(i.id).version)
      return result
    }
    case 'block_task':
      if (active(s, i)?.source !== 'MCP') throw Error('Aktif MCP denemesi gerekli.')
      return finish(s, i, 'blocked', [], a.note)
    case 'add_task_note': {
      const run = active(s, i)
      if (!run) throw Error('Aktif çalışma yok.')
      note(s, run.id, a.note)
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
    throw Error('Aynı isimli başka bir MCP kaydı var.')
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
              throw Error('Yalnız seçili görev için izin verildi.')
            s.get(project, project)
            const value = call(s, project, msg.params.name, msg.params.arguments ?? {})
            result = { content: [{ type: 'text', text: JSON.stringify(value) }] }
          } catch (e) {
            result = { isError: true, content: [{ type: 'text', text: String(e) }] }
          }
        } else throw Error('Bilinmeyen yöntem.')
        console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
      } catch (e) {
        console.log(
          JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: String(e) } }),
        )
      }
    })
    .on('close', () => s.dispose())
}
