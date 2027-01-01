const test = require('node:test'),
  a = require('node:assert/strict'),
  fs = require('node:fs'),
  { filePlan } = require('../out/projectLayout')
test('PM-209 detect local conventions without creating files', (t) => {
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'layout-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const plan = (...files) =>
    filePlan(root, [{ role: 'tester', files, reason: 'Verify the entry point.' }])
  plan('tests/a.ts')
  a.deepEqual(fs.readdirSync(root), [])
  for (const [k, f] of [
    ['one', 'tests'],
    ['two', 'spec'],
  ]) {
    fs.mkdirSync(root + '/' + k + '/' + f, { recursive: true })
    fs.writeFileSync(root + '/' + k + '/package.json', '{"main":"index.js"}')
  }
  const rows = plan('one/tests/a.js', 'two/spec/b.js')
  a.deepEqual(
    rows.map((r) => r.tests),
    [['tests'], ['spec']],
  )
  a.deepEqual(rows[0].entries, ['index.js'])
  fs.mkdirSync(root + '/two/tests')
  a.throws(() => plan('two/new.test.js'), /tests or spec/)
})
