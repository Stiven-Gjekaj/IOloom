/**
 * The language of the user interface (roadmap P14). The main process keeps it
 * with the other editor settings, so the native menu and the window use the
 * same language, also after a restart. English by default.
 *
 * IPC channels:
 *   - language:get     (invoke) the language now
 *   - language:set     (send)   the in-app menu changes it
 *   - language:changed (to the window) each change, from either menu
 */

import { type BrowserWindow, ipcMain } from 'electron'

import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../../../frontend/locales/languages'
import { store } from '../store'

export interface LanguageSetting {
  get(): Language
  set(language: Language): void
  /** Each change, from either menu. The native menu rebuilds itself on it. */
  onChange(listener: (language: Language) => void): void
}

export function createLanguageSetting(getWindow: () => BrowserWindow | null): LanguageSetting {
  const listeners: Array<(language: Language) => void> = []
  const setting: LanguageSetting = {
    get: () => {
      const stored = store.get('language')
      return isLanguage(stored) ? stored : DEFAULT_LANGUAGE
    },
    set: (language) => {
      store.set('language', language)
      const window = getWindow()
      if (window && !window.isDestroyed()) window.webContents.send('language:changed', language)
      for (const listener of listeners) listener(language)
    },
    onChange: (listener) => {
      listeners.push(listener)
    },
  }
  ipcMain.handle('language:get', () => setting.get())
  ipcMain.on('language:set', (_event, language: unknown) => {
    if (isLanguage(language)) setting.set(language)
  })
  return setting
}
