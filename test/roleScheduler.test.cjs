const test = require('node:test'),
  a = require('node:assert/strict'),
  { Reservations, develop } = require('../out/roleScheduler'),
  o = require('../out/orchestrator')
test('PM-218 reserve separate paths and skip blocked tasks', async () => {
  const jobs = ['blocked', 'one', 'two', 'shared'].map((id) => ({ id, status: 'pending' }))
  const x = o.session('project', jobs, 'Autonomous')
  x.limit = 4
  const keys = (j) => [j.id === 'shared' ? 'one' : j.id]
  const work = o.candidates(null, x, (id) => id !== 'blocked')
  const batch = o.batch(x, work, keys)
  a.deepEqual(
    batch.map((j) => j.id),
    ['one', 'two'],
  )
  const leases = new Reservations(),
    ran = []
  await Promise.all(
    batch.map(async (j) => {
      const release = leases.reserve(j.id, keys(j))
      try {
        await Promise.resolve()
        if (j.id === 'one') a.throws(() => leases.reserve('other', ['ONE']), /owner/)
        ran.push(j.id)
      } finally {
        release()
      }
    }),
  )
  a.equal(ran.length, 2)
  a.equal(leases.reserve('next', ['one'])(), true)
})
test('PM-218 assign a change through the host', async () => {
  let written = []
  const work = [
    {
      role: 'backend',
      files: ['a.ts'],
      guard: { read: () => null, apply: (v) => (written = v) },
      skills: [],
    },
  ]
  const writers = await develop(
    { work },
    async (role) => ({
      session: role,
      text: JSON.stringify({ edits: [{ path: 'a.ts', content: 'example' }] }),
    }),
    'Task',
    '',
    () => {},
  )
  a.equal(written[0].content, 'example')
  a.ok(writers.has('backend'))
})
