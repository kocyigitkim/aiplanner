import { posix } from 'node:path'

export const categories = [
  'Overview',
  'Architecture',
  'Components',
  'File relationships',
  'Task history',
  'Decisions',
  'Change requests',
  'Task rules',
  'Lessons learned',
  'Known issues',
  'Design rules',
  'Test knowledge',
] as const
const states = ['Observed', 'Inferred', 'Verified', 'Outdated', 'Rejected', 'Archived'] as const
const operations = ['read', 'created', 'changed', 'renamed', 'deleted', 'unknown'] as const

export interface MemoryRecord {
  version: 1
  id: string
  task: string
  run: string
  revision: number
  category: (typeof categories)[number]
  state: (typeof states)[number]
  recorded?: number
  prior?: Omit<MemoryRecord, 'prior'>[]
  snapshot?: string[]
  comparison?: string[]
  revisions?: [string, string][]
  symbols?: { path: string; name: string; revision: string }[]
  // Derived for the current scan. Do not store it in the record.
  reviewReasons?: string[]
  request?: ReturnType<typeof parseRequest>
  summary: string
  files: { path: string; operation: (typeof operations)[number] }[]
  evidence: string[]
}

function invalid(): never {
  throw Error('Invalid project memory record.')
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}
export function memoryText(value: unknown, max = 4000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    invalid()
  if (
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|passwd|secret|token|api[_-]?key|authorization)\s*[:=]|\bbearer\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[a-z0-9_-]{8,}|:\/\/[^/\s]*:[^/\s]*@/i.test(
      value,
    )
  )
    invalid()
  if (
    /(?:^|[\s/])(?:\.env(?:\.[^/\s]*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|[^/\s]+\.(?:pem|key|pfx))(?:$|[\s/])/i.test(
      value,
    )
  )
    invalid()
  return value
}
export function memoryId(value: unknown) {
  const id = memoryText(value, 128)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) invalid()
  return id
}
function choice<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) invalid()
  return value as T
}
export function memoryPath(value: unknown) {
  const path = memoryText(value, 1024)
  if (
    /[\\:\x00-\x1f]/.test(path) ||
    posix.isAbsolute(path) ||
    path.split('/').some((x) => !x || x === '.' || x === '..')
  )
    invalid()
  return path
}
export function parseMemory(value: unknown): MemoryRecord {
  const input = object(value)
  // The draft format used taskId and runId. Convert it without writing to disk.
  const r =
    input.version === 0
      ? {
          ...input,
          version: 1,
          task: input.taskId,
          run: input.runId,
          revision: 1,
          state: input.state ?? 'Observed',
          files: input.files ?? [],
          evidence: input.evidence ?? [],
        }
      : input
  if (
    r.version !== 1 ||
    typeof r.revision !== 'number' ||
    !Number.isSafeInteger(r.revision) ||
    r.revision < 1
  )
    invalid()
  if (
    !Array.isArray(r.files) ||
    !Array.isArray(r.evidence) ||
    r.files.length > 2048 ||
    r.evidence.length > 256
  )
    invalid()
  if (r.state === 'Verified' && !r.evidence.length) invalid()
  return {
    ...(r.recorded !== undefined
      ? {
          recorded:
            typeof r.recorded === 'number' &&
            Number.isSafeInteger(r.recorded) &&
            r.recorded > 0 &&
            r.recorded < 8640000000000000
              ? r.recorded
              : invalid(),
        }
      : {}),
    ...(r.prior !== undefined
      ? {
          prior: Array.isArray(r.prior)
            ? r.prior.map((value, index) => {
                const old = object(value)
                if (
                  old.prior !== undefined ||
                  old.id !== r.id ||
                  old.task !== r.task ||
                  old.run !== r.run ||
                  old.category !== r.category ||
                  old.revision !== Number(r.revision) - (r.prior as unknown[]).length + index
                )
                  invalid()
                return parseMemory(old)
              })
            : invalid(),
        }
      : {}),
    ...(r.comparison !== undefined ? { comparison: comparisonLines(r.comparison) } : {}),
    ...(r.symbols !== undefined ? { symbols: parseReferences(r.symbols, r.files) } : {}),
    ...(r.revisions !== undefined ? { revisions: fileRevisions(r.revisions, r.files) } : {}),
    ...(r.snapshot !== undefined ? { snapshot: snapshotLines(r.snapshot) } : {}),
    ...(r.category === 'Change requests' ? { request: parseRequest(r.request, r.task) } : {}),
    version: 1,
    id: memoryId(r.id),
    task: memoryId(r.task),
    run: memoryId(r.run),
    revision: r.revision,
    category: choice(r.category, categories),
    state: choice(r.state, states),
    summary: memoryText(r.summary),
    files: r.files.map((file) => {
      const f = object(file)
      return { path: memoryPath(f.path), operation: choice(f.operation, operations) }
    }),
    evidence: r.evidence.map((e) => memoryText(e, 8192)),
  }
}

export class MemorySelection {
  private active?: string
  select(project?: string) {
    this.active = project
  }
  current(roots: Map<string, string>) {
    if (!this.active || !roots.has(this.active)) this.active = roots.keys().next().value
    return this.active
  }
}

function snapshotLines(value: unknown) {
  if (!Array.isArray(value) || value.length > 100) invalid()
  return value.map((x) => memoryText(x, 32000))
}
export const fields = {
  title: 'Title',
  description: 'Requirements',
  criteria: 'Acceptance criteria',
} as const
function parseRequest(value: unknown, source: unknown) {
  const v = object(value)
  if (!Array.isArray(v.targets) || !v.targets.length || v.targets.length > 5000) invalid()
  const seen = new Set<string>()
  const targets = v.targets.map((raw) => {
    const t = object(raw),
      task = memoryId(t.task)
    if (seen.has(task)) invalid()
    seen.add(task)
    const base = { task, title: memoryText(t.title), reason: memoryText(t.reason) }
    if (t.field === undefined)
      return { ...base, field: undefined, before: undefined, after: undefined }
    const field = choice(t.field, ['title', 'description', 'criteria'] as const)
    const before = t.before === '' ? '' : memoryText(t.before, 32000),
      after = memoryText(t.after, 32000)
    if (before === after) invalid()
    return { ...base, field, before, after }
  })
  if (!targets.some((t) => t.task === source && t.field)) invalid()
  return { ref: memoryText(v.ref, 128), targets }
}

function fileRevisions(value: unknown, files: unknown[]): [string, string][] {
  if (!Array.isArray(value) || value.length > files.length) invalid()
  const paths = new Set(files.map((f) => memoryPath(object(f).path)))
  return value.map((pair) => {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !paths.delete(pair[0]) ||
      typeof pair[1] !== 'string' ||
      !/^(missing|[a-f0-9]{64})$/.test(pair[1])
    )
      invalid()
    return [pair[0], pair[1]]
  })
}

function parseReferences(value: unknown, files: unknown[]) {
  if (!Array.isArray(value) || value.length > 2048) invalid()
  const paths = new Set(files.map((f) => memoryPath(object(f).path)))
  return value.map((v) => {
    const f = object(v),
      path = memoryPath(f.path),
      name = memoryText(f.name, 256)
    if (
      !paths.has(path) ||
      !/^[A-Za-z_$][\w$]*$/.test(name) ||
      typeof f.revision !== 'string' ||
      !/^[a-f0-9]{64}$/.test(f.revision)
    )
      invalid()
    return { path, name, revision: f.revision }
  })
}

function comparisonLines(value: unknown) {
  if (!Array.isArray(value) || value.length > 8192) invalid()
  return value.map((line) => memoryText(line, 4096))
}
