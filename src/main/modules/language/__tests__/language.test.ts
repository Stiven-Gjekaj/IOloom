import type { BrowserWindow } from 'electron'

import { createLanguageSetting } from '../index'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const listeners = new Map<string, (...args: unknown[]) => unknown>()
jest.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
    on: (channel: string, fn: (...args: unknown[]) => unknown) => listeners.set(channel, fn),
  },
}))

const values = new Map<string, unknown>()
jest.mock('../../store', () => ({
  store: {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => values.set(key, value),
  },
}))

const send = jest.fn()
const window = { isDestroyed: () => false, webContents: { send } } as unknown as BrowserWindow

beforeEach(() => {
  handlers.clear()
  listeners.clear()
  values.clear()
  send.mockClear()
})

describe('createLanguageSetting', () => {
  it('reads English until the user picks a language', () => {
    const setting = createLanguageSetting(() => window)
    expect(setting.get()).toBe('en')
    expect(handlers.get('language:get')?.()).toBe('en')
  })

  it('reads a stored value that is not a known language as English', () => {
    values.set('language', 'xx')
    expect(createLanguageSetting(() => window).get()).toBe('en')
  })

  it('stores a change and tells the window and the local listeners', () => {
    const setting = createLanguageSetting(() => window)
    const listener = jest.fn()
    setting.onChange(listener)

    setting.set('sq')

    expect(values.get('language')).toBe('sq')
    expect(setting.get()).toBe('sq')
    expect(send).toHaveBeenCalledWith('language:changed', 'sq')
    expect(listener).toHaveBeenCalledWith('sq')
  })

  it('takes a known language from the in-app menu and ignores anything else', () => {
    const setting = createLanguageSetting(() => window)
    const set = listeners.get('language:set')

    set?.({}, 'de')
    set?.({}, 1)
    expect(setting.get()).toBe('en')

    set?.({}, 'sq')
    expect(setting.get()).toBe('sq')
  })
})
