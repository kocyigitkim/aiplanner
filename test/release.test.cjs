const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store, key } = require('../out/store'),
  { start, finish, plan } = require('../out/tasks'),
  { set, reserve, editedDraft, duplicates, applyDraft } = require('../out/studio'),
  { workflow, recordImport, versions } = require('../out/workflow')
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-release-')),
    db = path.join(dir, 'db'),
    s = new Store(db),
    p = s.project(dir, 'demo')
  t.after(() => {
    if (s.db.isOpen) s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { dir, db, s, p }
}
const row = {
  ref: 'a',
  title: 'İŞ',
  phase: 'A',
  sprint: 'B',
  criteria: ['ok'],
  minutes: 1,
  tests: 'node',
  after: [],
}
test('draft refs, Turkish matching, guarded undo', (t) => {
  const { s, p } = fixture(t)
  const rows = editedDraft(JSON.stringify([row, { ...row, ref: 'b', after: ['a'], title: 'iş' }]))
  assert.equal(duplicates(s, p.id, rows)[1], '#0')
  assert.throws(() => editedDraft(JSON.stringify(rows.reverse())))
  recordImport(s, p.id, 'AI', () => applyDraft(s, p, rows.reverse()))
  const id = versions(s, p.id)[0].id
  workflow(s, p.id, 'undo_plan', { id })
  assert.equal(plan(s, p.id).filter((x) => x.kind === 'task').length, 0)
})
test('parallel budget is released on cancellation', (t) => {
  const { s, p } = fixture(t),
    [a, b] = applyDraft(s, p, [row, { ...row, title: 'b' }])
  set(s, a.parent, 'tokens', '100')
  for (const i of [a, b]) set(s, i.id, 'tokens', '60')
  const begin = (i) => reserve(s, i, () => start(s, i, 'App Server'))
  begin(a)
  assert.throws(() => begin(b), /budget/)
  finish(s, s.get(p.id, a.id), 'cancelled')
  begin(b)
})
test('approved design invalidated by change, evidence required', (t) => {
  const { s, p } = fixture(t),
    { approve, system } = require('../out/standards')
  set(s, p.id, 'designSkills', 'off')
  const [i] = applyDraft(s, p, [{ ...row, ui: true }], 'A')
  approve(s, i)
  set(s, p.id, 'designRules', 'changed')
  assert.throws(() => start(s, i, 'local'), /design/i)
  approve(s, i)
  start(s, i, 'local')
  assert.throws(() => finish(s, s.get(p.id, i.id), 'done', ['ok']), /Approve the design for this run/)
  assert.throws(() => system('.', '{}'))
})
for (const v of [4, 5])
  test('upgrade and restore v' + v, (t) => {
    const { s, db, p } = fixture(t),
      [a, b] = applyDraft(s, p, [row, { ...row, title: 'B', after: [0] }])
    start(s, a, 'local')
    finish(s, s.get(p.id, a.id), 'done', ['preuve'])
    if (v === 4)
      s.db.exec(
        'DROP TABLE preferences;DROP INDEX attempts;DROP INDEX events_by_run;DROP INDEX run_checks;DROP INDEX run_proofs;PRAGMA user_version=4',
      )
    s.db.exec("VACUUM INTO '" + db + ".copy'")
    s.dispose()
    for (const file of [db, db + '.copy']) {
      const r = new Store(file)
      try {
        assert.equal(r.get(p.id, a.id).status, 'done')
        assert.equal(r.all('select proof from proofs')[0].proof, 'preuve')
        assert.equal(r.all('select task from dependencies')[0].task, b.id)
        assert.deepEqual(r.all('pragma foreign_key_check'), [])
        assert.equal(r.all('pragma quick_check')[0].quick_check, 'ok')
        assert.equal(r.all('pragma integrity_check')[0].integrity_check, 'ok')
      } finally {
        r.dispose()
      }
    }
  })
test('anonymous hook aliases and lifecycle', () => {
  const { normalize } = require('../out/hooks')
  const event = normalize({
    timestamp: '2026-01-01',
    hook_event_name: 'PostToolUse',
    session_id: 's',
    turn_id: 't',
    call_id: 'a',
    tool_name: 'exec_command',
    exit_code: 0,
  })
  assert.deepEqual([event.turn, event.call, event.code], ['t', 'a', 0])
})
test('dependency conflicts include the end date and handle missing dates', (t) => {
  const { s, p } = fixture(t),
    [a, b] = applyDraft(s, p, [row, { ...row, sprint: 'Next', after: [0] }])
  const show = () => require('../out/roadmap').roadmap(s, p, plan(s, p.id))
  assert.match(show(), /No date/)
  set(s, a.parent, 'range', '2026-01-01/2026-01-02')
  set(s, b.parent, 'range', '2026-01-02/2026-01-03')
  assert.match(show(), /Conflict · B → Next/)
  set(s, b.parent, 'range', '2026-01-03/2026-01-04')
  assert.doesNotMatch(show(), /Conflict/)
  set(s, b.parent, 'range', '')
  assert.match(show(), /No date/)
})
test('skipping repeated tasks preserves dependencies and project boundaries', (t) => {
  const { s, p } = fixture(t),
    [a] = applyDraft(s, p, [row])
  const rows = [
    { ...row, title: ' iş ' },
    { ...row, title: 'next', after: [0] },
  ]
  const matches = duplicates(s, p.id, rows)
  assert.equal(matches[0], a.id)
  applyDraft(s, p, rows, '', matches)
  assert.equal(s.all('select prerequisite from dependencies')[0].prerequisite, a.id)
  assert.equal(duplicates(s, s.project(process.cwd(), 'other').id, rows)[0], undefined)
})
test('safe comparison uses escaped labels and rejects arbitrary controls', () => {
  const { designPreview } = require('../out/screen')
  assert.doesNotMatch(
    designPreview('<script>', '<img>', [{ type: 'ticket', label: '<svg>' }]),
    /<script>|<img>|<svg>/,
  )
  assert.throws(() => designPreview('', '', [{ type: 'script', label: 'a' }]))
})
test('retry report retains failure, current evidence and count', (t) => {
  const { s, p } = fixture(t),
    [a] = applyDraft(s, p, [row])
  const { check } = require('../out/review')
  const first = start(s, a, 'local')
  check(s, first, 'failed-test', 1, 10)
  const second = start(s, s.get(p.id, a.id), 'local')
  check(s, second, 'fixed-test', 0, 12)
  finish(s, s.get(p.id, a.id), 'done', ['current'])
  const text = require('../out/board').report(s, p)
  assert.match(text, /Retries · 1[\s\S]*failed-test[\s\S]*fixed-test[\s\S]*current/)
})
test('design rules preserve existing project and prevent outside references', (t) => {
  const { dir, s, p } = fixture(t)
  const { defaults, system, designFindings } = require('../out/standards'),
    { setting } = require('../out/studio')
  const file = 'controls.ts'
  fs.writeFileSync(path.join(dir, file), '')
  const data = {
    ...defaults,
    components: ['button', 'card'].map((name) => ({
      name,
      source: file,
      variants: ['normal'],
      usage: 'panel',
    })),
  }
  set(s, p.id, 'designRules', 'prior')
  set(s, p.id, 'system', system(dir, JSON.stringify(data)))
  assert.equal(setting(s, s.project(process.cwd(), 'other').id, 'system'), '')
  assert.equal(setting(s, p.id, 'designRules'), 'prior')
  assert.throws(() => system(dir, JSON.stringify({ ...data, spacing: [-1] })))
  fs.symlinkSync(process.execPath, path.join(dir, 'leave'))
  assert.throws(() =>
    system(
      dir,
      JSON.stringify({ ...data, components: [{ ...data.components[0], source: 'leave' }] }),
    ),
  )
  assert.throws(() => system(dir, JSON.stringify({ ...data, references: ['missing.png'] })))
  const diff = '+++ b/view.tsx\n+<Button color="#abcdef"/>'
  for (const mode of ['Locked', 'Redesign', 'Adaptive'])
    assert.ok(designFindings(diff, data, mode).issues.length)
  for (const mode of ['Strict', 'Creative']) assert.ok(designFindings(diff, data, mode).review)
})
test('attempt scope cannot inherit a changed design or visual proof', (t) => {
  const { s, p } = fixture(t),
    { approve, signature } = require('../out/standards')
  set(s, p.id, 'designSkills', 'off')
  const [a] = applyDraft(s, p, [{ ...row, ui: true }], 'screen')
  assert.throws(() => start(s, a, 'local'))
  approve(s, a)
  const r = start(s, a, 'local')
  set(s, a.id, 'visual:' + r.id, signature(s, a))
  set(s, p.id, 'designRules', 'changed')
  approve(s, a)
  assert.throws(() => finish(s, s.get(p.id, a.id), 'done', ['x']), /new run/)
  finish(s, s.get(p.id, a.id), 'failed')
  start(s, s.get(p.id, a.id), 'local')
  assert.throws(() => finish(s, s.get(p.id, a.id), 'done', ['x']), /Approve the design for this run/)
})
