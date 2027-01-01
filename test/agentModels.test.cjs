const test = require('node:test'),
  a = require('node:assert/strict'),
  p = require('../out/agentProfiles'),
  o = require('../out/orchestrator')
const request = {
  cwd: process.cwd(),
  bin: 'codex',
  signal: new AbortController().signal,
  id: 'task',
  text: 'Check',
  update() {},
}
function mock(sent) {
  return (_bin, _dir, notify) => ({
    init: async () => {},
    close() {},
    async request(method, args) {
      if (method === 'account/read') return { account: {} }
      if (method === 'model/list')
        return {
          data: [{ id: 'secondary', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }],
        }
      sent.push(args)
      if (method === 'thread/start') return { thread: { id: 't' } }
      notify('item/completed', { threadId: 't', item: { type: 'agentMessage', text: 'ok' } })
      notify('turn/completed', { threadId: 't', turn: { id: 'z', status: 'completed' } })
      return { turn: { id: 'z' } }
    },
  })
}
test('PM-205 reject before thread creation and check fallback', async () => {
  const sent = [],
    profile = { ...p.defaults().roles.frontend, model: 'missing', effort: 'medium' }
  await a.rejects(o.codex({ ...request, profile }, mock(sent)), /supported/)
  a.equal(sent.length, 0)
  const result = await o.codex(
    { ...request, profile: { ...profile, fallback: 'secondary' } },
    mock(sent),
  )
  a.equal(result.requestedModel, 'missing')
  a.equal(result.selectedModel, 'secondary')
  a.equal(result.reportedModel, undefined)
  a.equal(sent[0].model, 'secondary')
  a.equal(sent[1].effort, 'medium')
})
