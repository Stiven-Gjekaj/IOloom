import { createEditorLanguageAdapter } from '../language-adapter'

let pushChange: ((language: unknown) => void) | null = null
const unsubscribe = jest.fn()

beforeEach(() => {
  pushChange = null
  unsubscribe.mockClear()
  window.bridge = {
    languageGet: jest.fn().mockResolvedValue('sq'),
    languageSet: jest.fn(),
    onLanguageChanged: jest.fn().mockImplementation((callback: (language: unknown) => void) => {
      pushChange = callback
      return unsubscribe
    }),
  } as unknown as typeof window.bridge
})

describe('editor language adapter', () => {
  it('reads the language from main, and reads a value that is not a text as empty', async () => {
    await expect(createEditorLanguageAdapter().get()).resolves.toBe('sq')
    jest.mocked(window.bridge.languageGet).mockResolvedValue(3)
    await expect(createEditorLanguageAdapter().get()).resolves.toBe('')
  })

  it('sends a change to main', () => {
    createEditorLanguageAdapter().set('en')
    expect(window.bridge.languageSet).toHaveBeenCalledWith('en')
  })

  it('passes each change on and hands back the bridge unsubscribe', () => {
    const callback = jest.fn()
    const unsub = createEditorLanguageAdapter().onChanged(callback)
    pushChange?.('sq')
    expect(callback).toHaveBeenCalledWith('sq')
    expect(unsub).toBe(unsubscribe)
  })
})
