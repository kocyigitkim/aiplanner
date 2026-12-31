const { Store } = require('../out/store'),
  { call } = require('../out/mcp'),
  { compareUsage } = require('../out/tokenBenchmark')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
function compareContext() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-comparison-')),
    s = new Store(':memory:')
  try {
    const p = s.project(dir, 'Comparison'),
      sp = s.create(s.create(p, 'Phase'), 'Sprint')
    for (let i = 0; i < 130; i++)
      s.create(
        sp,
        'Task ' + i,
        'Check the source. '.repeat(80),
        'The test passes.|The input stays intact.',
      )
    const read = (a) => call(s, p.id, 'get_context', a)
    const compact = read({}),
      full = read({ detail: 'full' }),
      hit = read({ ifDigest: compact.digest })
    const bytes = (x) => Buffer.byteLength(JSON.stringify(x))
    return {
      fullBytes: bytes(full),
      compactBytes: bytes(compact),
      repeatBytes: bytes(hit),
      sameTask: compact.continuation.next.id === full.continuation.next.id,
    }
  } finally {
    s.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
module.exports = { compareContext }
if (require.main === module) {
  const pairs = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : []
  console.log(JSON.stringify({ context: compareContext(), usage: compareUsage(pairs) }, null, 2))
}
