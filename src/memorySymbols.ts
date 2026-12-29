import * as v from 'vscode'
import { changedLines, localFile, symbolNames } from './memoryGit'
import { MemoryRecord } from './memory'

export async function inspectSymbols(root: string, row: MemoryRecord) {
  const head = row.evidence.find((e) => e.startsWith('Git base · '))?.split(' · ')[1]
  const result: string[] = []
  for (const path of new Set(row.files.map((f) => f.path))) {
    try {
      const ranges = head ? changedLines(root, head, path) : []
      if (!ranges.length) {
        result.push(path)
        continue
      }
      const uri = v.Uri.file(localFile(root, path))
      const document = await v.workspace.openTextDocument(uri)
      type Entry = v.DocumentSymbol | v.SymbolInformation
      const symbols = await v.commands
        .executeCommand<Entry[]>('vscode.executeDocumentSymbolProvider', uri)
        .then(
          (r) => r,
          () => [],
        )
      const all: { name: string; start: number; end: number }[] = []
      function collect(nodes: Entry[]) {
        for (const n of nodes) {
          const range = 'range' in n ? n.range : n.location.range
          all.push({ name: n.name, start: range.start.line + 1, end: range.end.line + 1 })
          if ('children' in n) collect(n.children ?? [])
        }
      }
      collect(symbols ?? [])
      // A JavaScript provider can still be starting when the report opens.
      if (!symbolNames(all, ranges).length && /\.[cm]?[jt]sx?$/.test(path)) {
        let current: { name: string; start: number } | undefined
        for (let line = 0; line < document.lineCount; line++) {
          const text = document.lineAt(line).text
          const declaration =
            /^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\([^)]*\)\s*\{\s*$/.exec(text)
          if (declaration) current = { name: declaration[1], start: line + 1 }
          if (current && /^\}/.test(text)) {
            all.push({ ...current, end: line + 1 })
            current = undefined
          }
        }
      }
      const names = [...new Set(symbolNames(all, ranges))]
      result.push(path + (names.length ? ' · ' + names.join(', ') : ''))
    } catch {
      result.push(path)
    }
  }
  return result
}
