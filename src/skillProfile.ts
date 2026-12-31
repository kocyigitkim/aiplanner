import { skillIntent } from './skillIntent'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { memoryPath } from './memory'
const patterns: Record<string, RegExp> = {
  game: /\b(game|godot|unity|unreal|gameplay)\b/i,
  sql: /\b(postgres(?:ql)?|pg|npgsql)\b/i,
  supabase: /\bsupabase\b/i,
  sqlite: /\bsqlite\d*\b/i,
  node: /\b(express|fastify|nestjs|koa|node\.js)\b/i,
  python: /\b(python|fastapi|django|flask)\b/i,
  web: /\b(react|vue|svelte|angular|website|web app|web page|playwright)\b/i,
  types: /\b(typescript|tsconfig)\b/i,
  native: /\b(vscode|vs code)\b/i,
}
function signals(text: string, source: string) {
  return Object.entries(patterns)
    .filter(([, pattern]) => pattern.test(text))
    .map(([domain]) => ({ domain, source }))
}
function manifest(root: string, file: string) {
  try {
    const full = join(root, file)
    if (realpathSync(full) !== full || !statSync(full).isFile() || statSync(full).size > 100000)
      return
    if (file.endsWith('project.godot')) return 'godot'
    const text = readFileSync(full, 'utf8')
    if (file.endsWith('package.json')) {
      const data = JSON.parse(text)
      return Object.keys({ ...data.dependencies, ...data.devDependencies, ...data.engines }).join(
        ' ',
      )
    }
    return text
  } catch {
    return
  }
}
export function profile(root: string, objective: string, files: string[]) {
  const base = realpathSync(root)
  const result = signals(skillIntent(objective), 'Objective')
  const visited = new Set<string>()
  for (const file of files.length ? files : ['index']) {
    const safe = memoryPath(file)
    result.push(...signals(safe, safe))
    if (/\.tsx?$/.test(safe)) result.push({ domain: 'types', source: safe })
    if (/\.py$/.test(safe)) result.push({ domain: 'python', source: safe })
    if (/\.sql$/i.test(safe)) {
      const sql = manifest(base, safe) ?? ''
      if (/\b(jsonb|timestamptz|bigserial|postgresql)\b/i.test(sql))
        result.push({ domain: 'sql', source: safe })
    }
    let dir = dirname(safe)
    while (!visited.has(dir)) {
      visited.add(dir)
      let found = false
      for (const name of [
        'package.json',
        'project.godot',
        'pyproject.toml',
        'requirements.txt',
        'supabase/config.toml',
        'go.mod',
        'Cargo.toml',
      ]) {
        const path = join(dir, name)
        const data = manifest(base, path)
        if (data === undefined) continue
        found = true
        result.push(...signals(name === 'supabase/config.toml' ? 'supabase' : data, path))
      }
      if (found || dir === '.') break
      dir = dirname(dir)
    }
  }
  return result.filter(
    (x) =>
      x.domain !== 'sql' || !result.some((y) => y.domain === 'sqlite' && y.source === 'Objective'),
  )
}
