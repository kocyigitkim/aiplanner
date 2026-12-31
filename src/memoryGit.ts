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
      '--no-renames',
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
  const renames: [string, string][] = []
  const unavailable = {
    files: [],
    evidence: ['Git evidence unavailable'],
    renames: [],
    available: false,
  }
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base.head)) return unavailable
  const skip = new Set(base.dirty)
  const add = (path: string, operation: MemoryRecord['files'][number]['operation']) => {
    if (cleanPath(path) && !skip.has(path)) files.push({ path, operation })
  }
  try {
    const head = gitText(root, 'rev-parse', '--verify', 'HEAD').trim()
    gitText(root, 'merge-base', '--is-ancestor', base.head, head)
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
        if (cleanPath(path) && cleanPath(target) && !skip.has(path) && !skip.has(target)) {
          renames.push([path, target])
          add(path, 'renamed')
          add(target, 'renamed')
        }
      } else add(path, type === 'D' ? 'deleted' : type === 'A' ? 'created' : 'changed')
    }
    const untracked = new Set(
      gitText(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0'),
    )
    for (const p of untracked) add(p, 'created')
    const moves = unstagedMoves(root, base.head, files, untracked)
    const moved = new Set(moves.flat())
    for (const f of files) if (moved.has(f.path)) f.operation = 'renamed'
    renames.push(...moves)
    evidence.push('Git base · ' + base.head, 'Git head · ' + head)
  } catch {
    return unavailable
  }
  return { files, evidence, renames, available: true }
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

// Git diff cannot pair an untracked file with a deletion. Compare the content
// without changing the index. Keep duplicate or large candidates separate.
function unstagedMoves(
  root: string,
  head: string,
  files: MemoryRecord['files'],
  untracked: Set<string>,
) {
  const removed = files.filter((f) => f.operation === 'deleted')
  const added = files.filter((f) => f.operation === 'created' && untracked.has(f.path))
  const pairs: [string, string][] = []
  if (!removed.length || !added.length || removed.length + added.length > 256) return pairs
  try {
    let bytes = 0
    const paths = added.map((f) => {
      const path = localFile(root, f.path)
      bytes += statSync(path).size
      return path
    })
    if (bytes > 16_000_000) return pairs
    const hashes = gitText(root, 'hash-object', '--no-filters', '--', ...paths)
      .trim()
      .split('\n')
    const entries = gitText(
      root,
      '--literal-pathspecs',
      'ls-tree',
      '-z',
      head,
      '--',
      ...removed.map((f) => f.path),
    ).split('\0')
    const sources = new Map<string, string[]>()
    for (const entry of entries) {
      const match = entry.match(/^100[0-7]{3} blob ([a-f0-9]+)\t(.+)$/)
      if (match) sources.set(match[1], [...(sources.get(match[1]) ?? []), match[2]])
    }
    for (const [i, hash] of hashes.entries()) {
      const old = sources.get(hash)
      if (old?.length === 1 && hashes.indexOf(hash) === hashes.lastIndexOf(hash))
        pairs.push([old[0], added[i].path])
    }
  } catch {
    return []
  }
  return pairs
}
