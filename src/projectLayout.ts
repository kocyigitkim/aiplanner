import { dirname, join, relative, resolve, sep } from 'node:path'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { memoryPath } from './memory'
import { boundary } from './agentIsolation'
import { defaults } from './agentProfiles'

export function layout(root: string, paths: string[]) {
  const base = realpathSync(root)
  const read = (file: string) =>
    boundary(base, 'backend', defaults().roles.backend, [file], () => {}).read(file)
  const folders = (dir: string) =>
    ['test', 'tests', '__tests__', 'spec'].filter((k) =>
      lstatSync(join(dir, k), { throwIfNoEntry: false })?.isDirectory(),
    )
  return [...new Set(paths)].map((raw) => {
    const path = memoryPath(raw),
      source = read(path)
    let dir = dirname(resolve(base, path))
    const rel = (name: string) => relative(base, join(dir, name)).split(sep).join('/')
    const manifests = ['package.json', 'pyproject.toml', 'go.mod', 'Cargo.toml']
    while (dir !== base && !manifests.some((k) => existsSync(join(dir, k)))) dir = dirname(dir)
    const manifest = manifests.find((k) => existsSync(join(dir, k)))
    const meta = manifest === 'package.json' ? JSON.parse(read(rel(manifest)) || '{}') : {}
    const tests = folders(dir)
    const imports = Array.from(
      (source || '').matchAll(/(?:from\s+|require\(|import\s+)['"]([^'"]{1,160})['"]/g),
      (m) => m[1],
    ).slice(0, 20)
    const rules = ['AGENTS.md', 'CLAUDE.md'].filter((k) => existsSync(join(dir, k))).map(rel)
    return {
      path,
      module: rel('.') || '.',
      manifest: manifest && rel(manifest),
      tests,
      imports,
      rules,
      existing: source !== null,
      entries: [meta.main, meta.module, meta.types, ...Object.keys(meta.exports || {})]
        .filter((v) => typeof v === 'string')
        .slice(0, 20),
    }
  })
}
export function filePlan(
  root: string,
  orders: { role: string; files: string[]; reason: string }[],
) {
  const map = new Map<string, string>()
  return orders.flatMap((o) =>
    layout(root, o.files).map((row) => {
      if (map.has(row.path) || !o.reason.trim())
        throw Error('Check the file owner and reason for ' + row.path)
      map.set(row.path, o.role)
      if (/(^|\/)(dist|coverage|build|out|generated)(\/|$)/.test(row.path))
        throw Error('Select a source path for ' + row.path)
      if (
        !row.existing &&
        o.role === 'tester' &&
        row.tests.length > 1 &&
        !row.tests.some((t) => row.path.split('/').includes(t))
      )
        throw Error('Select a test folder in ' + row.module + ': ' + row.tests.join(' or '))
      return { ...row, owner: o.role, reason: o.reason }
    }),
  )
}
