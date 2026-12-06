/**
 * LanguagePort: the language of the user interface (roadmap P14).
 *
 * Editor adapter: the main process keeps the language with the other editor
 *                 settings, so the native Display menu and the in-app Display
 *                 menu show the same language.
 * Web adapter:    none. Without the port, the interface stays in English.
 */

import type { Unsubscribe } from './types'

export interface LanguagePort {
  /** The language code now, for example 'en' or 'sq'. */
  get(): Promise<string>

  set(language: string): void

  /** Each change, from either Display menu. */
  onChanged(callback: (language: string) => void): Unsubscribe
}
