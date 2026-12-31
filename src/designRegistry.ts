import { realpathSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { Store, key, transaction } from './store'
import { setting, set } from './studio'
import { projectRoot } from './memoryGit'

export const defaults = {
  version: 1,
  colors: ['var(--vscode-foreground)'],
  fonts: ['var(--vscode-font-family)'],
  spacing: [4, 8, 12, 16, 24],
  radius: [4, 8],
  icons: ['codicon'],
  motion: ['prefers-reduced-motion'],
  protectedAreas: [] as string[],
  components: [] as { name: string; source: string; variants: string[]; usage: string }[],
  references: [] as string[],
}
export function localFile(root: string, file: string) {
  const base = realpathSync(root),
    path = realpathSync(resolve(base, file)),
    rel = relative(base, path)
  if (isAbsolute(file) || isAbsolute(rel) || rel.startsWith('..' + sep) || !statSync(path).isFile())
    throw Error('Select a local file in the project.')
  return path
}
function parseDefinition(text: string, root?: string) {
  const data: typeof defaults = JSON.parse(text)
  const valid = (x: unknown) => typeof x === 'string' && x.trim() && x.length <= 180
  const strings = (x: string[]) => Array.isArray(x) && x.every(valid)
  if (
    text.length > 20000 ||
    !data ||
    data.version !== 1 ||
    !strings(data.colors) ||
    !strings(data.fonts) ||
    ![data.spacing, data.radius].every(
      (a) => Array.isArray(a) && a.every((x) => Number.isFinite(x) && x >= 0 && x <= 512),
    ) ||
    ![data.icons, data.motion, data.protectedAreas].every(strings) ||
    !strings(data.references) ||
    !Array.isArray(data.components)
  )
    throw Error('Invalid design schema.')
  for (const c of data.components) {
    if (!valid(c.name) || !valid(c.usage) || !strings(c.variants)) throw Error('Invalid component.')
    if (!valid(c.source)) throw Error('Specify a component source.')
    if (root) localFile(root, c.source)
  }
  if (root)
    for (const file of data.references) {
      const path = localFile(root, file)
      if (!/\.(png|jpe?g|webp)$/i.test(path) || statSync(path).size > 8000000)
        throw Error('Select a local screenshot.')
    }
  // Keep only schema fields. Do not pass extra JSON fields to a provider.
  return {
    ...Object.fromEntries(Object.keys(defaults).map((k) => [k, data[k as keyof typeof defaults]])),
    components: data.components.map(({ name, source, usage, variants }) => ({
      name,
      source,
      usage,
      variants,
    })),
  } as typeof defaults
}

export function system(root: string, text: string) {
  return JSON.stringify(parseDefinition(text, root))
}

// Keep the existing keys so that earlier installations can still read the project.
export function registry(s: Store, project: string) {
  const raw = setting(s, project, 'system')
  const definition = raw ? parseDefinition(raw) : defaults
  return { definition, revision: key(definition), raw }
}

export function saveDefinition(s: Store, project: string, text: string, expected: string) {
  return transaction(s.db, () => {
    const current = registry(s, project)
    if (expected !== current.raw)
      throw Error('The design system changed. Open Design settings again.')
    const next = system(projectRoot(s, project), text)
    if (next !== current.raw) {
      set(s, project, 'previousSystem', current.raw || JSON.stringify(defaults))
      set(s, project, 'system', next)
    }
    return registry(s, project)
  })
}
