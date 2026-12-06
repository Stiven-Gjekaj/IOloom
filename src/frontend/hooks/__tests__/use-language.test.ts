import type { LanguagePort } from '@root/middleware/shared/ports/language-port'
import { waitFor } from '@testing-library/react'

import { connectLanguage } from '../use-language'

function fakePort(initial: string) {
  let push: ((language: string) => void) | null = null
  const unsubscribe = jest.fn()
  const port: LanguagePort = {
    get: jest.fn().mockResolvedValue(initial),
    set: jest.fn(),
    onChanged: (callback) => {
      push = callback
      return unsubscribe
    },
  }
  return { port, push: (language: string) => push?.(language), unsubscribe }
}

describe('connectLanguage', () => {
  it('makes i18next use the setting, now and at each change, until it is disconnected', async () => {
    const i18n = { changeLanguage: jest.fn().mockResolvedValue(undefined) }
    const { port, push, unsubscribe } = fakePort('sq')

    const disconnect = connectLanguage(i18n, port)
    await waitFor(() => expect(i18n.changeLanguage).toHaveBeenCalledWith('sq'))
    push('en')
    expect(i18n.changeLanguage).toHaveBeenLastCalledWith('en')

    disconnect()
    expect(unsubscribe).toHaveBeenCalled()
    push('sq')
    expect(i18n.changeLanguage).toHaveBeenCalledTimes(2)
  })

  it('uses English for a code that is not a known language', async () => {
    const i18n = { changeLanguage: jest.fn().mockResolvedValue(undefined) }
    connectLanguage(i18n, fakePort('xx').port)
    await waitFor(() => expect(i18n.changeLanguage).toHaveBeenCalledWith('en'))
  })

  it('does nothing on a platform without the setting', () => {
    const i18n = { changeLanguage: jest.fn() }
    connectLanguage(i18n, undefined)()
    expect(i18n.changeLanguage).not.toHaveBeenCalled()
  })
})
