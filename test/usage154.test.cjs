const test = require('node:test'),
  assert = require('node:assert/strict')
const { reuseSections: f } = require('../out/workContext')
test('Scope section hashes to task, project and content', () => {
  const data = () => ({ id: 't', impact: { risk: 'Low' }, memory: [1] })
  const { sections } = f('p', data(), 'new')
  assert.deepEqual(f('p', data(), sections).impact, { unchanged: true })
  assert.deepEqual(f('p', { ...data(), impact: { risk: 'High' } }, sections).impact, {
    risk: 'High',
  })
  assert.deepEqual(f('q', data(), sections).memory, [1])
  assert.deepEqual(f('p', { ...data(), id: 'u' }, sections).memory, [1])
})
