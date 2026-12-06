/**
 * The language of the interface in the renderer (roadmap P14). The main process
 * keeps the setting; `connectLanguage` makes i18next follow it. A component that
 * reads its text with `useTranslation` shows the new language at once.
 */
import type { i18n as I18n } from 'i18next'

import type { LanguagePort } from '../../middleware/shared/ports/language-port'
import { DEFAULT_LANGUAGE, isLanguage } from '../locales/languages'

/** Make i18next use the platform language, now and at each change. Returns the unsubscribe. */
export function connectLanguage(i18n: Pick<I18n, 'changeLanguage'>, port: LanguagePort | undefined): () => void {
  if (!port) return () => undefined
  let active = true
  const apply = (language: string) => {
    if (active) void i18n.changeLanguage(isLanguage(language) ? language : DEFAULT_LANGUAGE)
  }
  port
    .get()
    .then(apply)
    .catch(() => undefined)
  const unsubscribe = port.onChanged(apply)
  return () => {
    active = false
    unsubscribe()
  }
}
