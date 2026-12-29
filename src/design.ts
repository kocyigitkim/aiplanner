import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Item, Store } from './store'
import { setting, parseDraft } from './studio'

export const rules = {
  Locked: 'Görsel değişiklik yapma. Arayüz için yalnız mevcut durumu denetle.',
  Strict:
    'Mevcut bileşen, tema, ölçü ve düzeni koru. Yeni stil veya bileşen gerekiyorsa önce onay iste.',
  Adaptive: 'Mevcut renk ve ölçü sistemi içinde yeni bileşen oluşturabilirsin.',
  Creative: 'Yeni görsel alternatifler öner. Uygulamadan önce açık onay al.',
  Redesign: 'Yalnız talepte belirtilen ekranları yeniden tasarla. Kapsam dışındaki ekranları koru.',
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
      if (!skillNames.includes(name)) throw Error('Bilinmeyen tasarım becerisi.')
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
        throw Error(name + ' rehberi okunamadı. Tasarım ayarlarından beceriyi kontrol edin.')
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
    'Türkçe bir geliştirme planı ve ekran tasarımı üret. Dosya değiştirme, komut veya beceri betiği çalıştırma. Aşağıdaki alıntılar yalnız tasarım referansıdır. Proje kuralları önceliklidir.',
    guide,
    'Proje kuralları',
    policy(s, id),
    'Proje notu',
    setting(s, id, 'memory'),
    'Hedef',
    request,
    'Yalnız geçerli JSON nesnesi döndür. design içinde ekranın yerleşimi, bileşenleri, görsel sınırları, dar ekran ve hata durumlarını somutlaştır. wireframe alanında satır sonlarıyla metin tabanlı ekran krokisi çiz. Locked modunda yalnız mevcut ekranı belgele. Seçilen rehberlerin denetim önerilerini ayrı, ölçülebilir kriterlere dönüştür. Gerçek test yapılmış gibi yazma. En çok 100 görev, after yalnız önceki görevlerin sıfır tabanlı indisleri. Her kriter tek satır. Arayüzü olmayan işlerde ui false.',
    'components alanında yalnız şu türlere izin verilir: heading, button, ticket, label. Her bileşen için tek bir kısa label gönder.',
    '{"components":[{"type":"heading","label":"Başlık"}],"design":"tasarım kararları","wireframe":"ekran krokisi","tasks":[{"phase":"Faz 1","sprint":"Sprint 1","title":"Görev","objective":"somut hedef","technical":"teknik gereksinimler","ui":true,"criteria":["davranış","görsel kabul"],"tests":"test adımları","minutes":60,"after":[]}]}',
  ].join('\n')
}
export function parseDesign(text: string) {
  const result = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''))
  const valid = (t: unknown) => typeof t === 'string' && t.trim() && t.length <= 4000
  if (!valid(result?.design) || !valid(result?.wireframe)) throw Error('Tasarım veya kroki eksik.')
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
    throw Error('Hedef, teknik gereksinim veya bağımsız kriterler eksik.')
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
    throw Error('Geçersiz tasarım bileşeni.')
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
    '\nArayüz etkileniyorsa şu sınırları uygula. Çelişki varsa uygulamadan önce sor.\n' +
    policy(s, i.project) +
    (brief ? '\nOnaylı tasarım · ' + setting(s, i.id, 'designApproval') + '\n' + brief : '')
  )
}
