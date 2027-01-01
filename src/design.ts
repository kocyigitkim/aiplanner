import { skillPrompt } from './skillSelection'
import { registry } from './designRegistry'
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
  const { definition, revision } = registry(s, id)
  const { references, ...tokens } = definition
  return [
    mode + ' · ' + rules[mode],
    setting(s, id, 'designRules'),
    'Design system revision · ' + revision,
    JSON.stringify(tokens),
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
// Keep approved and explicitly requested design work, even for test-only changes.
export function needsDesign(s: Store, i: Item) {
  if (setting(s, i.id, 'designBrief') || setting(s, i.id, 'sources')) return true
  const scope = [i.title, i.criteria, i.description, setting(s, i.project, 'designRules')].join(
    '\n',
  )
  if (
    /\b(?:interface-design|impeccable|design skills?|accessibility|contrast|spacing|wireframe|redesign|typography|animation|responsive)\b|\.(?:s?css|less|html?|vue|svelte|tsx|jsx)\b/i.test(
      scope,
    )
  )
    return true
  const actions = scope.replace(/^Alternative · .*$/gm, '')
  if (
    /\b(?:add|change|update|create|style|adjust|check|audit|verify)\b[^.\n]{0,80}\b(?:ui|interface|layout|styles?|colors?|buttons?|controls?|components?|appearance|theme|screen|panel)\b/i.test(
      actions,
    )
  )
    return true
  const criteria = scope.match(/^Design criteria · (.*)$/m)?.[1] ?? ''
  if (
    /\b(?:no (?:ui|interface|visual|design|style) changes?|(?:keep|leave) [^.]{0,90}\b(?:labels?|styles?|controls?|layout|appearance|interface|ui|design|components?)\b[^.]{0,40}unchanged|no (?:ui|interface) work)\b/i.test(
      criteria,
    )
  )
    return false
  // For incomplete plans, keep the project defaults unless the scope is clearly technical.
  return !/\b(?:database migration|backend service|command.line tool|api endpoint|sql query)\b/i.test(
    actions,
  )
}

export function taskDesign(s: Store, i: Item) {
  const brief = setting(s, i.id, 'designBrief')
  return (
    '\nApply these limits to interface changes. Ask before you proceed if the requirements conflict.\n' +
    (needsDesign(s, i)
      ? 'Use only the applicable sections of the approved design guides.\n'
      : 'Skip optional design guides and scripts. Keep all required checks.\n') +
    skillPrompt(s, i) +
    policy(s, i.project) +
    (brief ? '\n' + evidenceInstructions(s, i) : '') +
    (brief ? '\nApproved design · ' + setting(s, i.id, 'designApproval') + '\n' + brief : '')
  )
}

export type GuideSource = { name: Skill; version: string; hash: string }
const criteriaBySkill: Record<Skill, string> = {
  'interface-design':
    'For `interface-design`, record one spacing measurement in pixels. Match the value to the approved design system.',
  impeccable:
    'For `impeccable`, record the text contrast for one control. Match the screen measurement and verify a ratio of at least 4.5.',
}
export function skillRequirements(sources: GuideSource[]) {
  return sources.map(({ name, version, hash }) => ({
    name,
    version,
    hash,
    check: name === 'interface-design' ? 'spacing' : 'contrast',
    criterion: criteriaBySkill[name],
  }))
}
export function requireSkillCriteria(
  rows: { ui?: boolean; criteria: string[] }[],
  sources: GuideSource[],
) {
  const checks = skillRequirements(sources)
  for (const row of rows)
    if (row.ui) {
      for (const { criterion } of checks)
        if (!row.criteria.includes(criterion)) row.criteria.push(criterion)
    }
}
function evidenceInstructions(s: Store, i: Item) {
  const checks = skillRequirements(JSON.parse(setting(s, i.id, 'sources') || '[]'))
  if (!checks.length) return ''
  return (
    [
      'Use the approved design skill checks. Do not run skill scripts.',
      'In the JSON design report, use screen for a stable screen ID. Include one skillChecks entry for each selected skill.',
      'Copy name, hash and check. Add element, theme, width and the measured number in value. Use a theme and width from screens.',
      JSON.stringify(checks),
    ].join('\n') + '\n'
  )
}

export function designOptions(current: string, translate: (key: string) => string) {
  return Object.entries(rules).map(([id, detail]) => ({
    id, label: translate(id), detail: translate(detail),
    description: id === current ? translate('Active') : '',
  }))
}
