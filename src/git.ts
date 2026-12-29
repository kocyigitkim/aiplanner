import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const git = async (cwd: string, ...args: string[]) =>
  (
    await promisify(execFile)('git', args, { cwd, timeout: 30000, maxBuffer: 4000000 })
  ).stdout.trim()
export async function cleanHead(root: string) {
  if ((await realpath(await git(root, 'rev-parse', '--show-toplevel'))) !== (await realpath(root)))
    throw Error('Open the root folder of the Git repository.')
  if (await git(root, 'status', '--porcelain', '--untracked-files=normal'))
    throw Error('Save and commit the changes first.')
  return git(root, 'rev-parse', '--verify', 'HEAD')
}
export async function checkpoint(root: string) {
  const head = await cleanHead(root)
  const ref = 'planner/checkpoint-' + randomUUID()
  await git(root, 'branch', ref, head)
  return { ref, head }
}
export async function isolate(root: string, base: string, id: string, head: string) {
  const branch = 'planner/task-' + id + '-' + randomUUID().slice(0, 8)
  const path = join(base, branch)
  await git(root, 'worktree', 'add', '-b', branch, path, head)
  return { path, branch }
}
export async function mergeInfo(root: string, path: string, branch: string) {
  const base = await cleanHead(root),
    head = await cleanHead(path)
  if (
    (await git(path, 'branch', '--show-current')) !== branch ||
    (await git(root, 'rev-parse', branch)) !== head
  )
    throw Error('The task branch changed.')
  if (!(await git(root, 'branch', '--show-current'))) throw Error('Select the target branch first.')
  const diff = await git(root, 'diff', '--stat', base + '...' + head)
  if (!diff) throw Error('No changes to merge.')
  await git(root, 'merge-tree', '--write-tree', base, head)
  return { base, head, diff, target: await git(root, 'branch', '--show-current') }
}

export async function managedHead(root: string, path: string, branch: string) {
  if (!/^planner\/task-[\w-]+$/.test(branch)) throw Error('Select a managed branch.')
  const head = await cleanHead(path)
  const entries = (await git(root, 'worktree', 'list', '--porcelain', '-z')).split('\0\0')
  const canonical = await realpath(path)
  if (
    !entries.some((row) => {
      const fields = row.split('\0')
      return (
        fields.includes('worktree ' + canonical) &&
        fields.includes('HEAD ' + head) &&
        fields.includes('branch refs/heads/' + branch) &&
        !fields.some((x) => x.startsWith('locked'))
      )
    })
  )
    throw Error('Cannot verify the task worktree.')
  return head
}
