import { regional } from './locale'
import type { Language } from './translator'

export function formatter(language: Language) {
  const locale = regional(language)
  const number = new Intl.NumberFormat(locale)
  const percent = new Intl.NumberFormat(locale, { style: 'percent' })
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const plural = new Intl.PluralRules(locale)
  const unavailable = { en: 'Unavailable', tr: 'Kullanılamıyor', de: 'Nicht verfügbar',
    es: 'No disponible', it: 'Non disponibile', fr: 'Indisponible' }[language]
  return {
    number: (value?: number) => Number.isFinite(value) ? number.format(value!) : unavailable,
    percent: (value: number) => Number.isFinite(value) ? percent.format(value) : unavailable,
    date: (value: number) => Number.isFinite(new Date(value).getTime()) ? date.format(value) : unavailable,
    count: (value: number, one: string, other: string) =>
      Number.isFinite(value) ? number.format(value) + ' ' + (plural.select(value) === 'one' ? one : other) : unavailable,
    duration(ms: number) {
      if (!Number.isFinite(ms) || ms < 0) return unavailable
      const s = Math.floor(ms / 1000)
      return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
        .map(n => String(n).padStart(2, '0')).join(':')
    },
  }
}
