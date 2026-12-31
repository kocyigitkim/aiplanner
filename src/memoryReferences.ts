import { readFileSync, statSync } from 'node:fs'
import { MemoryRecord } from './memory'
import { localFile } from './memoryGit'
import { key } from './store'

// Use explicit names only. Keep the file check for unsupported syntax.
export function citedNames(text: string) {
  return new Set(
    Array.from(
      text.matchAll(/`([A-Za-z_$][\w$]*)(?:\(\))?`|\b([A-Za-z_$][\w$]*)\(\)/g),
      (m) => m[1] ?? m[2],
    ),
  )
}

function declarations(root: string, path: string) {
  const result = new Map<string, string>()
  if (!/\.[cm]?[jt]sx?$/.test(path)) return result
  try {
    const file = localFile(root, path)
    if (statSync(file).size > 2_000_000) return result
    const text = readFileSync(file, 'utf8')
    const starts = [
      ...text.matchAll(
        /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)\b/gm,
      ),
    ]
    for (const [i, match] of starts.entries()) {
      const name = match[1]
      // Combine overloads. A new overload also changes the reference.
      result.set(name, key(result.get(name), text.slice(match.index, starts[i + 1]?.index).trim()))
    }
  } catch {
    // A missing file cannot confirm a reference.
  }
  return result
}
export function symbolReferences(root: string, r: MemoryRecord) {
  const names = citedNames(r.summary)
  const refs: NonNullable<MemoryRecord['symbols']> = []
  if (names.size)
    for (const path of new Set(r.files.map((f) => f.path))) {
      for (const [name, revision] of declarations(root, path))
        if (names.has(name)) refs.push({ path, name, revision })
    }
  return refs
}
export function checkSymbols(root: string, r: MemoryRecord, path: string) {
  const refs = r.symbols?.filter((s) => s.path === path)
  if (!refs?.length) return
  const symbols = declarations(root, path)
  return refs
    .filter((ref) => symbols.get(ref.name) !== ref.revision)
    .map(
      (ref) =>
        path +
        ' · ' +
        ref.name +
        (symbols.has(ref.name) ? ' changed.' : ' moved or is missing.') +
        ' Review the decision.',
    )
}
