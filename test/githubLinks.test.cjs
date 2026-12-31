const test = require('node:test'),
  assert = require('node:assert/strict'),
  { github, repositoryId, syncLinks } = require('../out/githubLinks')
test('Two pages keep exact task and repository IDs. Repeated reads replace links.', async () => {
  const items = [{ id: 'task', kind: 'task', title: 'PM-124 · Task' }]
  const reads = []
  async function load(id, status = 200, cache) {
    const repo = 'a/p' + id,
      client = github(repo, 'secret', async (url, init) => {
        reads.push(init.method)
        const u = new URL(url),
          p = u.pathname.split(repo)[1]
        if (!p) return Response.json({ id, full_name: repo })
        if (status !== 200) return new Response('secret', { status })
        if (p === '/issues')
          return Response.json(
            [
              { number: 12, title: 'PM-124' },
              { number: 15, title: 'PM-1240' },
            ],
            { headers: u.searchParams.get('page') === '1' ? { link: '<other>; rel="next"' } : {} },
          )
        return Response.json([])
      })
    return syncLinks(client, await repositoryId(client), items, cache)
  }
  const a = await load(1),
    b = await load(2),
    c = await load(1, 200, a.snapshot)
  assert.notEqual(a.snapshot.id, b.snapshot.id)
  assert.equal(c.snapshot.links.length, 1)
  assert.deepEqual(a.snapshot.links, c.snapshot.links)
  const cached = await load(1, 429, a.snapshot)
  assert.equal(cached.stale, true)
  assert.equal(cached.snapshot.date, a.snapshot.date)
  await assert.rejects(
    load(1, 403),
    (e) => /permissions/.test(e.message) && !e.message.includes('secret'),
  )
  assert.ok(reads.every((m) => m === 'GET'))
  assert.ok(!JSON.stringify(a).includes('secret'))
})

test('A repository without task IDs shows counts and the next action', async () => {
  const { linkSummary } = require('../out/githubLinks')
  const client = {
    repo: 'a/b',
    get: async () => ({ body: { id: 1, full_name: 'a/b' } }),
    pages: async (path) =>
      path === '/commits'
        ? [{ sha: 'a'.repeat(40), commit: { message: 'Update the guide.' } }]
        : [],
  }
  const { snapshot } = await syncLinks(client, 1, [
    { id: 't', title: 'PM-100 · Update the guide.', kind: 'task' },
  ])
  assert.deepEqual(snapshot.links, [])
  const text = linkSummary(snapshot).join('\n')
  assert.match(text, /Issues · 0 · Pull requests · 0 · Commits · 1/)
  assert.match(text, /Task links · 0/)
  assert.match(text, /exact task ID/)
})
