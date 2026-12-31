const test = require('node:test'),
  assert = require('node:assert/strict'),
  { analyze } = require('../out/memoryImpact')
const preview = (imports, path, rows = []) =>
  analyze({ id: 'task', description: '', title: '' }, rows, { imports, unresolved: {} }, [path])
    .architecture
test('A chain has a direct and indirect effect in either direction', () => {
  const g = { a: ['b'], b: ['c'], c: [] }
  for (const p of ['a', 'c'])
    assert.deepEqual(
      preview(g, p).nodes.map((n) => n.depth),
      [0, 1, 2],
    )
  g.c = ['a']
  assert.equal(preview(g, 'a').nodes.length, 3)
  assert.equal(preview({ a: [] }, 'a').nodes.length, 1)
})
test('A preview stops at 100 nodes and leaves the records unchanged', () => {
  const rows = Object.freeze([]),
    g = Object.fromEntries(
      Array.from({ length: 101 }, (_, i) => ['p' + i, i ? ['p' + (i - 1)] : []]),
    )
  const result = preview(g, 'p0', rows)
  assert.equal(result.nodes.length, 100)
  assert.equal(result.truncated, true)
  assert.equal(rows.length, 0)
})
test('The preview labels inferred paths and verified references', () => {
  const paths = ['a', 'b', 'c'].map((path) => ({ path }))
  const result = preview({ a: [], b: [], c: [] }, 'a', [
    {
      task: 't',
      state: 'Verified',
      symbols: paths.slice(0, 2),
      files: paths,
      evidence: ['Passed · npm test'],
    },
  ])
  assert.deepEqual(
    result.nodes.map((n) => n.link),
    ['Source', 'Verified reference', 'Inferred from task'],
  )
  assert.deepEqual(result.checks, ['Passed · npm test'])
})
test('The first report tab includes the file change preview and decision history', () => {
  const { memoryReport } = require('../out/memoryReport')
  for (const [category, label] of [
    [undefined, 'File change preview'],
    ['Decisions', 'Source history'],
  ]) {
    const html = memoryReport({
      category,
      sections: [[label, ['Review <file>']]],
      files: [],
      summary: ['Check'],
      requirements: [],
      related: [],
      evidence: [],
    })
    assert.ok(html.split('<div class=stack hidden>')[0].includes('Review &lt;file&gt;'))
  }
})
