/**
 * The zoom items of the in-app Display menu (upstream issue 1335). The native
 * Display menu has its own test in `src/main/__tests__/menu.test.ts`.
 */

import * as MenuPrimitive from '@radix-ui/react-menubar'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

import { EDITOR_CAPABILITIES } from '@root/middleware/shared/ports/platform-capabilities'
import type { ThemePort } from '@root/middleware/shared/ports/theme-port'
import type { UiZoomPort } from '@root/middleware/shared/ports/ui-zoom-port'
import { PlatformProvider } from '@root/middleware/shared/providers'
import type { PlatformPorts } from '@root/middleware/shared/providers/types'

import { createOpenPLCStore, OpenPLCStoreProvider } from '../../../../../store'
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

function makePorts(uiZoom: UiZoomPort | undefined): PlatformPorts {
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
    uiZoom,
  }
}

const openMenu = (uiZoom: UiZoomPort | undefined) => {
  const store = createOpenPLCStore()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OpenPLCStoreProvider store={store}>
      <PlatformProvider ports={makePorts(uiZoom)}>{children}</PlatformProvider>
    </OpenPLCStoreProvider>
  )
  render(
    <MenuPrimitive.Root>
      <DisplayMenu />
    </MenuPrimitive.Root>,
    { wrapper },
  )
  fireEvent.keyDown(screen.getByRole('menuitem', { name: /display/i }), { key: 'Enter' })
}

const item = (name: string) => screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })

describe('Display menu window zoom', () => {
  it('sends Zoom In, Zoom Out, and Reset Zoom to the port', () => {
    const uiZoom = { zoomIn: jest.fn(), zoomOut: jest.fn(), reset: jest.fn() }
    openMenu(uiZoom)

    fireEvent.click(item('Zoom In'))
    fireEvent.click(item('Zoom Out'))
    fireEvent.click(item('Reset Zoom'))

    expect(uiZoom.zoomIn).toHaveBeenCalledTimes(1)
    expect(uiZoom.zoomOut).toHaveBeenCalledTimes(1)
    expect(uiZoom.reset).toHaveBeenCalledTimes(1)
  })

  it('shows the items as off when there is no port', () => {
    openMenu(undefined)

    expect(item('Zoom In').getAttribute('aria-disabled')).toBe('true')
    expect(item('Reset Zoom').getAttribute('aria-disabled')).toBe('true')
  })
})
