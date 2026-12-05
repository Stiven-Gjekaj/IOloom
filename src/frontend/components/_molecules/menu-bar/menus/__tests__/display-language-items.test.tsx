/**
 * The language items of the in-app Display menu (roadmap P14). The native
 * Display menu has its own test in `src/main/__tests__/menu.test.ts`.
 */

import * as MenuPrimitive from '@radix-ui/react-menubar'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

import { EDITOR_CAPABILITIES } from '@root/middleware/shared/ports/platform-capabilities'
import type { ThemePort } from '@root/middleware/shared/ports/theme-port'
import type { LanguagePort } from '@root/middleware/shared/ports/language-port'
import { PlatformProvider } from '@root/middleware/shared/providers'
import type { PlatformPorts } from '@root/middleware/shared/providers/types'

import { createOpenPLCStore, OpenPLCStoreProvider } from '../../../../../store'
import { i18n } from '../../../../../locales/i18n'
import { DisplayMenu } from '../display'

/** A port whose every method answers `undefined`, except the ones handed in. */
function stubPort<T extends object>(overrides: Partial<T> = {}): T {
  return new Proxy({} as T, {
    get: (_, prop) => {
      if (Reflect.has(overrides, prop)) return Reflect.get(overrides, prop)
      return typeof prop === 'string' ? () => undefined : undefined
    },
  })
}

function makePorts(language: LanguagePort | undefined): PlatformPorts {
  return {
    compiler: stubPort(),
    runtime: stubPort(),
    debugger: stubPort(),
    simulator: stubPort(),
    project: stubPort(),
    device: stubPort(),
    orchestrator: stubPort(),
    system: stubPort(),
    window: stubPort(),
    accelerator: stubPort(),
    theme: stubPort<ThemePort>({
      getCurrentTheme: () => 'light',
      onThemeChanged: () => () => undefined,
      setTheme: () => undefined,
    }),
    versionControl: stubPort(),
    navigation: stubPort(),
    library: stubPort(),
    capabilities: { ...EDITOR_CAPABILITIES, isDevMode: false },
    language,
  }
}

const openMenu = (language: LanguagePort | undefined) => {
  const store = createOpenPLCStore()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OpenPLCStoreProvider store={store}>
      <PlatformProvider ports={makePorts(language)}>{children}</PlatformProvider>
    </OpenPLCStoreProvider>
  )
  render(
    <MenuPrimitive.Root>
      <DisplayMenu />
    </MenuPrimitive.Root>,
    { wrapper },
  )
  fireEvent.keyDown(screen.getByRole('menuitem', { name: /^(display|pamja)$/i }), { key: 'Enter' })
}


const radio = (name: string) => screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) })

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'))
})

describe('Display menu language', () => {
  it('shows each language by its own name, checks the current one, and sends a choice to the port', () => {
    const language: LanguagePort = { get: jest.fn(), set: jest.fn(), onChanged: () => () => undefined }
    openMenu(language)

    expect(radio('English').getAttribute('aria-checked')).toBe('true')
    expect(radio('Shqip').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(radio('Shqip'))
    expect(language.set).toHaveBeenCalledWith('sq')
  })

  it('shows the menu in Albanian when i18next uses Albanian', async () => {
    await act(() => i18n.changeLanguage('sq'))
    openMenu({ get: jest.fn(), set: jest.fn(), onChanged: () => () => undefined })

    expect(screen.getByText('Gjuha')).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: /^Ndrysho temën/ })).toBeTruthy()
    expect(radio('Shqip').getAttribute('aria-checked')).toBe('true')
  })

  it('has no language items when there is no port', () => {
    openMenu(undefined)
    expect(screen.queryByRole('menuitemradio', { name: /^Shqip/ })).toBeNull()
  })
})
