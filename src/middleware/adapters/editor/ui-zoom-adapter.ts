/**
 * Editor UiZoomPort adapter: the main-process zoom setting
 * (`src/main/modules/ui-zoom`) over IPC.
 */

import type { UiZoomPort } from '../../shared/ports/ui-zoom-port'

export function createEditorUiZoomAdapter(): UiZoomPort {
  return {
    zoomIn() {
      window.bridge.uiZoomIn()
    },

    zoomOut() {
      window.bridge.uiZoomOut()
    },

    reset() {
      window.bridge.uiZoomReset()
    },
  }
}
