import { languages } from './i18n/translator'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const required = [
  'extension',
  'i18n/index',
  'i18n/formatter',
  'i18n/translator',
  'i18n/locale',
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
  const folders = ['out', 'media', 'l10n', 'out/i18n', 'media/i18n']
  for (const dir of folders) {
    if (!lstatSync(join(root, dir)).isDirectory()) throw Error('Check the directory: ' + dir)
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (entry.isDirectory() && folders.includes(dir + '/' + entry.name)) continue
      if (dir === 'out' && entry.name === 'build.json' && entry.isFile()) continue
      if (dir.startsWith('out') && !entry.name.endsWith('.js')) throw Error('Check the module: ' + entry.name)
      if ((dir === 'l10n' || dir === 'media/i18n') && !entry.name.endsWith('.json'))
        throw Error('Check the language file: ' + entry.name)
      if (!entry.isFile()) throw Error('Expected a regular file in ' + dir + '.')
      files.push(dir + '/' + entry.name)
    }
  }
  for (const name of required) {
    if (!files.includes('out/' + name + '.js')) throw Error('Missing runtime module: ' + name)
  }
  const catalogs = ['media/i18n.js']
  for (const code of languages) {
    const suffix = code === 'en' ? '' : '.' + code
    const file = 'package.nls' + suffix + '.json'
    if (!lstatSync(join(root, file)).isFile()) throw Error('Expected a regular file: ' + file)
    files.push(file)
    catalogs.push('media/i18n/' + code + '.json', 'l10n/bundle.l10n' + suffix + '.json')
  }
  for (const file of catalogs) {
    if (!files.includes(file)) throw Error('Missing language resource: ' + file)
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
