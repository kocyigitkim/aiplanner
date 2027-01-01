import type { Role, Profiles } from './agentProfiles'
import { profile } from './skillProfile'
import { taskSelection } from './skillSelection'
import type { Item, Store } from './store'
import { expectedFiles } from './memoryImpact'
import { projectRoot } from './memoryGit'
const patterns: Partial<Record<Role, RegExp>> = {
  tester: /(^|\/)(__tests__|tests?|specs?|e2e)\/|\.(test|spec)\./i,
  database: /\.(sql|prisma)$|(^|\/)(migrations?|database|db)\//i,
  frontend: /\.(css|scss|html|jsx|tsx|vue|svelte)$|(^|\/)(ui|frontend|components|media)\//i,
  backend: /(^|\/)(backend|server|api|services)\//i,
}
export function owner(file: string, objective: string, signals: string[] = []): Role {
  const hits = (Object.keys(patterns) as Role[]).filter((r) => patterns[r]!.test(file))
  if (hits.includes('tester')) return 'tester'
  if (hits.length > 1) throw Error('Select one owner for ' + file + '.')
  if (hits.length) return hits[0]
  if (
    /\b(ui|frontend|component|stylesheet)\b/i.test(objective) ||
    (signals.includes('web') && !signals.includes('node'))
  )
    return 'frontend'
  return 'backend'
}
type Guide = ReturnType<typeof taskSelection>['selected'][number]
function specialist(name: string): Role {
  if (/postgres|supabase|schema/.test(name)) return 'database'
  if (/webapp-testing/.test(name)) return 'tester'
  if (/audit/.test(name)) return 'security'
  if (/design|interface|impeccable/.test(name)) return 'frontend'
  return 'backend'
}
export function route(
  files: string[],
  objective: string,
  domains: string[],
  profiles: Profiles,
  guides: Guide[] = [],
) {
  const paths = new Map<Role, string[]>()
  for (const file of new Set(files)) {
    const r = owner(file, objective, domains)
    const p = profiles.roles[r]
    if (
      !p.tools.includes('write') ||
      !p.paths.some((root) => root === '.' || file === root || file.startsWith(root + '/'))
    )
      throw Error('Check the ' + r + ' write scope.')
    paths.set(r, [...(paths.get(r) || []), file])
  }
  if (!paths.size) throw Error('Specify the output paths.')
  const orders = [...paths].map(([role, files]) => {
    const allowed = profiles.roles[role].skills
    const skills = guides.filter(
      (g) =>
        specialist(g.id.split('#').at(-1)!) === role &&
        (!allowed.length || allowed.includes(g.id.split('#').at(-1)!)),
    )
    return { role, files, skills, reason: role + ' · ' + files.join(', ') }
  })
  for (const g of guides)
    if (g.required && !orders.some((w) => w.skills.includes(g)))
      throw Error('Check the required guide: ' + g.id)
  return orders
}
export function workOrders(s: Store, i: Item, profiles: Profiles) {
  const files = expectedFiles(i.description),
    objective = i.title + ' ' + i.description.split('\n')[0]
  const guides = taskSelection(s, i)
  if (guides.blocked.length) throw Error('Check the required skills.')
  return route(
    files,
    objective,
    profile(projectRoot(s, i.project), objective, files).map((d) => d.domain),
    profiles,
    guides.selected,
  )
}
