const test = require('node:test'),
  assert = require('node:assert/strict'),
  { checkProof, readChecks } = require('../out/githubLinks')
test('Only the exact head and repository can verify a proof', async () => {
  const sha = 'a'.repeat(40),
    proof = { sha, criteria: ['Keep the value.'] }
  const client = {
    repo: 'a/b',
    get: async () => ({ body: { id: 1, full_name: 'a/b' } }),
    pages: async (path) =>
      path.includes('annotations')
        ? [{ path: 'src/a.ts', start_line: 12 }]
        : ['success', 'failure', 'cancelled', null].map((conclusion, id) => ({
            id,
            head_sha: sha,
            name: 'unit',
            status: conclusion ? 'completed' : 'queued',
            conclusion,
            output: { annotations_count: id === 1 ? 1 : 0 },
          })),
  }
  const rows = await readChecks(client, 1, sha)
  assert.deepEqual(
    rows.map((x) => x.status),
    ['Passed', 'Failed', 'Cancelled', 'Pending'],
  )
  assert.deepEqual(checkProof([rows[0]], 1, sha, proof).verified, proof.criteria)
  assert.equal(checkProof([rows[0]], 1, 'b'.repeat(40), proof).verified.length, 0)
  assert.equal(checkProof([rows[0]], 2, sha, proof).verified.length, 0)
  assert.equal(checkProof([rows[2]], 1, sha, proof).verified.length, 0)
  const result = checkProof(rows, 1, sha, proof)
  assert.equal(result.verified.length, 0)
  assert.deepEqual(result.rows[1].annotations, [{ path: 'src/a.ts', line: 12 }])
})

test('A direct commit check cannot verify task criteria', () => {
  const { checkLines } = require('../out/githubLinks'),
    sha = 'a'.repeat(40)
  const passed = { repo: 1, sha, id: 7, name: 'test', annotations: [], status: 'Passed' }
  const empty = checkLines([], 1, sha, { sha, criteria: ['Check the files.'] })
  assert.match(empty.join('\n'), /no check runs/)
  assert.equal(empty[0], 'Verified criteria · 0')
  const direct = checkLines([passed], 1, sha)
  assert.equal(direct[0], 'Verified criteria · 0')
  assert.match(direct[1], /Passed · Current/)
})
