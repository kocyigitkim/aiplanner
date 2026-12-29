import { realpathSync, statSync, readFileSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { key, Store, Item } from './store'
import { setting, set } from './studio'
import { policy, selected, guidance } from './design'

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
export function system(root: string, text: string) {
  const data: typeof defaults = JSON.parse(text)
  const valid = (x: unknown) => typeof x === 'string' && x.trim() && x.length <= 180
  const strings = (x: string[]) => Array.isArray(x) && x.every(valid)
  if (
    text.length > 20000 ||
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
    localFile(root, c.source)
  }
  for (const file of data.references) {
    const path = localFile(root, file)
    if (!/\.(png|jpe?g|webp)$/i.test(path) || statSync(path).size > 8000000)
      throw Error('Select a local screenshot.')
  }
  return JSON.stringify(data)
}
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
}
export function audit(root: string, file: string, mode: string) {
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
      if (!/\.png$/i.test(image)) throw Error('PNG gerekli.')
      if (statSync(image).size > 8000000) throw Error('The image is too large.')
      const png = readFileSync(image)
      if (!validCapture(png, width) || key(png.toString('base64')) !== row.hash)
        throw Error('The image changed.')
    }
  return key(raw)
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
  const blocked = visual.filter((f) =>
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
  const review = mode === 'Strict' || mode === 'Creative'
  return { hash: key(diff), files: visual, issues, review: review && visual.length > 0 }
}

import { crc32, inflateSync } from 'node:zlib'

// The capture tool produces non-interlaced 8-bit RGB/RGBA screenshots.
export function validCapture(png: Buffer, width: number) {
  if (
    png.length < 57 ||
    png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR' ||
    png.readUInt32BE(16) !== width
  )
    return false
  const height = png.readUInt32BE(20),
    channels = png[25] === 6 ? 4 : 3
  if (
    !height ||
    height > 8192 ||
    png[24] !== 8 ||
    ![2, 6].includes(png[25]) ||
    png[26] ||
    png[27] ||
    png[28]
  )
    return false
  const blocks: Buffer[] = []
  for (let at = 8; at + 12 <= png.length;) {
    const end = at + 8 + png.readUInt32BE(at),
      tag = png.toString('ascii', at + 4, at + 8)
    if (end + 4 > png.length || crc32(png.subarray(at + 4, end)) !== png.readUInt32BE(end))
      return false
    if (tag === 'IDAT') blocks.push(png.subarray(at + 8, end))
    if (tag === 'IEND') {
      if (end + 4 !== png.length || end !== at + 8 || !blocks.length) return false
      const stride = 1 + width * channels
      try {
        const bytes = inflateSync(Buffer.concat(blocks), { maxOutputLength: height * stride })
        if (bytes.length !== height * stride) return false
        for (let row = 0; row < height; row++) if (bytes[row * stride] > 4) return false
        return true
      } catch {
        return false
      }
    }
    at = end + 4
  }
  return false
}
