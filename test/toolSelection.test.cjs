const test = require('node:test'),
  assert = require('node:assert/strict')
const { taskTools } = require('../out/workContext')
const { Store } = require('../out/store'),
  { call } = require('../out/mcp')
const fs = require('node:fs')
test('Use local reads only for bounded work with known risk', () => {
  const scope = { risk: 'Medium', proposed: ['a', 'b', 'c', 'c'] }
  const steps = ['edit', 'test', 'validate']
  assert.match(taskTools(steps, scope), /Small task.*Skip get_file_context and test_evidence/)
  for (const [plan, impact] of [
    [undefined, scope],
    [steps, { ...scope, risk: 'High' }],
    [steps, { ...scope, risk: 'Unknown' }],
    [steps, { ...scope, proposed: ['a', 'b', 'c', 'd'] }],
    [steps.concat('extra'), scope],
  ]) {
    assert.match(taskTools(plan, impact), /Large task.*once per file.*1024.*Keep failures in full/)
  }
})
test('Return one bounded batch with explicit misses and a scoped digest', (t) => {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-tools-')),
    s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const p = s.project(root, 'Books'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  const { id } = s.create(sp, 'View', 'Expected files · view.js')
  fs.writeFileSync(
    root + '/view.js',
    'function a(){return b()}\nfunction b(){return 1}\nfunction c(){return "' +
      'x'.repeat(9000) +
      '"}',
  )
  const read = (symbol, sourceDigest) =>
    call(s, p.id, 'get_file_context', {
      id,
      path: 'view.js',
      symbol,
      ...(sourceDigest ? { sourceDigest } : {}),
    }).source
  const batch = read('a, b,a,absent,c')
  assert.deepEqual(
    batch.functions.map((f) => f.symbol),
    ['a', 'b', 'absent', 'c'],
  )
  assert.equal(batch.functions[0].text, read('a').text)
  assert.equal(batch.functions[2].incomplete, true)
  assert.equal(batch.functions[3].truncated, true)
  assert.ok(batch.functions.map((f) => f.text).join('').length <= 8192)
  assert.ok(read('a, b,a,absent,c', batch.digest).unchanged)
  assert.ok(read('a,b', batch.digest).functions)
  assert.throws(() => read('a,b,c,d,e,f,g,h,i'))
  assert.throws(() => read('a,,b'))
  assert.match(call(s, p.id, 'get_context', { work: id }).task.toolPlan, /Large task/)
  assert.ok(!call(s, p.id, 'get_task', { id }).toolPlan)
})

test('Select tools in the work response without changing approval or progress', (t) => {
  const s = new Store(':memory:')
  t.after(() => s.dispose())
  const folder = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-scope-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const p = s.project(folder, 'Books'),
    sp = s.create(s.create(p, 'Phase'), 'Sprint')
  const criteria = 'The list has two books.|The title order stays the same.'
  const { taskDescription } = require('../out/planScope')
  for (const count of [2, 3]) {
    const steps = ['1. Read the files.', '2. Update the filter.', '3. Add a regression test.']
      .slice(0, count)
      .join(' ')
    const scope = {
      ...require('./planFixture.cjs'),
      files: 'Edit raf.js.',
      implementationSteps: steps,
    }
    const { id } = s.create(sp, 'Task ' + count, taskDescription(scope, '', criteria), criteria)
    const work = call(s, p.id, 'get_context', { work: id }).task
    assert.ok(work.toolPlan.startsWith(count === 2 ? 'Small' : 'Large'))
    assert.equal(work.toolPlan, call(s, p.id, 'get_task', { id, bundle: 'work' }).toolPlan)
    assert.equal(work.approvedSteps.length, count + 1)
    assert.equal(work.description.split('\n').length, 17)
    assert.ok(work.reviewInstructions)
    assert.equal(s.get(p.id, id).status, 'pending')
  }
})

test('Group known steps only when the client can check each edit and report', () => {
  const steps = ['first', 'second', 'third', 'validate']
  const plan = (risk, actions = steps) => taskTools(actions, { risk, proposed: ['a.js'] })
  for (const risk of ['Low', 'Medium']) {
    assert.match(plan(risk), /client supports scripts.*one script for the 3 steps/)
    assert.match(plan(risk), /check success.*verify report_progress before the next edit/)
    assert.match(plan(risk), /Stop on any error or new decision.*After all reports succeed/)
    assert.match(plan(risk), /Keep failures in full.*Submit evidence separately/)
  }
  for (const risk of ['High', 'Unknown']) assert.match(plan(risk), /Use separate edits/)
  assert.match(taskTools(undefined, { risk: 'Low', proposed: [] }), /Use separate edits/)
  assert.doesNotMatch(plan('Low', steps.slice(1)), /one script/)
})

test('Include only adjacent headers that fit the remaining source budget', (t) => {
  const { sourceContext } = require('../out/sourceContext')
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-lines-'))
  const s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const p = s.project(dir, 'Books')
  const item = s.create(
    s.create(s.create(p, 'Phase'), 'Sprint'),
    'View',
    'Expected files · view.js',
  )
  const first = 'function a() {}'
  const header = 'function b(x) {'
  const file = dir + '/view.js'
  const read = (limit, names = 'a,missing') =>
    sourceContext(s, s.get(p.id, item.id), 'view.js', names, undefined, limit)
  fs.writeFileSync(file, [first, '', header, '  return x', '}'].join('\n'))
  const total = first.length + header.length
  assert.deepEqual(read(total).anchors, [{ line: 3, text: header }])
  assert.equal(read(total - 1).anchors, undefined)
  assert.equal(read(200, 'a,b').anchors, undefined)
  assert.equal(read(200, 'a').anchors, undefined)
  assert.equal(read(5).functions[0].truncated, true)
  fs.writeFileSync(file, first + '\nfunction b(x = "private") {\n}')
  assert.equal(read(200).anchors, undefined)
})

test('Keep three progress reports for a single source file and a named test step', () => {
  const steps = ['Edit a.js.', 'Use the filter.', 'Add tests in tests/filter.test.js.', 'Validate.']
  const proposed = ['a.js', 'tests/helper.js', 'tests/filter.test.js']
  assert.match(taskTools(steps, { risk: 'Medium', proposed }), /^Small/)
  for (const risk of ['Unknown', 'High'])
    assert.match(taskTools(steps, { risk, proposed }), /^Large/)
  for (const files of [['a.js', 'b.js', proposed[2]], [...proposed, 'tests/b.js'], ['a.js']])
    assert.match(taskTools(steps, { risk: 'Low', proposed: files }), /^Large/)
  assert.match(taskTools([...steps, 'Validate.'], { risk: 'Low', proposed }), /^Large/)
  assert.match(taskTools(steps.with(2, 'Edit the form.'), { risk: 'Low', proposed }), /^Large/)
})

test('Group small edits without combining reports or bypassing validation', () => {
  const proposed = ['app.js', 'tests/search.test.js']
  const steps = ['Add a filter.', 'Apply it.', 'Add tests in tests/search.test.js.', 'Validate.']
  for (const risk of ['Low', 'Medium']) {
    for (const count of [2, 3]) {
      const plan = taskTools(steps.slice(3 - count), { risk, proposed })
      assert.match(plan, /^Small task.*fresh compact run with script support/)
      assert.match(plan, /Verify the run ID and compact mode.*same call, read/)
      assert.ok(plan.includes('single script for all ' + count + ' edits'))
      assert.match(
        plan,
        /await its patch.*Check success.*await report_progress.*Check completed and next/,
      )
      assert.ok(plan.includes('Only after confirmation of step ' + count))
      assert.match(plan, /all required checks.*Inspect the results.*separate submit_review/)
      assert.match(plan, /Stop on any error.*Never repeat a confirmed step/)
    }
  }
  for (const risk of ['High', 'Unknown'])
    assert.doesNotMatch(taskTools(steps, { risk, proposed }), /single script/)
})

test('Read a bounded source batch at start and roll back a failed read', (t) => {
  const folder = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pm-start-'))
  const s = new Store(':memory:')
  t.after(() => {
    s.dispose()
    fs.rmSync(folder, { recursive: true, force: true })
  })
  fs.writeFileSync(folder + '/app.js', 'function one(){return two()}\nfunction two(){return 2}')
  const p = s.project(folder, 'Books')
  const sprint = s.create(s.create(p, 'Phase'), 'Sprint')
  const scope = { ...require('./planFixture.cjs'), files: 'Edit app.js.' }
  const criteria = 'Show one result.|Keep the count.'
  const { id } = s.create(
    sprint,
    'Read',
    require('../out/planScope').taskDescription(scope, '', criteria),
    criteria,
  )
  const start = (args) => call(s, p.id, 'start_task', { id, progress: 'compact', ...args })
  const input = { path: 'app.js', symbol: 'one,two' }
  assert.throws(() => start(input), /get_context/)
  call(s, p.id, 'get_context', { work: id })
  assert.throws(() => start({ path: 'app.js' }), /both path and symbol/)
  assert.throws(() => start({ ...input, path: 'other.js' }), /expected source file/)
  assert.equal(s.get(p.id, id).status, 'pending')
  assert.equal(s.all('SELECT * FROM runs').length, 0)
  const result = start(input)
  assert.equal(result.progress, 'compact')
  assert.equal(result.source, 'MCP')
  assert.equal(result.sourceContext.functions[1].text, 'function two(){return 2}')
  assert.equal(s.get(p.id, id).status, 'running')
  assert.deepEqual(call(s, p.id, 'report_progress', { id, run: result.id, steps: '1' }), {
    completed: 1,
    next: 2,
  })
})
