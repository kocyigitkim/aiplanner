const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { execFileSync } = require('node:child_process')
const { Store, migrate } = require('../out/store')
test('migration rollback, reopen and multi-root worktree isolation', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const a = path.join(root, 'a', 'demo'),
    b = path.join(root, 'b', 'demo'),
    c = path.join(root, 'c', 'demo')
  for (const p of [a, b]) fs.mkdirSync(p, { recursive: true })
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: a,
      env: { HOME: root, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' },
    })
  git('init', '-q')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=pm@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'base',
  )
  git('worktree', 'add', '--detach', '-q', c)
  const db = path.join(root, 'data.sqlite')
  let s = new Store(db)
  const projects = [a, b, c].map((p) => s.project(p, 'demo'))
  assert.equal(new Set(projects.map((x) => x.id)).size, 3)
  const phase = s.create(projects[0], 'Faz')
  assert.throws(() => migrate(s.db, ['', '', '', '', '', 'CREATE TABLE partial(x); BAD SQL']))
  assert.equal(s.all('PRAGMA user_version')[0].user_version, 5)
  assert.throws(() => s.all('SELECT * FROM partial'))
  s.dispose()
  s = new Store(db)
  assert.equal(s.get(s.project(a, 'demo').id, phase.id).title, 'Faz')
  for (const p of projects.slice(1)) {
    assert.equal(s.list(p.id).length, 1)
    assert.throws(() => s.get(p.id, phase.id))
  }
  s.dispose()
})
