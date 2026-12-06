import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import * as en from './en'
import { DEFAULT_LANGUAGE } from './languages'
import * as sq from './sq'

export const defaultNS = 'translation'
export const resources = { en, sq } as const

void i18n.use(initReactI18next).init({
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  ns: Object.keys(resources.en),
  defaultNS,
  resources,
  interpolation: {
    escapeValue: false,
  },
})

export { i18n }
