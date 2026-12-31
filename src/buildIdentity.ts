import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const required = [
  'extension',
  'mcp',
  'designCompliance',
  'designMemory',
  'designRegistry',
  'skillCatalog',
  'skillEvidence',
  'skillProfile',
  'skillSelection',
  'visualRegression',
]
const record = 'out/build.json'

export function inventory(root: string) {
  const files = ['package.json']
  for (const dir of ['out', 'media']) {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (dir === 'out' && !entry.name.endsWith('.js')) continue
      if (!entry.isFile()) throw Error('Expected a regular file in ' + dir + '.')
      files.push(dir + '/' + entry.name)
    }
  }
  for (const name of required) {
    if (!files.includes('out/' + name + '.js')) throw Error('Missing runtime module: ' + name)
  }
  return files.sort()
}

function manifestBytes(bytes: Buffer) {
  const manifest = JSON.parse(bytes.toString('utf8'))
  delete manifest.__metadata
  return Buffer.from(JSON.stringify(manifest))
}

export function buildId(root: string) {
  const hash = createHash('sha256')
  for (const file of inventory(root)) {
    const contents = readFileSync(join(root, file))
    // VS Code reformats the manifest and adds installation data.
    const data = file === 'package.json' ? manifestBytes(contents) : contents
    hash.update(JSON.stringify([file, data.length]) + '\n').update(data)
  }
  return hash.digest('hex')
}

export function verifiedBuild(root = join(__dirname, '..')) {
  try {
    const { id } = JSON.parse(readFileSync(join(root, record), 'utf8'))
    return typeof id === 'string' && id === buildId(root) ? id : undefined
  } catch {
    return undefined
  }
}

if (require.main === module) {
  const root = join(__dirname, '..')
  writeFileSync(join(root, record), JSON.stringify({ id: buildId(root) }) + '\n')
}
