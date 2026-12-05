import { createEditorUiZoomAdapter } from '../ui-zoom-adapter'

beforeEach(() => {
  window.bridge = {
    uiZoomIn: jest.fn(),
    uiZoomOut: jest.fn(),
    uiZoomReset: jest.fn(),
  } as unknown as typeof window.bridge
})

describe('editor window zoom adapter', () => {
  it('sends each command to main', () => {
    const port = createEditorUiZoomAdapter()

    port.zoomIn()
    expect(window.bridge.uiZoomIn).toHaveBeenCalledTimes(1)
    port.zoomOut()
    expect(window.bridge.uiZoomOut).toHaveBeenCalledTimes(1)
    port.reset()
    expect(window.bridge.uiZoomReset).toHaveBeenCalledTimes(1)
  })
})
