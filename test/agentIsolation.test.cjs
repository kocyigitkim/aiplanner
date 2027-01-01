const test = require('node:test'),
  a = require('node:assert/strict'),
  fs = require('node:fs'),
  { boundary } = require('../out/agentIsolation'),
  p = require('../out/agentProfiles').defaults().roles
test('PM-208 block linked files and reviewer writes', (t) => {
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'guard-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(dir + '/tree')
  fs.writeFileSync(dir + '/outside', 'safe')
  fs.symlinkSync(dir + '/outside', dir + '/tree/link')
  const logs = [],
    get = (r) => boundary(dir + '/tree', r, p[r], ['link', 'ok'], (v) => logs.push(v))
  a.throws(() => get('frontend').apply([{ path: 'link', content: 'x' }]), /Denied/)
  a.equal(fs.readFileSync(dir + '/outside', 'utf8'), 'safe')
  get('frontend').apply([{ path: 'ok', content: 'valid' }])
  a.throws(() => get('reviewer').apply([{ path: 'ok', content: 'x' }]), /Denied/)
  a.equal(get('frontend').read('ok'), 'valid')
  a.equal(logs.length, 2)
})
