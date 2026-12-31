import { readdirSync, statSync, realpathSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Store, Item, key, transaction } from './store'
import { setting, set } from './studio'
import { active, criteria, proof } from './tasks'
import { memoryText, memoryPath } from './memory'
import { gitText, projectRoot, snapshot, localFile } from './memoryGit'
import { observedFiles, proofInput } from './memoryEvidence'
import { executionKey } from './planInputs'
import { approvedSteps } from './planScope'

function workspace(s: Store, i: Item) {
  const root = realpathSync(setting(s, i.id, 'path') || projectRoot(s, i.project))
  const base = snapshot(root)
  const paths = new Set(base?.dirty ?? [])
  if (!base) {
    if (existsSync(join(root, '.git'))) throw Error('Check the Git worktree before transfer.')
    const dirs = ['']
    while (dirs.length) {
      const dir = dirs.pop()!
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        if (['node_modules', '.aiplanner', '.git'].includes(entry.name)) continue
        const path = dir ? dir + '/' + entry.name : entry.name
        if ([s.path, s.path + '-wal', s.path + '-shm'].includes(join(root, path))) continue
        if (entry.isDirectory()) dirs.push(path)
        else if (entry.isFile()) paths.add(path)
        if (paths.size + dirs.length > 500) throw Error('Review the project files before transfer.')
      }
    }
  }
  if (paths.size > 500) throw Error('Review the changed files before transfer.')
  let bytes = 0
  const inputs = [...paths].sort().map((path) => {
    memoryPath(path)
    if (!existsSync(join(root, path))) return [path, 'deleted']
    bytes += statSync(localFile(root, path)).size
    if (bytes > 32000000) throw Error('Review large files before transfer.')
    return [path, proofInput(root, path).hash]
  })
  const branch = base ? gitText(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim() : ''
  return { digest: key(root, base?.head, branch, inputs), paths: base ? [...paths].sort() : [] }
}
function safe(value: string) {
  try {
    return memoryText(value, 600)
  } catch {
    throw Error('Remove private or long text before transfer.')
  }
}
function record(s: Store, i: Item, run: string) {
  const current = active(s, i)
  if (current?.id !== run || current.source !== 'MCP') throw Error('Select the active MCP run.')
  const steps: { step: string; status: string }[] = JSON.parse(
    s.all<{ summary: string }>(
      "SELECT summary FROM activity WHERE run=? AND tool='update_plan' AND source='MCP' AND result='completed' ORDER BY rowid DESC LIMIT 1",
      run,
    )[0]?.summary ?? '[]',
  )
  if (!steps.length) throw Error('Report progress before transfer.')
  const approved = approvedSteps(i)
  if (
    approved &&
    (approved.length !== steps.length || steps.some((x, n) => x.step !== approved[n]))
  )
    throw Error('The approved steps changed.')
  const scope = executionKey(s, i)
  if ((setting(s, i.id, 'plan:' + run) || '') !== scope)
    throw Error('The plan changed. Review the task.')
  const work = workspace(s, i)
  const outstanding = criteria(i)
    .filter((c) => !Object.hasOwn(proof(s, i, run), c))
    .map(safe)
  const decisions = s
    .all<{ summary: string }>(
      "SELECT summary FROM activity WHERE run=? AND tool='Decision' ORDER BY rowid",
      run,
    )
    .map((x) => safe(x.summary.split('\n')[0]))
  const failed = s
    .all<{ name: string }>('SELECT name FROM checks WHERE run=? AND passed=0', run)
    .map((x) => safe(x.name))
  const changed = [
    ...new Set([
      ...observedFiles(s, i.project, run)
        .filter((x) => x.operation === 'changed')
        .map((x) => x.path),
      ...work.paths,
    ]),
  ].map(safe)
  const skills = JSON.parse(setting(s, i.id, 'guides:' + run) || '[]').map((x: { id: string }) =>
    safe(x.id),
  )
  const data = {
    project: i.project,
    task: i.id,
    revision: i.version,
    plan: key(i.title, i.description, i.criteria, scope),
    run,
    worktree: work.digest,
    steps: steps.map((x, index) => ({ id: index + 1, step: safe(x.step), status: x.status })),
    next: steps.findIndex((x) => x.status !== 'done') + 1 || null,
    skills,
    decisions,
    changed,
    failed,
    outstanding,
  }
  if (Buffer.byteLength(JSON.stringify(data)) > 24000)
    throw Error('Review the task. The transfer exceeds 24000 bytes.')
  return data
}
export function saveHandoff(s: Store, i: Item, run: string) {
  return transaction(s.db, () => {
    const data = record(s, s.get(i.project, i.id), run)
    set(s, i.id, 'handoff:' + run, JSON.stringify(data))
    return data
  })
}

export function readHandoff(s: Store, i: Item) {
  const run = active(s, i)
  if (!run) return
  const saved = setting(s, i.id, 'handoff:' + run.id)
  if (!saved) return
  try {
    const data = record(s, s.get(i.project, i.id), run.id)
    if (JSON.stringify(data) === saved) return { status: 'Current', data }
  } catch {}
  return { status: 'Review required' }
}
