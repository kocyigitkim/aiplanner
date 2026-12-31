const test = require('node:test'),
  assert = require('node:assert/strict'),
  { analyze } = require('../out/memoryImpact')
test('The ranking retains expected files and verified symbols', () => {
  const i = { title: 'Check reset()', description: 'Expected files · src/a.ts', id: 'x' }
  const paths = ['src/a.ts', ...Array.from({ length: 11 }, (_, j) => 'src/' + j + '.ts')]
  const imports = Object.fromEntries(paths.map((p, j) => [p, [paths[(j + 1) % 12]]]))
  const row = {
    task: 'other',
    state: 'Verified',
    files: paths.map((path) => ({ path })),
    symbols: [{ path: paths[6], name: 'reset' }],
    summary: 'Private body',
    evidence: [],
  }
  const { rankedFiles: r, architecture } = analyze(i, [row], { imports, unresolved: {} })
  assert.equal(new Set(r.map((x) => x.path)).size, 10)
  assert.equal(architecture.nodes.length, 12)
  assert.equal(r[0].path, paths[0])
  assert.equal(r[1].symbol, 'reset')
  assert.ok(r.some((l) => l.reason === 'Inferred from task'))
  assert.doesNotMatch(JSON.stringify(r), /Private body/)
  assert.equal(analyze(i, [], { imports: {}, unresolved: {} }).rankedFiles[0].path, paths[0])
})
