import type { Provider } from './orchestrator'

export const roles = [
  'architect',
  'frontend',
  'backend',
  'database',
  'tester',
  'security',
  'quality',
  'reviewer',
] as const
export type Role = (typeof roles)[number]
export type Profile = {
  provider: Provider
  routineModel?: string
  routineEffort?: 'default' | 'low' | 'medium' | 'high'
  model: string
  fallback: string
  effort: 'default' | 'low' | 'medium' | 'high'
  tools: ('read' | 'write')[]
  paths: string[]
  skills: string[]
  minutes: number
  tokens: number
  retries: number
}
export type Profiles = { version: 1; roles: Record<Role, Profile> }
export const writers: Role[] = ['frontend', 'backend', 'database', 'tester']
export function defaults(provider: Provider = 'Codex', reviewer: Provider = provider): Profiles {
  const profiles = {} as Profiles['roles']
  for (const role of roles) {
    const writer = writers.includes(role)
    profiles[role] = {
      provider: writer ? provider : reviewer,
      routineModel: '',
      model: '',
      fallback: '',
      effort: 'default',
      tools: writer ? ['read', 'write'] : ['read'],
      paths: writer ? ['.'] : [],
      skills: [],
      minutes: 30,
      tokens: 0,
      retries: writer ? 2 : 0,
    }
  }
  return { version: 1, roles: profiles }
}
export function validate(value: unknown): asserts value is Profiles {
  const x = value as Profiles
  const exact = (obj: object, keys: readonly string[]) =>
    obj &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length &&
    keys.every((k) => Object.hasOwn(obj, k))
  if (!x || x.version !== 1 || !exact(x, ['version', 'roles']) || !exact(x.roles, roles))
    throw Error('Check the profile version and roles.')
  const fields = Object.keys(defaults().roles.frontend).filter((k) => k !== 'routineModel')
  const id = (s: string) => typeof s === 'string' && /^[\w./:+-]{0,120}$/.test(s)
  const list = (a: string[]) =>
    Array.isArray(a) &&
    a.length <= 128 &&
    new Set(a).size === a.length &&
    a.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 256)
  const limit = (v: number, max: number, min = 0) => Number.isSafeInteger(v) && v >= min && v <= max
  for (const r of roles) {
    const p = x.roles[r]
    if (
      !exact(p, [
        ...fields,
        ...['routineModel', 'routineEffort'].filter((k) => p && Object.hasOwn(p, k)),
      ]) ||
      (p.routineModel !== undefined && !id(p.routineModel)) ||
      (p.routineEffort !== undefined &&
        !['default', 'low', 'medium', 'high'].includes(p.routineEffort)) ||
      !['Codex', 'Claude Code'].includes(p.provider) ||
      !id(p.model) ||
      !id(p.fallback) ||
      (p.fallback && (!p.model || p.model === p.fallback)) ||
      !['default', 'low', 'medium', 'high'].includes(p.effort) ||
      !list(p.tools) ||
      !p.tools.includes('read') ||
      p.tools.some((t) => t !== 'read' && (t !== 'write' || !writers.includes(r))) ||
      !list(p.paths) ||
      p.paths.some(
        (v) =>
          v !== '.' &&
          (!/^[\w@./ -]+$/.test(v) ||
            v.split('/').some((k) => !k.trim() || k === '.' || k === '..')),
      ) ||
      !list(p.skills) ||
      p.skills.some((v) => !id(v) || v.includes('..')) ||
      !limit(p.minutes, 1440, 1) ||
      !limit(p.tokens, 1e9) ||
      !limit(p.retries, 2)
    )
      throw Error('Check the ' + r + ' profile.')
  }
}
export function freezeProfiles(user: Profiles, project: Profiles = user): Profiles {
  validate(user)
  validate(project)
  const x = structuredClone(project)
  for (const role of roles) {
    const p = x.roles[role],
      u = user.roles[role]
    if (
      p.provider !== u.provider ||
      (p.routineModel || '') !== (u.routineModel || '') ||
      p.routineEffort !== u.routineEffort ||
      p.model !== u.model ||
      p.fallback !== u.fallback ||
      p.effort !== u.effort ||
      p.minutes > u.minutes ||
      p.retries > u.retries ||
      (u.tokens && (!p.tokens || p.tokens > u.tokens)) ||
      p.tools.some((t) => !u.tools.includes(t)) ||
      (u.skills.length > 0 && (!p.skills.length || p.skills.some((k) => !u.skills.includes(k)))) ||
      p.paths.some(
        (path) =>
          !u.paths.some((root) => root === '.' || path === root || path.startsWith(root + '/')),
      )
    )
      throw Error('The project exceeds the approved ' + role + ' limits.')
    for (const a of [p.tools, p.paths, p.skills]) Object.freeze(a)
    Object.freeze(p)
  }
  Object.freeze(x.roles)
  return Object.freeze(x)
}
