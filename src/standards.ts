import { memoryText } from './memory'
import { skillRequirements, GuideSource } from './design'
import { decodeCapture, ImageSample } from './visualRegression'
import { compliance } from './designCompliance'
import { readFileSync, statSync } from 'node:fs'
import { defaults, localFile } from './designRegistry'
export { defaults, system, localFile } from './designRegistry'
import { key, Store, Item } from './store'
import { setting, set } from './studio'
import { policy, selected, guidance } from './design'

export function sources(s: Store, p: string) {
  return selected(s, p).map((name) => {
    const guide = guidance([name])
    return {
      name,
      version: guide.split('\n')[0].split(' ')[1] || key(guide).slice(0, 12),
      hash: key(guide),
      sections: guide
        .split('\n')
        .filter((x) => /^##+ /.test(x))
        .map((x) => x.slice(0, 100)),
    }
  })
}
export function signature(s: Store, i: Item) {
  return key(
    policy(s, i.project),
    setting(s, i.project, 'system'),
    sources(s, i.project),
    i.parent,
    i.title,
    i.description,
    i.criteria,
    setting(s, i.id, 'designBrief'),
  )
}
export function approve(s: Store, i: Item) {
  set(s, i.id, 'designApproval', signature(s, i))
  set(s, i.id, 'approvedAt', new Date().toISOString())
  set(s, i.id, 'sources', JSON.stringify(sources(s, i.project)))
}
export function currentDesign(s: Store, i: Item) {
  if (setting(s, i.id, 'designBrief') && setting(s, i.id, 'designApproval') !== signature(s, i))
    throw Error('Design approval is missing or changed. Use Design to check the task again.')
}
export function visualCheck(s: Store, i: Item, run: string) {
  if (!setting(s, i.id, 'designBrief')) return
  currentDesign(s, i)
  if (JSON.parse(setting(s, i.id, 'findings:' + run) || 'null')?.issues.length)
    throw Error('The design has open issues.')
  if (setting(s, i.id, 'scope:' + run) !== signature(s, i))
    throw Error('The design changed. Start a new run.')
  if (setting(s, i.id, 'visual:' + run) !== signature(s, i))
    throw Error('Approve the design for this run first.')
  const required = sources(s, i.project)
  if (required.length) {
    const audit = JSON.parse(setting(s, i.id, 'audit:' + run) || 'null')
    if (
      !audit?.skillChecks ||
      required.some(
        (g) => !audit.skillChecks.some((c: GuideSource) => c.name === g.name && c.hash === g.hash),
      )
    )
      throw Error('Supply the approved design skill evidence for this run.')
  }
}
export function validCapture(png: Buffer, width: number) {
  return !!decodeCapture(png, width)
}
export function audit(root: string, file: string, mode: string) {
  return inspectAudit(root, file, mode).hash
}
export function inspectAudit(
  root: string,
  file: string,
  mode: string,
  guides: GuideSource[] = [],
  definition = defaults,
) {
  const samples: ImageSample[] = []
  const path = localFile(root, file)
  if (statSync(path).size > 100000) throw Error('The report is too large.')
  const raw = readFileSync(path, 'utf8'),
    data = JSON.parse(raw)
  if (
    data.findings !== undefined &&
    (!Array.isArray(data.findings) ||
      data.findings.some((f: any) => ['critical', 'high', 'pending'].includes(f?.severity)))
  )
    throw Error('A critical issue or a missing measurement prevents approval.')
  if (!Array.isArray(data.screens) || data.screens.length !== 9)
    throw Error('Supply nine screenshots.')
  for (const theme of ['light', 'dark', 'hc'])
    for (const width of [320, 480, 1024]) {
      const row = data.screens.find((r: any) => r.theme === theme && r.width === width)
      if (
        !row ||
        row.overflow !== false ||
        row.trap !== false ||
        row.keyboard !== true ||
        row.focus !== true ||
        row.motion !== true ||
        !Number.isFinite(row.contrast) ||
        row.contrast < 4.5 ||
        typeof row.changed !== 'boolean' ||
        (mode === 'Locked' && row.changed)
      )
        throw Error(theme + ' ' + width + ' · Missing or failed visual check.')
      const image = localFile(root, row.file)
      if (!/\.png$/i.test(image)) throw Error('Select a PNG image.')
      if (statSync(image).size > 8000000) throw Error('The image is too large.')
      const png = readFileSync(image)
      const decoded = decodeCapture(png, width)
      if (!decoded || key(png.toString('base64')) !== row.hash) throw Error('The image changed.')
      samples.push({ theme, width, ...decoded })
    }
  if (
    data.screen !== undefined &&
    (typeof data.screen !== 'string' || !/^[a-zA-Z0-9_.-]{1,100}$/.test(data.screen))
  )
    throw Error('Use a short screen ID.')
  return {
    hash: key(raw),
    samples,
    skillChecks: verifySkillChecks(guides, definition, data),
    screen: data.screen as string | undefined,
  }
}

// Preserve only paths, flags and a digest, never diff contents.
export function designFindings(diff: string, definition: typeof defaults, mode: string) {
  const files = [...new Set([...diff.matchAll(/^(?:\+\+\+ b\/|--- a\/)(.+)$/gm)].map((m) => m[1]))]
  const visual = files.filter((f) =>
    /\.(?:[jt]sx?|css|s[ac]ss|html?|vue|svelte|svg|png|webp|swift|dart)$/i.test(f),
  )
  const additions = diff
    .split('\n')
    .filter((line) => /^\+[^+]/.test(line))
    .join('\n')
  const issues: string[] = []
  const blocked = files.filter((f) =>
    definition.protectedAreas.some((a) => f === a || f.startsWith(a + '/')),
  )
  if (blocked.length) issues.push('Protected area · ' + blocked.join(', '))
  if (mode === 'Locked' && visual.length) issues.push('Locked · ' + visual.join(', '))
  if (mode === 'Redesign' && visual.some((f) => !definition.components.some((c) => c.source === f)))
    issues.push('Screen outside the catalog')
  if (
    mode === 'Adaptive' &&
    [...additions.matchAll(/#[a-f\d]{3,8}\b/gi)].some((m) => !definition.colors.includes(m[0]))
  )
    issues.push('Color outside the theme')
  if (mode === 'Strict') issues.push(...compliance(diff, definition))
  const review = mode === 'Strict' || mode === 'Creative'
  return { hash: key(diff), files: visual, issues, review: review && visual.length > 0 }
}

export function verifySkillChecks(
  guides: GuideSource[],
  definition: typeof defaults,
  data: { skillChecks?: unknown; screens: { theme: string; width: number; contrast: number }[] },
) {
  if (!guides.length) return []
  const rows = data.skillChecks
  if (!Array.isArray(rows) || rows.length !== guides.length)
    throw Error(
      'Supply one skill check for each guide. Check ' + guides.map((g) => g.name).join(', ') + '.',
    )
  return skillRequirements(guides).map((guide) => {
    const entry = rows.find((e) => e?.name === guide.name)
    const screen = data.screens.find((r) => r.theme === entry?.theme && r.width === entry?.width)
    if (
      !entry ||
      entry.hash !== guide.hash ||
      entry.check !== guide.check ||
      !screen ||
      !Number.isFinite(entry.value) ||
      typeof entry.element !== 'string' ||
      !entry.element.trim()
    )
      throw Error('Check the guide and measurement for ' + guide.name + '.')
    if (
      guide.check === 'spacing'
        ? !definition.spacing.includes(entry.value)
        : entry.value !== screen.contrast || entry.value < 4.5
    )
      throw Error('The measurement does not match the approved check for ' + guide.name + '.')
    const element = memoryText(entry.element.trim(), 120)
    return {
      name: guide.name,
      hash: guide.hash,
      check: guide.check,
      element,
      theme: screen.theme,
      width: screen.width,
      value: entry.value,
    }
  })
}
