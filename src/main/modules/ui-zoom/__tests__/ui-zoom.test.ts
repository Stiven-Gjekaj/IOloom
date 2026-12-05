import type { BrowserWindow } from 'electron'

import { createUiZoomSetting } from '../index'

const listeners = new Map<string, (...args: unknown[]) => unknown>()
jest.mock('electron', () => ({
  ipcMain: {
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

const setZoomFactor = jest.fn()
const window = { isDestroyed: () => false, webContents: { setZoomFactor } } as unknown as BrowserWindow

beforeEach(() => {
  listeners.clear()
  values.clear()
  setZoomFactor.mockClear()
})

describe('createUiZoomSetting', () => {
  it('reads 100 % until the user changes the zoom', () => {
    const setting = createUiZoomSetting(() => window)
    expect(setting.getFactor()).toBe(1)
  })

  it('stores each change and sets it on the window', () => {
    const setting = createUiZoomSetting(() => window)

    setting.zoomIn()
    setting.zoomIn()
    expect(values.get('ui_zoom')).toBe(1.25)
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.25)

    setting.zoomOut()
    expect(values.get('ui_zoom')).toBe(1.1)

    setting.reset()
    expect(values.get('ui_zoom')).toBe(1)
    expect(setZoomFactor).toHaveBeenLastCalledWith(1)
  })

  it('keeps the zoom for the next start of the editor', () => {
    createUiZoomSetting(() => window).zoomOut()

    const afterRestart = createUiZoomSetting(() => window)
    afterRestart.apply()

    expect(afterRestart.getFactor()).toBe(0.9)
    expect(setZoomFactor).toHaveBeenLastCalledWith(0.9)
  })

  it('applies a sane factor when the stored value is bad', () => {
    values.set('ui_zoom', 9)
    const setting = createUiZoomSetting(() => window)
    setting.apply()
    expect(setZoomFactor).toHaveBeenLastCalledWith(2)
  })

  it('does not touch a closed window', () => {
    const closed = { isDestroyed: () => true, webContents: { setZoomFactor } } as unknown as BrowserWindow
    createUiZoomSetting(() => closed).zoomIn()
    createUiZoomSetting(() => null).zoomIn()
    expect(setZoomFactor).not.toHaveBeenCalled()
  })

  it('takes the commands of the in-app menu', () => {
    const setting = createUiZoomSetting(() => window)
    listeners.get('ui-zoom:zoom-in')?.({})
    expect(setting.getFactor()).toBe(1.1)
    listeners.get('ui-zoom:zoom-out')?.({})
    listeners.get('ui-zoom:zoom-out')?.({})
    expect(setting.getFactor()).toBe(0.9)
    listeners.get('ui-zoom:reset')?.({})
    expect(setting.getFactor()).toBe(1)
  })
})
