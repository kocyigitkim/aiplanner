import { languages, type Language } from './translator'

export const choices = ['auto', ...languages] as const
function isLanguage(value: unknown): value is Language {
  return languages.some(code => code === value)
}
export function resolveLocale(choice: unknown, host: string): Language {
  const code = choice === 'auto' || choice == null ? host.toLowerCase().split(/[-_]/)[0] : choice
  return isLanguage(code) ? code : 'en'
}

const regions = { en: 'en-US', tr: 'tr-TR', de: 'de-DE', es: 'es-ES', it: 'it-IT', fr: 'fr-FR' }
export function regional(code = language) {
  return regions[code]
}

export let language: Language = 'en'
const listeners = new Set<(locale: Language) => void>()
export function onLanguageChange(listener: (locale: Language) => void) {
  listeners.add(listener)
  return { dispose: () => listeners.delete(listener) }
}
export function setLanguage(choice: unknown, host: string) {
  const next = resolveLocale(choice, host)
  if (language === next) return
  language = next
  for (const listener of listeners) listener(next)
}

export type Preferences = {
  language?: unknown
  conversationLanguage?: unknown
  projectLanguage?: unknown
}

export function languagePolicy(input: Preferences, host: string) {
  const chat = input.conversationLanguage
  return {
    ui: resolveLocale(input.language, host),
    conversation: isLanguage(chat) ? chat : 'auto',
    project: 'en',
  } as const
}
