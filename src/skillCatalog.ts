import { readFileSync, statSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Store } from './store'
import { setting, set } from './studio'
import { projectRoot } from './memoryGit'
import { memoryText } from './memory'

export const repositories = [
  ['Leonxlnx/taste-skill', 'design-taste-frontend'],
  ['anthropics/skills', 'frontend-design webapp-testing mcp-builder'],
  ['supabase/agent-skills', 'supabase supabase-postgres-best-practices'],
  ['microsoft/postgres-skills', 'postgresql-best-practices'],
  ['OneWave-AI/claude-skills', 'database-schema-designer'],
  ['donchitos/claude-code-game-studios', 'brainstorm prototype'],
  ['gamedev-skills/awesome-gamedev-agent-skills', 'input-systems game-feel'],
  ['jeffallan/claude-skills', 'typescript-pro api-designer'],
  ['JOHNadonis/claude-code-skills', 'nodejs-backend-patterns'],
  ['ahtishamshahzad/backend-security-audit-skill', 'backend-security-audit'],
  ['souzavinny/backend-security-skills', 'nodejs-api-auditor python-api-auditor'],
]
export const candidates = repositories.flatMap(([repo, list]) =>
  list.split(' ').map((name) => ({
    id: repo + '#' + name,
    name,
    path: '.aiplanner/skills/' + repo + '/' + name + '/SKILL.md',
    commit: '',
    license: '',
    sections: [] as string[],
    providers: ['Codex', 'Claude Code'],
    required: false,
    enabled: false,
    preferred: false,
    digest: '',
  })),
)
export type Entry = (typeof candidates)[number]
export function catalog(s: Store, p: string): Entry[] {
  const saved: Entry[] = JSON.parse(setting(s, p, 'skillCatalog') || '[]')
  return candidates.map((c) => saved.find((x) => x.id === c.id) ?? c)
}
function read(root: string, c: Entry) {
  const file = join(realpathSync(root), c.path)
  if (realpathSync(file) !== file || !statSync(file).isFile() || statSync(file).size > 200000)
    throw Error('Check the local guide.')
  const raw = readFileSync(file, 'utf8')
  if (
    raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1].match(/^name:\s*["']?([\w-]+)/m)?.[1] !== c.name
  )
    throw Error('Check the skill name.')
  const blocks = raw.split(/(?=^## )/m)
  const text = c.sections
    .map((title) => {
      const matches = blocks.filter((b) => b.split('\n')[0].trim() === '## ' + title)
      if (matches.length !== 1) throw Error('Check the section name.')
      return matches[0].trim()
    })
    .join('\n')
  return { digest: createHash('sha256').update(raw).digest('hex'), text: memoryText(text, 1800) }
}
export function prepare(root: string, raw: string) {
  const rows = JSON.parse(raw)
  if (!Array.isArray(rows) || rows.length > candidates.length) throw Error('Check the catalog.')
  const ids = new Set<string>()
  return rows
    .filter((r) => r.enabled)
    .map((r) => {
      const c = candidates.find((x) => x.id === r.id)
      if (
        !c ||
        ids.has(c.id) ||
        r.path !== c.path ||
        r.enabled !== true ||
        !/^[a-f0-9]{40}$/.test(r.commit) ||
        typeof r.license !== 'string' ||
        !r.license.trim() ||
        !Array.isArray(r.sections) ||
        !r.sections.length ||
        !r.sections.every((x: unknown) => typeof x === 'string' && x.trim()) ||
        !Array.isArray(r.providers) ||
        !c.providers.every((v) => r.providers.includes(v))
      )
        throw Error('Check the source, commit, license, providers and sections.')
      ids.add(c.id)
      const entry = {
        ...c,
        enabled: true,
        commit: r.commit,
        license: r.license,
        sections: r.sections,
        preferred: r.preferred === true,
        required: r.required === true,
      }
      return { ...entry, ...read(root, entry) }
    })
}
export function saveCatalog(s: Store, p: string, raw: string, preview: string) {
  const rows = prepare(projectRoot(s, p), raw)
  if (JSON.stringify(rows) !== preview) throw Error('The guide changed. Review it again.')
  set(
    s,
    p,
    'skillCatalog',
    rows.length ? JSON.stringify(rows.map(({ text, ...entry }) => entry)) : '',
  )
}
export function reference(root: string, c: Entry) {
  if (!c.enabled || !candidates.some((x) => x.id === c.id && x.path === c.path))
    return { status: 'Disabled' }
  try {
    const result = read(root, c)
    return result.digest === c.digest
      ? { status: 'Approved', text: result.text }
      : { status: 'Changed' }
  } catch {
    return { status: 'Unavailable' }
  }
}
