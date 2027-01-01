const test = require('node:test'),
  a = require('node:assert/strict'),
  { backendOrder, contractReport } = require('../out/backendRole')
test('PM-211 preserve the client contract and prevent denied writes', async () => {
  const api = backendOrder(
    { 'api/books.ts': 'export function books() {' },
    { 'client.ts': "import {books} from './api/books'" },
  )
  a.deepEqual(api.apis[0].callers, ['client.ts'])
  const data = []
  const request = (allowed) => {
    if (!allowed) return { status: 403 }
    data.push(1)
    return { status: 200, body: { id: 1, title: 'Book' } }
  }
  const denied = request(false),
    writes = data.length
  const next = request(true).body
  a.equal(writes, 0)
  a.equal(next.id.toFixed(0), '1')
  a.equal(contractReport({ id: 0 }, next, denied.status, writes).ok, true)
  a.equal(contractReport({ id: 0 }, { id: '1' }, 403, 0).ok, false)
  a.equal(contractReport({ id: 0 }, next, 403, 1).ok, false)
})
