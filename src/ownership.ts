import { randomUUID } from 'node:crypto'
import { Store, Item, transaction, key } from './store'
import { active, note, Run } from './tasks'
import { setting, set } from './studio'
import { readHandoff, saveHandoff } from './handoff'

const scopedLaunches = new WeakSet<Store>()
const clients = new WeakMap<Store, string>()
export function client(s: Store) {
  if (!clients.has(s)) clients.set(s, randomUUID())
  return clients.get(s)!
}
export function bindLaunch(s: Store, id: string) {
  if (clients.has(s) || !/^[-a-f0-9]{36}$/.test(id)) throw Error('Check the launch ID.')
  scopedLaunches.add(s)
  clients.set(s, id)
}
function owner(s: Store, i: Item, r: Run) {
  return setting(s, i.id, 'owner:' + r.id)
}
export function assertOwner(s: Store, i: Item, r: Run) {
  if (r.source === 'MCP' && owner(s, i, r) !== client(s))
    throw Error('Another session owns this run. Request a transfer in VS Code.')
}
export function ownedStart(s: Store, i: Item, start: () => Run) {
  return transaction(s.db, () => {
    const prior = active(s, i)
    if (prior) assertOwner(s, i, prior)
    const r = start()
    if (!prior) {
      set(s, i.id, 'owner:' + r.id, client(s))
      set(s, i.id, 'provider:' + r.id, scopedLaunches.has(s) ? 'Claude Code' : 'MCP')
    }
    return r
  })
}
type Transfer = {
  run: string
  from: string
  to: string
  revision: string
  session: string
  request: string
}
export function pendingTransfer(s: Store, i: Item): Transfer | undefined {
  const text = setting(s, i.id, 'transfer')
  if (!text) return
  const request: Transfer = JSON.parse(text)
  if (request.run === active(s, i)?.id) return request
}
export function requestTransfer(s: Store, i: Item, id: string, session: string) {
  return transaction(s.db, () => {
    const r = active(s, i)
    if (!r || r.id !== id || r.source !== 'MCP' || !session || !/^[\w.-]{1,96}$/.test(session))
      throw Error('Check the active run and session.')
    if (owner(s, i, r) === client(s)) return { status: 'Owner', run: id }
    const h = readHandoff(s, i) ?? { data: saveHandoff(s, i, id) }
    if (!h.data) throw Error('Review the handoff before transfer.')
    const request: Transfer = {
      run: id,
      from: owner(s, i, r),
      to: client(s),
      session,
      revision: key(h.data),
      request: randomUUID(),
    }
    set(s, i.id, 'transfer', JSON.stringify(request))
    return { status: 'Wait for user approval in VS Code.', request: request.request }
  })
}
export function confirmTransfer(s: Store, i: Item, request: string) {
  transaction(s.db, () => {
    const x = pendingTransfer(s, i),
      r = active(s, i)
    const data = readHandoff(s, i)?.data
    if (
      !x ||
      !r ||
      request !== x.request ||
      x.from !== owner(s, i, r) ||
      !data ||
      key(data) !== x.revision
    )
      throw Error('The transfer changed. Review the task again.')
    set(s, i.id, 'owner:' + r.id, x.to)
    set(s, i.id, 'provider:' + r.id, 'Transferred')
    set(s, i.id, 'transfer', '')
    s.run(
      'UPDATE runs SET session=?, turn=NULL WHERE id=? AND task=? AND ended IS NULL',
      x.session,
      x.run,
      i.id,
    )
    note(s, r.id, 'The user approved the transfer to session ' + x.session + '.', 'Transfer')
  })
}
