/**
 * The name of a programming language in the language of the interface (roadmap P14). The IEC
 * short name (LD, ST, IL, FBD, SFC) stays the same in each language; the long name follows the
 * terms of the course, for example "Diagramë shkallë" for a ladder diagram.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { ConvertToLangShortenedFormat } from '../utils/formatters/POU'

/** Gives a function from the English long name of a language (as PouLanguageSources holds it) to its name. */
export function useLanguageName(): (value: string) => string {
  const { t } = useTranslation('ui')
  return useCallback(
    (value: string) => {
      switch (ConvertToLangShortenedFormat(value)) {
        case 'ld':
          return t('language.ld')
        case 'st':
          return t('language.st')
        case 'il':
          return t('language.il')
        case 'fbd':
          return t('language.fbd')
        case 'sfc':
          return t('language.sfc')
        case 'python':
          return t('language.python')
        case 'cpp':
          return t('language.cpp')
        default:
          return value
      }
    },
    [t],
  )
}
