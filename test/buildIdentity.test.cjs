const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { buildId, inventory, verifiedBuild } = require('../out/buildIdentity')
const root = path.join(__dirname, '..')
function copy(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-inventory-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const name of [...inventory(root).reverse(), 'out/build.json']) {
    const target = path.join(dir, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(root, name), target)
  }
  return dir
}

test('PM-111 File order and location do not change the build ID', (t) => {
  const dir = copy(t)
  const id = verifiedBuild(root)
  assert.match(id, /^[a-f0-9]{64}$/)
  assert.equal(verifiedBuild(dir), id)
  const manifest = path.join(dir, 'package.json')
  const json = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  json.__metadata = { installedTimestamp: 123 }
  fs.writeFileSync(manifest, JSON.stringify(json, null, '\t'))
  assert.equal(verifiedBuild(dir), id)
  fs.writeFileSync(manifest, JSON.stringify({ ...json, version: '0.0.1' }))
  assert.equal(verifiedBuild(dir), undefined)
  fs.copyFileSync(path.join(root, 'package.json'), manifest)
  for (const file of ['out/mcp.js', 'media/report.css']) {
    fs.appendFileSync(path.join(dir, file), ' ')
    assert.notEqual(buildId(dir), id)
    assert.equal(verifiedBuild(dir), undefined)
    fs.copyFileSync(path.join(root, file), path.join(dir, file))
  }
})
test('PM-111 Stop if a required guide or design module is missing', (t) => {
  const dir = copy(t)
  for (const name of [
    'designCompliance',
    'designMemory',
    'designRegistry',
    'skillCatalog',
    'skillEvidence',
    'skillProfile',
    'skillSelection',
    'visualRegression',
  ]) {
    const file = 'out/' + name + '.js'
    fs.unlinkSync(path.join(dir, file))
    assert.throws(() => buildId(dir), /Missing runtime module/)
    fs.copyFileSync(path.join(root, file), path.join(dir, file))
  }
})
