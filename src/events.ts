import { watch, FSWatcher } from 'node:fs'
import { Store } from './store'
type Change = { kind: 'external' | 'local'; project?: string }
export class Changes {
  private listeners = new Set<(change: Change) => void>()
  private watcher?: FSWatcher
  private timer: NodeJS.Timeout
  private scheduled?: NodeJS.Timeout
  private closed = false
  constructor(s: Store) {
    const read = () => s.all<{ data_version: number }>('PRAGMA data_version')[0].data_version
    let version = read()
    const check = () => {
      if (this.closed) return
      const next = read()
      if (next !== version) {
        version = next
        this.emit({ kind: 'external' })
      }
    }
    try {
      this.watcher = watch(s.path + '-wal', () => {
        if (!this.scheduled && !this.closed)
          this.scheduled = setTimeout(() => {
            this.scheduled = undefined
            check()
          }, 50)
      })
      this.watcher.on('error', () => this.watcher?.close())
    } catch {}
    this.timer = setInterval(check, this.watcher ? 1200 : 250)
  }
  subscribe(listener: (change: Change) => void) {
    this.listeners.add(listener)
    return {
      dispose: () => {
        this.listeners.delete(listener)
      },
    }
  }
  emit(change: Change) {
    for (const listener of this.listeners) listener(change)
  }
  dispose() {
    this.closed = true
    this.listeners.clear()
    clearTimeout(this.scheduled)
    clearInterval(this.timer)
    this.watcher?.close()
  }
}
