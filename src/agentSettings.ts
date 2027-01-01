import { modelForTask } from './tokenPolicy'
import { defaults, freezeProfiles, roles, Profile, Profiles, Role, validate } from './agentProfiles'
import { Capability, selectModel, claudeModels, codexModels } from './agentModels'
import { Server } from './server'
export function parseProfiles(raw: string) {
  if (
    raw.length > 100000 ||
    /(?:sk-|ghp_|github_pat_|AKIA|Bearer |PRIVATE KEY|password|api[_-]?key|secret)/i.test(raw)
  )
    throw Error('Remove credentials from the profile.')
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    throw Error('Use a valid profile file.')
  }
  validate(v)
  return freezeProfiles(v)
}
export async function capabilities(p: Profile, bin: string, root: string) {
  if (p.provider === 'Claude Code') return claudeModels(bin, AbortSignal.timeout(15000))
  const server = new Server(
    bin,
    root,
    () => {},
    async () => false,
    () => {},
  )
  const timer = setTimeout(() => server.close(), 15000)
  try {
    await server.init()
    return await codexModels(server)
  } finally {
    clearTimeout(timer)
    server.close()
  }
}
export type Picker = (title: string, choices: string[]) => PromiseLike<string | undefined>
export async function editRole(
  current: Profiles,
  role: Role,
  pick: Picker,
  input: (title: string, value: string) => PromiseLike<string | undefined>,
  read: (p: Profile) => Promise<Capability[]>,
) {
  const draft = structuredClone(current),
    p = draft.roles[role]
  const list = () =>
    Object.entries({
      ...p,
      routineModel: p.routineModel || '',
      routineEffort: p.routineEffort || 'Inherit',
    }).map(
      ([k, v]) => k + ' · ' + (Array.isArray(v) ? v.join(', ') : v === '' ? 'Default' : String(v)),
    )
  for (;;) {
    const choice = await pick('Agent profiles · ' + role, [
      ...list(),
      'Reset role',
      'Preview changes',
    ])
    if (!choice) return
    if (choice === 'Reset role') {
      delete p.routineEffort
      Object.assign(p, defaults().roles[role])
      continue
    }
    if (choice === 'Preview changes') {
      validate(draft)
      const available = await read(p)
      selectModel(p, available)
      selectModel(modelForTask(p, 'low', true), available)
      return parseProfiles(JSON.stringify(draft))
    }
    const k = choice.split(' · ')[0] as keyof Profile
    if (!Object.hasOwn(p, k) && k !== 'routineModel' && k !== 'routineEffort')
      throw Error('Select a profile setting.')
    if (k === 'provider') {
      const v = await pick('Select the provider', ['Codex', 'Claude Code'])
      if (v && p.provider !== v) {
        delete p.routineEffort
        Object.assign(p, {
          provider: v,
          model: '',
          routineModel: '',
          fallback: '',
          effort: 'default',
        })
      }
    } else if (k === 'model' || k === 'fallback' || k === 'routineModel') {
      const v = await pick('Select the ' + k, [
        'Default',
        ...(await read(p)).map((m) => m.id).filter(Boolean),
      ])
      if (v) p[k] = v === 'Default' ? '' : v
    } else if (k === 'routineEffort') {
      const v = await pick('Select the effort for low and normal risk', [
        'Inherit',
        'default',
        'low',
        'medium',
        'high',
      ])
      if (v === 'Inherit') delete p.routineEffort
      else if (v) p.routineEffort = v as Profile['effort']
    } else if (k === 'effort') {
      const v = await pick('Select the effort', ['default', 'low', 'medium', 'high'])
      if (v) p.effort = v as Profile['effort']
    } else {
      const v = await input(
        'Set ' + k + (Array.isArray(p[k]) ? ' (comma-separated)' : ''),
        String(p[k]),
      )
      if (v !== undefined)
        Object.assign(p, {
          [k]: Array.isArray(p[k])
            ? v
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
            : Number(v),
        })
    }
  }
}
export function summary(profiles: Profiles) {
  return roles
    .map((r) => {
      const p = profiles.roles[r]
      return [
        r,
        p.provider,
        p.model || 'Default',
        ...(p.routineModel || p.routineEffort
          ? [
              'Routine tasks · ' +
                (p.routineModel || p.model || 'Default') +
                ' · ' +
                (p.routineEffort || p.effort),
            ]
          : []),
        p.effort,
        'Fallback ' + (p.fallback || 'None'),
        p.tools.join(', '),
        p.paths.join(', ') || 'No writes',
        p.skills.join(', ') || 'Automatic skills',
        p.minutes + ' min',
        (p.tokens || 'No limit') + ' tokens',
        p.retries + ' retries',
      ].join(' · ')
    })
    .join('\n')
}

export function profileChoices(title: string, choices: string[], translate: (s:string)=>string) {
  const models = ['Select the model','Select the fallback','Select the routineModel'].includes(title)
  return choices.map((id, index) => {
    const [key, ...rest] = id.split(' · ')
    const label = models && index > 0 ? id : [translate(key), ...rest].join(' · ')
    return { id, label }
  })
}
