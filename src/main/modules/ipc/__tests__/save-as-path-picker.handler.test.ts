/**
 * project:save-as-path-picker gives Save As its own folder picker (upstream issue 1342).
 * New Project keeps project:path-picker, which accepts an empty folder only.
 */

import { getProjectPath, getSaveAsProjectPath } from '../../../../backend/editor/utils'
import MainProcessBridge from '../main'

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp'), quit: jest.fn() },
  dialog: {},
  nativeTheme: { shouldUseDarkColors: false, themeSource: 'system' },
  shell: { openExternal: jest.fn() },
}))

jest.mock('@root/backend/editor/ethercat', () => ({ EsiProjectFiles: jest.fn() }))
jest.mock('@root/backend/editor/library-manager/desktop-catalog-transport', () => ({
  createDesktopCatalogTransport: jest.fn(() => ({})),
}))
jest.mock('@root/backend/editor/utils/runtime-https-config', () => ({ getRuntimeHttpsOptions: jest.fn(() => ({})) }))
jest.mock('@root/backend/shared/ethercat/esi-parser-main', () => ({ parseESIDeviceFull: jest.fn() }))
jest.mock('@root/backend/shared/library/public-catalog-client', () => ({ listPublicLibraries: jest.fn() }))
jest.mock('../../../../backend/editor/library-manager', () => ({
  LibraryManagerModule: jest.fn(() => ({ loadEnabledArchives: jest.fn(() => ({ archives: [], missing: [] })) })),
}))
jest.mock('../../../../backend/editor/package-manager', () => ({ PackageManagerModule: jest.fn(() => ({})) }))
jest.mock('../../../../backend/editor/services', () => ({
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
}))
jest.mock('../../../../backend/editor/utils', () => ({
  getOpenProjectPath: jest.fn(),
  getProjectPath: jest.fn(),
  getSaveAsProjectPath: jest.fn(),
}))

const handlers = new Map<string, (...args: unknown[]) => unknown>()
const mainWindow = {
  isDestroyed: jest.fn(() => false),
  webContents: { send: jest.fn(), on: jest.fn(), isCrashed: jest.fn(() => false) },
}

beforeEach(() => {
  handlers.clear()
  jest.clearAllMocks()
  const bridge = new MainProcessBridge({
    ipcMain: {
      on: jest.fn(),
      handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler)),
      removeHandler: jest.fn(),
      removeListener: jest.fn(),
      removeAllListeners: jest.fn(),
    },
    mainWindow,
    projectService: {},
    store: { get: jest.fn(() => undefined) },
    menuBuilder: { buildMenu: jest.fn(() => Promise.resolve()), setProjectOpen: jest.fn(() => Promise.resolve()) },
    pouService: {},
    compilerModule: {},
    hardwareModule: { isSerialPortPresent: jest.fn(() => true) },
    quitCoordinator: {},
  } as never)
  bridge.setupMainIpcListener()
})

function invoke(channel: string): unknown {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`nothing handles "${channel}"`)
  return handler({})
}

describe('project:save-as-path-picker', () => {
  it('returns the answer of the Save As picker, and does not use the New Project picker', async () => {
    const answer = { success: true, path: '/projects/old', replacedFiles: ['pous/programs/main.st'] }
    ;(getSaveAsProjectPath as jest.Mock).mockResolvedValue(answer)

    await expect(invoke('project:save-as-path-picker')).resolves.toEqual(answer)

    expect(getSaveAsProjectPath).toHaveBeenCalledWith(mainWindow)
    expect(getProjectPath).not.toHaveBeenCalled()
  })

  it('turns a thrown error into a failure the renderer can show', async () => {
    ;(getSaveAsProjectPath as jest.Mock).mockRejectedValue(new Error('dialog broke'))

    await expect(invoke('project:save-as-path-picker')).resolves.toEqual({
      success: false,
      error: { title: 'Internal error', description: 'dialog broke' },
    })
  })
})
