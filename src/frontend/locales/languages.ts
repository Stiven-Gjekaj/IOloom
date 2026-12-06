/**
 * The languages of the user interface. Each one has a folder of the same name
 * next to this file. The main process and the renderer both read this list.
 */

export const LANGUAGES = ['en', 'sq'] as const

export type Language = (typeof LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = 'en'

/** The name of each language, in that language, for the language menu. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  sq: 'Shqip',
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}
