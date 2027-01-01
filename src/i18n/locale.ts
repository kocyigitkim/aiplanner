import type { Language } from './translator'

export const choices = ['auto', 'en', 'tr'] as const
export function resolveLocale(choice: unknown, host: string): Language {
  if (choice === 'tr' || choice === 'en') return choice
  return /^tr(?:[-_]|$)/i.test(host) ? 'tr' : 'en'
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
    conversation: chat === 'tr' || chat === 'en' ? chat : 'auto',
    project: 'en',
  } as const
}
