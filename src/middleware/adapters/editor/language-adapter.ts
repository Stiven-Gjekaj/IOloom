/**
 * Editor LanguagePort adapter: the main-process language setting
 * (`src/main/modules/language`) over IPC.
 */

import type { LanguagePort } from '../../shared/ports/language-port'

const asCode = (value: unknown): string => (typeof value === 'string' ? value : '')

export function createEditorLanguageAdapter(): LanguagePort {
  return {
    async get() {
      return asCode(await window.bridge.languageGet())
    },

    set(language) {
      window.bridge.languageSet(language)
    },

    onChanged(callback) {
      return window.bridge.onLanguageChanged((language) => callback(asCode(language)))
    },
  }
}
