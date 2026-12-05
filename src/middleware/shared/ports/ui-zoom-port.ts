/**
 * UiZoomPort: the zoom of the whole editor window (upstream issue 1335).
 *
 * Editor adapter: the main process keeps the factor with the other editor
 *                 settings, so the native Display menu and the in-app Display
 *                 menu change the same zoom.
 * Web adapter:    none. The browser has its own zoom.
 */

export interface UiZoomPort {
  zoomIn(): void

  zoomOut(): void

  /** Goes back to 100 %. */
  reset(): void
}
