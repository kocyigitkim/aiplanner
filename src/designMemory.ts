import { randomUUID } from 'node:crypto'
import { registry } from './designRegistry'
import { checkEnglish } from './english'
import { MemoryRecord, memoryText } from './memory'
import { Item, Store } from './store'

export function recordDesign(
  s: Store,
  i: Item,
  run: string,
  screen: string,
  outcome: 'accepted' | 'rejected',
  reason: string,
) {
  const text = memoryText(reason.trim(), 480)
  checkEnglish(text, 'the design review reason')
  const { revision } = registry(s, i.project)
  const latest = s.all<{ id: string }>(
    'SELECT r.id FROM runs r JOIN items i ON i.id=r.task WHERE i.project=? AND r.task=? ORDER BY r.started DESC,r.rowid DESC LIMIT 1',
    i.project,
    i.id,
  )[0]
  if (latest?.id !== run) throw Error('The task run changed. Review the design again.')
  s.run(
    "INSERT INTO activity(id,project,run,source,tool,started,summary,call,result) VALUES(?,?,?,'Design review',?,?,?,?,?)",
    randomUUID(),
    i.project,
    run,
    'Design ' + outcome,
    Date.now(),
    text,
    screen,
    revision,
  )
}

type Event = {
  id: string
  task: string
  run: string
  tool: string
  reason: string
  revision: string
  screen: string
}
function decisions(s: Store, project: string, run?: string) {
  return s.all<Event>(
    `SELECT a.id,r.task,r.id AS run,a.tool,a.summary AS reason,a.result AS revision,a.call AS screen
 FROM activity a JOIN runs r ON r.id=a.run JOIN items i ON i.id=r.task
 WHERE a.project=? AND i.project=? AND a.source='Design review'
 AND (a.tool='Design rejected' OR (a.tool='Design accepted' AND r.result='done'))
 AND (? IS NULL OR a.run=?) ORDER BY a.rowid DESC`,
    project,
    project,
    run ?? null,
    run ?? null,
  )
}
function record(event: Event): MemoryRecord {
  return {
    version: 1,
    id: 'design-' + event.id,
    task: event.task,
    run: event.run,
    revision: 1,
    category: 'Design rules',
    state: 'Observed',
    files: [],
    summary: event.tool + ' · ' + event.screen + ' · ' + event.reason,
    evidence: [event.run, event.id, 'Design system revision · ' + event.revision],
  }
}
export function designRecords(s: Store, p: string, run: string) {
  return decisions(s, p, run).map(record)
}
export function designDecisions(s: Store, p: string, rows: MemoryRecord[]) {
  const current = registry(s, p).revision
  const visible = new Map(
    rows
      .filter((r) => r.category === 'Design rules' && ['Verified', 'Observed'].includes(r.state))
      .map((r) => [r.id, r]),
  )
  return decisions(s, p)
    .flatMap((event) => {
      const source = record(event)
      const row = visible.get(source.id)
      if (
        event.revision !== current ||
        !row ||
        row.task !== source.task ||
        row.run !== source.run ||
        row.summary !== source.summary ||
        !row.evidence.includes(event.id)
      )
        return []
      return [
        {
          id: source.id,
          task: event.task,
          run: event.run,
          screen: event.screen,
          outcome: event.tool === 'Design accepted' ? 'accepted' : 'rejected',
          reason: event.reason,
          revision: event.revision,
        },
      ]
    })
    .slice(0, 10)
}
