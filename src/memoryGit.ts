import { execFileSync } from 'node:child_process'
import { realpathSync, statSync, readFileSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { memoryPath, MemoryRecord } from './memory'
import { Store, key } from './store'

export function projectRoot(s: Store, p: string) {
  return s.all<{ root: string }>('SELECT root FROM projects WHERE id=?', p)[0].root
}
export function localFile(root: string, path: string) {
  const base = realpathSync(root),
    file = realpathSync(resolve(base, memoryPath(path)))
  const rel = relative(base, file)
  if (rel.startsWith('..') || isAbsolute(rel) || !statSync(file).isFile())
    throw Error('Select a project file.')
  return file
}
export function fingerprint(root: string, path: string) {
  try {
    const file = localFile(root, path)
    const stat = statSync(file)
    return stat.size > 2_000_000 ? key(stat.mtimeMs, stat.size) : key(readFileSync(file, 'base64'))
  } catch {
    return 'missing'
  }
}
export function gitText(root: string, ...args: string[]) {
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd: root,
    timeout: 2500,
    maxBuffer: 4_000_000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
}
export type Snapshot = { head: string; dirty: string[] }
function cleanPath(path: string) {
  try {
    return !path.startsWith('.aiplanner/') && memoryPath(path)
  } catch {
    return false
  }
}
export function snapshot(root: string): Snapshot | undefined {
  try {
    if (realpathSync(gitText(root, 'rev-parse', '--show-toplevel').trim()) !== realpathSync(root))
      return
    const head = gitText(root, 'rev-parse', '--verify', 'HEAD').trim()
    const dirty = gitText(
      root,
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--name-only',
      '-z',
      head,
      '--',
    ).split('\0')
    dirty.push(...gitText(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'))
    return { head, dirty: dirty.filter((p) => !!cleanPath(p)) }
  } catch {
    return
  }
}
export function gitChanges(root: string, base: Snapshot) {
  const files: MemoryRecord['files'] = [],
    evidence: string[] = []
  if (!/^[a-f0-9]{40,64}$/.test(base.head)) return { files, evidence }
  const skip = new Set(base.dirty)
  const add = (path: string, operation: MemoryRecord['files'][number]['operation']) => {
    if (cleanPath(path) && !skip.has(path)) files.push({ path, operation })
  }
  try {
    const head = gitText(root, 'rev-parse', '--verify', 'HEAD').trim()
    const parts = gitText(
      root,
      'diff',
      '--no-textconv',
      '--no-ext-diff',
      '--name-status',
      '-z',
      '-M',
      base.head,
      '--',
    ).split('\0')
    for (let i = 0; parts[i];) {
      const type = parts[i++][0],
        path = parts[i++]
      if (type === 'R') {
        const target = parts[i++]
        if (!skip.has(path) && !skip.has(target)) {
          add(path, 'renamed')
          add(target, 'renamed')
        }
      } else add(path, type === 'D' ? 'deleted' : type === 'A' ? 'created' : 'changed')
    }
    for (const p of gitText(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'))
      add(p, 'created')
    evidence.push('Git base · ' + base.head, 'Git head · ' + head)
  } catch {
    evidence.push('Git evidence unavailable')
  }
  return { files, evidence }
}
export function changedLines(root: string, head: string, path: string) {
  if (!/^[0-9a-f]{40,64}$/.test(head)) return []
  const diff = gitText(
    root,
    '--literal-pathspecs',
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '-U0',
    head,
    '--',
    memoryPath(path),
  )
  return Array.from(diff.matchAll(/^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/gm), (m) => [
    Number(m[1]),
    Number(m[1]) + Math.max(0, Number(m[2] ?? 1) - 1),
  ])
}
export function symbolNames(
  symbols: { name: string; start: number; end: number }[],
  ranges: number[][],
) {
  return symbols
    .filter((s) => ranges.some(([a, b]) => s.start <= b && s.end >= a))
    .map((s) => s.name)
}
