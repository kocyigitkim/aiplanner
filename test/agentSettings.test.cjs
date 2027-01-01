const test = require('node:test'),
  a = require('node:assert/strict'),
  { defaults } = require('../out/agentProfiles'),
  { editRole, parseProfiles } = require('../out/agentSettings')
test('PM-207 cancel the picker or change one model', async () => {
  const p = defaults(),
    before = structuredClone(p)
  const edit = (choices) =>
    editRole(
      p,
      'frontend',
      async (t, options) => {
        const choice = choices.shift()
        return choice && options.find((v) => v.startsWith(choice))
      },
      async () => '',
      async () => [{ id: 'fast', efforts: [] }],
    )
  a.equal(await edit(['model', 'fast']), undefined)
  a.deepEqual(p, before)
  const next = await edit(['model', 'fast', 'Preview'])
  before.roles.frontend.model = 'fast'
  a.deepEqual(next, before)
  a.throws(() => parseProfiles(JSON.stringify({ ...p, apiKey: 'test' })), /credentials/)
  a.throws(() => parseProfiles('{"sk-fake":1}'), /credentials/)
})
