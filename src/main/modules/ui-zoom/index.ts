/**
 * The zoom of the whole editor window (upstream issue 1335). The main process
 * keeps the factor with the other editor settings, so the window opens at the
 * same zoom after a restart. The steps come from the shared surface
 * (`src/middleware/shared/utils/ui-zoom`). This module only stores the factor
 * and sets it on the window.
 *
 * IPC channels:
 *   - ui-zoom:zoom-in  (send) - the in-app menu zooms in
 *   - ui-zoom:zoom-out (send) - the in-app menu zooms out
 *   - ui-zoom:reset    (send) - the in-app menu resets the zoom
 */

import { clampZoom, DEFAULT_ZOOM, nextZoomIn, nextZoomOut } from '@root/middleware/shared/utils/ui-zoom'
import { type BrowserWindow, ipcMain } from 'electron'

import { store } from '../store'

export interface UiZoomSetting {
  getFactor(): number
  zoomIn(): void
  zoomOut(): void
  reset(): void
  /** Sets the stored factor on the window. Call it each time the page loads. */
  apply(): void
}

export function createUiZoomSetting(getWindow: () => BrowserWindow | null): UiZoomSetting {
  const getFactor = () => clampZoom(store.get('ui_zoom'))
  const apply = () => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.setZoomFactor(getFactor())
  }
  const setFactor = (factor: number) => {
    store.set('ui_zoom', factor)
    apply()
  }
  const setting: UiZoomSetting = {
    getFactor,
    zoomIn: () => setFactor(nextZoomIn(getFactor())),
    zoomOut: () => setFactor(nextZoomOut(getFactor())),
    reset: () => setFactor(DEFAULT_ZOOM),
    apply,
  }
  ipcMain.on('ui-zoom:zoom-in', () => setting.zoomIn())
  ipcMain.on('ui-zoom:zoom-out', () => setting.zoomOut())
  ipcMain.on('ui-zoom:reset', () => setting.reset())
  return setting
}
