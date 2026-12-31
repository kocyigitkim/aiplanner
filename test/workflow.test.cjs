const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp')
function setup(t) {
  const s = new Store(':memory:'),
    p = s.project(process.cwd(), 'Raf')
  t.after(() => s.dispose())
  const run = (name, a = {}) => call(s, p.id, name, a)
  const preview = (ops) => run('preview_plan', { operations: JSON.stringify(ops) })
  const ops = [
    { op: 'add', title: 'F', ref: '@p' },
    { op: 'add', parent: '@p', ref: '@s', title: 'S' },
    {
      op: 'add',
      parent: '@s',
      title: 'T',
      ref: '@a',
      criteria: 'The search finds titles|The filter preserves records',
      scope: require('./planFixture.cjs'),
    },
    {
      op: 'add',
      parent: '@s',
      title: 'B',
      ref: '@b',
      criteria: 'The search finds titles|The filter preserves records',
      scope: require('./planFixture.cjs'),
    },
    { op: 'depends', id: '@b', ids: ['@a'] },
  ]
  return { s, p, run, preview, ops }
}
test('atomic plan, preview, merge, history, cycles and undo', (t) => {
  const { run, preview, ops } = setup(t)
  const draft = preview(ops)
  assert.equal(run('get_plan').length, 1)
  run('apply_plan', { id: draft.id })
  assert.equal(run('get_context', { detail: 'full' }).dependencies.length, 1)
  assert.equal(preview(ops).changes[0].startsWith('='), true)
  assert.throws(() => preview([...ops, { op: 'depends', id: '@a', ids: ['@b'] }]))
  assert.equal(run('get_plan').length, 5)
  assert.equal(run('plan_history').length, 2)
  run('undo_plan', { id: draft.id })
  assert.equal(run('get_plan').length, 1)
})
test('planning, queued approval, stale scope and movement', (t) => {
  const { run, preview, ops } = setup(t)
  run('apply_plan', { id: preview(ops).id })
  const [, , b, a, c] = run('get_plan')
  run('set_mode', { mode: 'Planning' })
  assert.throws(() => run('start_task', { id: a.id }))
  assert.throws(() => preview([{ op: 'edit', id: a.id, title: 'yeni' }]), /STE-100/)
  const old = preview([{ op: 'edit', id: a.id, title: 'New title' }])
  run('apply_plan', { id: preview([{ op: 'move', id: c.id, target: a.id }]).id })
  assert.equal(run('get_plan')[3].id, c.id)
  assert.throws(() => run('apply_plan', { id: old.id }))
  run('set_mode', { mode: 'Autopilot' })
  run('sprint_control', { id: b.id, action: 'start' })
  assert.equal(run('get_context', { detail: 'full' }).requests.length, 1)
  run('sprint_control', { id: b.id, action: 'pause' })
  assert.equal(run('get_context', { detail: 'full' }).requests.length, 0)
  assert.match(run('sprint_report', { id: b.id }), /0\/2/)
})

test('Read the work mode from version 0.9.0 without changing the saved value', (t) => {
  const { s, p, run } = setup(t)
  run('get_context')
  for (const [saved, label] of [
    ['Planlama', 'Planning'],
    ['Geliştirme', 'Development'],
    ['Otomatik pilot', 'Autopilot'],
  ]) {
    s.run('INSERT OR REPLACE INTO pm_modes VALUES(?,?)', p.id, saved)
    assert.equal(run('get_context', { detail: 'full' }).mode, label)
    assert.equal(s.all('SELECT mode FROM pm_modes WHERE project=?', p.id)[0].mode, saved)
  }
})

test('New task scopes must be complete and changes invalidate the preview and review', (t) => {
  const { s, p, run, preview, ops } = setup(t)
  const { set } = require('../out/studio')
  const { finish } = require('../out/tasks')
  const broken = structuredClone(ops)
  delete broken[2].scope.rules
  assert.throws(() => preview(broken), /Task rules/)
  assert.equal(run('get_plan').length, 1)
  const draft = preview(ops)
  assert.match(draft.changes[2], /Impact risk/)
  set(s, p.id, 'designRules', 'Keep native components.')
  assert.throws(() => run('apply_plan', { id: draft.id }), /changed/)
  run('apply_plan', { id: preview(ops).id })
  const task = run('get_context', { detail: 'full' }).plan.find((t) => t.title === 'T')
  const id = task.id
  assert.match(run('get_task', { id }).description, /Task rules · Do not send/)
  run('analyze_impact', { id })
  set(s, p.id, 'designRules', 'Keep native controls.')
  assert.throws(() => run('start_task', { id }), /analyze_impact/)
  run('analyze_impact', { id })
  run('start_task', { id })
  set(s, p.id, 'designRules', 'Keep existing styles.')
  assert.equal(finish(s, s.get(p.id, id), 'review').status, 'blocked')
})

