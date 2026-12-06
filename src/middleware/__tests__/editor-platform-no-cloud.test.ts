import { createTestStore } from '../../frontend/store/testing'
import { createEditorPorts } from '../editor-platform'
import { EDITOR_CAPABILITIES } from '../shared/ports/platform-capabilities'

const bridge = new Proxy<Record<string, unknown>>({}, { get: () => () => Promise.resolve(undefined) })

beforeEach(() => {
  Object.defineProperty(window, 'bridge', { value: bridge, writable: true, configurable: true })
  Object.defineProperty(window, 'matchMedia', {
    value: (query: string) => ({ matches: false, media: query }),
    writable: true,
    configurable: true,
  })
})

describe('the IOloom desktop platform', () => {
  it('has no Autonomy Edge account, cloud projects, version control or AI assistant', () => {
    const { capabilities } = createEditorPorts(createTestStore())

    expect(capabilities).toMatchObject({
      hasEdgeAccount: false,
      requiresEdgeAccount: false,
      hasVersionControl: false,
      hasBranchMerge: false,
      hasAIAssistant: false,
    })
  })

  it('keeps the local features of the editor', () => {
    const { capabilities } = createEditorPorts(createTestStore())

    expect(capabilities.hasInProcessSimulator).toBe(true)
    expect(capabilities.hasLocalSerialPorts).toBe(true)
    expect(capabilities.hasLocalFilesystem).toBe(true)
    expect(capabilities.hasPackageManager).toBe(EDITOR_CAPABILITIES.hasPackageManager)
    expect(capabilities.hasEthercat).toBe(EDITOR_CAPABILITIES.hasEthercat)
  })
})
