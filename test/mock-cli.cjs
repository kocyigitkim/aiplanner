#!/usr/bin/env node
const send = (m) => console.log(JSON.stringify(m))
const threadId = 'demo',
  turnId = 'test'
require('node:readline')
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { id, method, params } = JSON.parse(line)
    if (method === 'initialize') send({ id, result: { userAgent: 'mock' } })
    if (method === 'thread/start') send({ id, result: { thread: { id: threadId } } })
    if (method === 'turn/start') {
      if (!params.input[0].text.includes('Dosya kaydı') || params.cwd !== process.cwd()) process.exit(1)
      send({ id, result: { turn: { id: turnId } } })
      send({ method: 'turn/started', params: { threadId, turn: { id: turnId } } })
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: { id: 'x', type: 'fileChange', status: 'completed', changes: [{ path: 'example.txt' }] },
        },
      })
      send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } })
    }
  })
