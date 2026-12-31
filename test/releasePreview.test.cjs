const test = require('node:test'),
  assert = require('node:assert/strict'),
  { releasePreview } = require('../out/githubLinks')
test('A local preview combines two commits and retains failed checks and missing proof', async () => {
  const head = 'a'.repeat(40),
    base = 'b'.repeat(40),
    items = Object.freeze([{ kind: 'task', id: 'task', title: 'PM-130 · Preview' }])
  const client = {
    repo: 'a/b',
    get: async (p) => {
      if (p.includes('absent')) throw Error('missing')
      return { body: p ? { sha: p.includes(head) ? head : base } : { id: 1, full_name: 'a/b' } }
    },
    pages: async (p) =>
      p.includes('compare')
        ? [head, 'c'.repeat(40)].map((sha) => ({ sha, commit: { message: 'PM-130' } }))
        : p.includes('pulls')
          ? [{ number: 5, title: 'PM-130' }]
          : [
              {
                id: 4,
                name: 'unit',
                head_sha: p.split('/')[2],
                status: 'completed',
                conclusion: 'failure',
              },
            ],
  }
  const deps = Object.freeze([{ task: 'task', prerequisite: 'old' }])
  const preview = (tag) =>
    releasePreview(
      client,
      { id: 1, date: 'today', links: [{ task: 'task', kind: 'Issue', blockedBy: ['new'] }] },
      items,
      tag,
      head,
      deps,
      () => ({ missing: true, sha: '' }),
    )
  await assert.rejects(preview('absent'), /base revision/)
  const lines = await preview('v1')
  assert.equal(lines.filter((l) => l === items[0].title).length, 1)
  assert.equal(lines.filter((l) => l.includes('/commit/')).length, 2)
  assert.equal(lines.filter((l) => l.includes('/pull/5')).length, 1)
  for (const text of ['Failed', 'Missing proof', 'Remote addition · new', 'Remote removal · old'])
    assert.ok(
      lines.some((l) => l.includes(text)),
      text,
    )
  assert.equal(deps[0].prerequisite, 'old')
})

test('A release with no task links checks repository identity at both ends of the range', async () => {
  const head = 'a'.repeat(40),
    base = 'b'.repeat(40)
  let reads = 0,
    changed = false
  const client = {
    repo: 'a/b',
    get: async (p) => ({
      body: p
        ? { sha: p.includes(head) ? head : base }
        : { id: ++reads === 2 && changed ? 2 : 1, full_name: 'a/b' },
    }),
    pages: async (p) =>
      p.includes('compare')
        ? [head, 'c'.repeat(40)].map((sha) => ({ sha, commit: { message: 'Update files.' } }))
        : [],
  }
  const preview = () =>
    releasePreview(
      client,
      { id: 1, repo: 'a/b', date: 'today', links: [] },
      [],
      base,
      head,
      [],
      () => assert.fail(),
    )
  const lines = await preview()
  assert.equal(reads, 2)
  assert.equal(lines.filter((l) => l.includes('No check results')).length, 2)
  assert.ok(lines.includes('Commits · 2 · Linked tasks · 0 · Unlinked commits · 2'))
  reads = 0
  changed = true
  await assert.rejects(preview(), /repository again/)
})
