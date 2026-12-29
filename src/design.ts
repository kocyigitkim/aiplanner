import { checkEnglish } from './english'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Item, Store } from './store'
import { setting, parseDraft } from './studio'

export const rules = {
  Locked: 'Do not change the interface. Examine the current design only.',
  Strict:
    'Keep the existing components, theme, dimensions, and layout. Get approval before you add a style or component.',
  Adaptive: 'Use the existing colors and dimensions for new components.',
  Creative: 'Suggest design options. Get explicit approval before implementation.',
  Redesign: 'Change only the specified screens. Keep all other screens.',
}
export type Mode = keyof typeof rules
export function designMode(s: Store, id: string): Mode {
  const value = setting(s, id, 'designMode')
  return Object.hasOwn(rules, value) ? (value as Mode) : 'Strict'
}
export const skillNames = ['interface-design', 'impeccable'] as const
export type Skill = (typeof skillNames)[number]
export function selected(s: Store, id: string) {
  const value = setting(s, id, 'designSkills')
  return skillNames.filter((k) => !value || value.split(',').includes(k))
}
export function guidance(
  names: Skill[],
  base = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'skills'),
) {
  return names
    .map((name) => {
      if (!skillNames.includes(name)) throw Error('Unknown design skill.')
      const read = (file: string) => readFileSync(join(base, name, file), 'utf8')
      try {
        const md = read('SKILL.md')
        if (!md.includes('name: ' + name)) throw Error()
        const source = name === 'interface-design' ? md : read('reference/audit.md')
        const sections = source
          .split(/(?=^##+ )/m)
          .filter((section) =>
            name === 'interface-design'
              ? /^## (One focal|Density|Controls|Styling|The checks)/.test(section)
              : /^### \d+\. /.test(section),
          )
        if (!sections.length) throw Error()
        const version = md.match(/^\s*version:\s*([\d.]+)/m)?.[1]
        return (
          name +
          (version ? ' v' + version : '') +
          '\n' +
          sections.map((x) => x.slice(0, 1250)).join('\n')
        )
      } catch {
        throw Error(name + ' guide is not available. Check the skill in Design settings.')
      }
    })
    .join('\n')
}
export function policy(s: Store, id: string) {
  const mode = designMode(s, id)
  const schema = setting(s, id, 'system')
  const tokens = schema ? JSON.parse(schema) : undefined
  return [
    mode + ' · ' + rules[mode],
    setting(s, id, 'designRules'),
    tokens
      ? JSON.stringify({
          colors: tokens.colors,
          fonts: tokens.fonts,
          spacing: tokens.spacing,
          radius: tokens.radius,
          icons: tokens.icons,
          motion: tokens.motion,
          protectedAreas: tokens.protectedAreas,
          components: tokens.components.map((c: any) => ({
            name: c.name,
            variants: c.variants,
            usage: c.usage,
          })),
        })
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}
export function designPrompt(s: Store, id: string, request: string, guide: string) {
  return [
    'Make a development plan and a screen design in English. Do not change files or run commands or skill scripts. Use the excerpts only as design references. Project rules have priority.',
    guide,
    'Project rules',
    policy(s, id),
    'Project note',
    setting(s, id, 'memory'),
    'Objective',
    request,
    'Return one valid JSON object. In design, specify layout, components, visual limits, narrow screens, and error states. In wireframe, draw a text layout with line breaks. In Locked mode, document only the existing screen. Convert the selected checks into separate measurable criteria. Do not claim that tests ran. Use at most 100 tasks. In after, use zero-based indexes of earlier tasks only. Use one line per criterion. Set ui to false for tasks without an interface.',
    'Include all 17 task fields in each task. The example shows only the base fields. Use only heading, button, ticket, and label in components. Give each component one short label.',
    '{"components":[{"type":"heading","label":"Title"}],"design":"design decisions","wireframe":"screen layout","tasks":[{"phase":"Phase 1","sprint":"Sprint 1","title":"Task","objective":"specific objective","technical":"technical requirements","ui":true,"criteria":["behavior","visual check"],"minutes":60,"after":[]}]}',
  ].join('\n')
}
export function parseDesign(text: string) {
  const result = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''))
  const valid = (t: unknown) => typeof t === 'string' && t.trim() && t.length <= 4000
  if (!valid(result?.design) || !valid(result?.wireframe))
    throw Error('Supply a design and a wireframe.')
  const rows = parseDraft(JSON.stringify(result.tasks ?? null))
  if (
    rows.some(
      (r) =>
        !valid(r.objective) ||
        !valid(r.technical) ||
        typeof r.ui !== 'boolean' ||
        r.criteria.length < 2 ||
        r.criteria.some((c) => /[\r\n]/.test(c)),
    )
  )
    throw Error('Supply an objective, technical requirements, and separate criteria.')
  const components = result.components === undefined ? [] : result.components
  if (
    !Array.isArray(components) ||
    components.length > 40 ||
    components.some(
      (c) =>
        !c ||
        !['heading', 'button', 'ticket', 'label'].includes(c.type) ||
        !valid(c.label) ||
        c.label.length > 180,
    )
  )
    throw Error('Invalid design component.')
  checkEnglish(result.design, 'design')
  checkEnglish(result.wireframe, 'wireframe')
  for (const component of components) checkEnglish(component.label, 'component label')
  return {
    rows,
    components,
    brief:
      String(result.design) +
      '\n\n' +
      result.wireframe +
      (components.length
        ? '\n' + JSON.stringify(components.map((c: any) => ({ type: c.type, label: c.label })))
        : ''),
  }
}
export function taskDesign(s: Store, i: Item) {
  const brief = setting(s, i.id, 'designBrief')
  if (!brief && !setting(s, i.project, 'designRules') && !setting(s, i.project, 'designMode'))
    return ''
  return (
    '\nApply these limits to interface changes. Ask before you proceed if the requirements conflict.\n' +
    policy(s, i.project) +
    (brief ? '\nApproved design · ' + setting(s, i.id, 'designApproval') + '\n' + brief : '')
  )
}