test('Design and development drafts store the same scope', (t) => {
  const { s, p } = setup(t)
  const { applyDraft } = require('../out/studio')
  const { validateRows } = require('../out/planScope')
  const row = {
    ...require('./planFixture.cjs'),
    criteria: ['Find a result', 'Show an empty list'],
    title: 'Search',
    phase: 'Build',
    sprint: 'One',
    after: [],
    minutes: 30,
  }
  assert.throws(() => validateRows([{ ...row, decision: '' }]), /Decision/)
  assert.throws(() => validateRows([{ ...row, criteria: ['One'] }]), /criteria/)
  validateRows([row])
  const [a, b] = applyDraft(
    s,
    p,
    [row, { ...row, title: 'New search', ui: true, after: [0] }],
    'Native',
  )
  assert.equal(a.description, b.description)
  assert.match(a.description, /Regression tests/)
  assert.equal(require('../out/tasks').ready(s, b.id), false)
})

test('A numeric sprint from Codex gets a label before preview', () => {
  const { parseDraft } = require('../out/studio')
  const read = (sprint) =>
    parseDraft(
      JSON.stringify([
        {
          ...require('./planFixture.cjs'),
          phase: 'Integration',
          sprint,
          title: 'Check filters',
          minutes: 20,
          criteria: ['Reset search', 'Reset status'],
          after: [],
        },
      ]),
    )[0].sprint
  assert.equal(read(11), 'Sprint 11')
  assert.equal(read('Sprint 11 — Filters'), 'Sprint 11 — Filters')
  for (const bad of [0, -1, 1.1, null, {}]) assert.throws(() => read(bad))
})

test('A structured task cannot report completion or review without passing tests', (t) => {
  const { s, run, ops, preview } = setup(t)
  run('apply_plan', { id: preview(ops).id })
  const id = run('get_context', { detail: 'full' }).plan.find((x) => x.title === 'T').id
  run('get_task', { id })
  run('analyze_impact', { id })
  const args = { id, run: run('start_task', { id }).id }
  const progress = (n, testResult) =>
    run('report_progress', {
      ...args,
      ...(testResult ? { testResult } : {}),
      steps: JSON.stringify(
        run('get_task', { id }).approvedSteps.map((step, k) => ({
          step,
          status: k < n ? 'completed' : k === n ? 'in_progress' : 'pending',
        })),
      ),
    })
  progress(0)
  progress(1)
  progress(2)
  assert.throws(() => progress(3), /testResult/)
  assert.throws(() => progress(3, 'blocked'), /testResult/)
  progress(3, 'passed')
  assert.throws(() => run('submit_review', { ...args, note: 'No tests' }), /testResult/)
  s.run('INSERT INTO checks VALUES(?,?,0,1)', args.run, 'Run browser')
  assert.throws(
    () => run('submit_review', { ...args, note: 'Claimed pass', testResult: 'passed' }),
    /testResult/,
  )
  assert.equal(run('block_task', { id, note: 'Browser unavailable.' }).status, 'blocked')
})

test('Only show a plan preview that still applies to the project', (t) => {
  const { s, p, run, preview, ops } = setup(t)
  const { currentPreview } = require('../out/workflow')
  require('../out/workflow').setup(s)
  assert.equal(currentPreview(s, p.id), undefined)
  preview(ops)
  const newest = preview(ops)
  assert.equal(currentPreview(s, p.id).id, newest.id)
  run('apply_plan', { id: newest.id })
  assert.equal(currentPreview(s, p.id), undefined)
  assert.equal(run('plan_history').length, 2)
})

test('The board separates pending tasks that need a prerequisite', (t) => {
  const { s, p, run, preview, ops } = setup(t)
  run('apply_plan', { id: preview(ops).id })
  const { board } = require('../out/board')
  const html = board(s, p)
  assert.match(html, /Waiting for prerequisites/)
  assert.match(html, /data-tone="waiting".*?>B<\/span>/)
  assert.match(html, /data-tone="pending".*?>T<\/span>/)
})
