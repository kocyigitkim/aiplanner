import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  openSync,
  closeSync,
  fsyncSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { memoryId, MemoryRecord, parseMemory } from './memory'

export class MemoryFiles {
  constructor(
    private readonly root: string,
    private readonly trusted: () => boolean,
  ) {}
  private folder(create: boolean) {
    if (!this.trusted()) throw Error('Open a trusted folder to use project memory.')
    let dir = realpathSync(this.root)
    for (const part of ['.aiplanner', 'memory']) {
      dir = join(dir, part)
      if (create && !existsSync(dir)) {
        try {
          mkdirSync(dir, { mode: 0o700 })
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
      }
      if (!existsSync(dir)) return undefined
      if (!lstatSync(dir).isDirectory()) throw Error('Select a local project memory folder.')
    }
    return dir
  }
  get(id: string) {
    const name = memoryId(id) + '.json',
      dir = this.folder(false)
    if (!dir) return
    const file = join(dir, name)
    if (!existsSync(file)) return
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16000000)
      throw Error('Invalid memory file.')
    const row = parseMemory(JSON.parse(readFileSync(file, 'utf8')))
    if (row.id !== id) throw Error('The memory ID does not match the file name.')
    return row
  }
  list() {
    const dir = this.folder(false)
    if (!dir) return []
    return readdirSync(dir)
      .filter((x) => x.endsWith('.json'))
      .sort()
      .flatMap((name) => this.get(name.slice(0, -5)) ?? [])
  }
  save(value: MemoryRecord) {
    const row = parseMemory(value),
      dir = this.folder(true)!
    const file = join(dir, row.id + '.json'),
      lock = file + '.lock',
      tmp = join(dir, randomUUID() + '.tmp')
    const handle = openSync(lock, 'wx', 0o600)
    try {
      const prior = this.get(row.id)
      if (
        (prior?.revision ?? 0) + 1 !== row.revision ||
        (prior && (prior.task !== row.task || prior.run !== row.run))
      )
        throw Error('The record changed. Reload project memory.')
      const fd = openSync(tmp, 'wx', 0o600)
      try {
        try {
          writeFileSync(fd, JSON.stringify(row, null, 2) + '\n')
          fsyncSync(fd)
        } finally {
          closeSync(fd)
        }
        renameSync(tmp, file)
      } finally {
        if (existsSync(tmp)) unlinkSync(tmp)
      }
      return row
    } finally {
      closeSync(handle)
      unlinkSync(lock)
    }
  }
}
