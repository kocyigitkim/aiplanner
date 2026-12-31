import { parentPort, Worker, workerData } from 'node:worker_threads'
import { Store, Item } from './store'
import { report } from './board'
if (parentPort && workerData?.plannerReport) {
  const s = new Store(workerData.path, true)
  try {
    s.db.exec('BEGIN')
    parentPort.postMessage(report(s, s.get(workerData.project, workerData.id), workerData.delay))
  } finally {
    s.dispose()
  }
}
export function backgroundReport(s: Store, i: Item, delay?: { id: string; minutes: number }) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(__filename, {
      workerData: { plannerReport: true, delay, path: s.path, id: i.id, project: i.project },
    })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => reject(Error('The report process stopped.')))
  })
}
