import { hasOpenEditSessions, releaseAllEditSessions } from '@root/backend/editor/edge-edit-sessions'
import { isWebUrl } from '@root/backend/editor/utils/is-web-url'
import { i18n } from '@root/frontend/locales/i18n'
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, shell, utilityProcess } from 'electron'
import Installer from 'electron-devtools-installer'
import log from 'electron-log'
import { existsSync } from 'fs'
import { enableMapSet } from 'immer'
import { homedir, platform, release } from 'os'
import { join, resolve } from 'path'

import { ensureCliShimInstalled, shimStatePath } from '../backend/editor/cli-shim/first-run'
import { CompilerModule } from '../backend/editor/compiler'
import { MainIpcModuleConstructor } from '../backend/editor/contracts/types/modules/ipc/main'
import { adoptProviderTokens } from '../backend/editor/edge-account/edge-account-service'
import { edgeOAuthProviderFromUrl, runOAuthFlow } from '../backend/editor/edge-account/oauth-browser-flow'
import { HardwareModule } from '../backend/editor/hardware'
import { PackageManagerModule } from '../backend/editor/package-manager'
import {
  type ArduinoDependencyServices,
  createArduinoDependencyServices,
} from '../backend/editor/package-manager/vpp-dependency-service'
import { clearCloudBuildRoot } from '../backend/editor/project/cloud-build-workspace'
import { getDesktopPython } from '../backend/editor/python/desktop-python-service'
import { logger, PouService, ProjectService, UserService } from '../backend/editor/services'
import { resolveHtmlPath } from '../backend/editor/utils'
import { getDesktopWasmCompileService } from '../backend/editor/wasm-toolchain/desktop-wasm-toolchain'
import { getEmbeddedFontSet } from '../backend/shared/print/fonts/embedded-font-set'
import { preparePythonRuntime } from '../backend/shared/python/prepare-python'
import { getErrorMessage } from '../frontend/utils/get-error-message'
import { registerRemoteIoIpc } from '../ioloom/seams/remote-io-main'
import { fmuHelperPath, registerFmuHostIpc } from '../ioloom/seams/fmu-host-main'
import { registerSchematicIpc } from '../ioloom/seams/schematic-main'
import { registerSymbolLibraryIpc } from '../ioloom/seams/symbol-library-main'
import type { EdgeOAuthProviderId } from '../middleware/shared/ports/edge-account-port'
import { VENDOR_DOCUMENT_SCHEME } from '../middleware/shared/vendor-document/document-url'
import { applyHiddenWindowsMode } from './hidden-windows'
import MenuBuilder from './menu'
import { createAutosaveSetting } from './modules/autosave'
import { createCourseModeSetting } from './modules/course-mode'
import { registerExampleProjects } from './modules/examples'
import MainProcessBridge from './modules/ipc/main'
import { createLanguageSetting } from './modules/language'
import { createQuitCoordinator } from './modules/lifecycle/quit-coordinator'
import { registerPrintFonts } from './modules/print-fonts'
import { createDesktopRuntimeProvisioningService, registerRuntimeProvisioning } from './modules/runtime-provisioning'
import { store } from './modules/store'
import { createUiZoomSetting } from './modules/ui-zoom'
import { createElectronUpdateService } from './modules/updater'
import { createVendorDocumentHandler, leavesVendorDocument } from './modules/vendor-document/serve'

enableMapSet()

protocol.registerSchemesAsPrivileged([
  { scheme: VENDOR_DOCUMENT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

Menu.setApplicationMenu(null)

export let mainWindow: BrowserWindow | null = null
export let splash: BrowserWindow | null = null

let mainIpcModule: MainProcessBridge | undefined
let packageManager: PackageManagerModule | undefined
let arduinoDependencies: ArduinoDependencyServices | undefined
// One per process, not per window: macOS re-creates the window on activate.
const updateService = createElectronUpdateService({
  getWindow: () => mainWindow,
  requestQuit: () => quitCoordinator.requestQuit(),
})
// One per process too: it registers its IPC handlers once.
const autosaveSetting = createAutosaveSetting(() => mainWindow)
const courseModeSetting = createCourseModeSetting(() => mainWindow)
const uiZoomSetting = createUiZoomSetting(() => mainWindow)
const languageSetting = createLanguageSetting(() => mainWindow)
void i18n.changeLanguage(languageSetting.get())
registerPrintFonts()
registerExampleProjects()
// The menu of the current window. macOS can create the window again, so the listener below reads this.
let activeMenuBuilder: MenuBuilder | undefined
// The native checkbox must show a change made from the in-app menu.
autosaveSetting.onChange(() => void activeMenuBuilder?.buildMenu())
courseModeSetting.onChange(() => void activeMenuBuilder?.buildMenu())
// The native menu takes the new language at once.
languageSetting.onChange((language) => {
  void i18n.changeLanguage(language).then(() => activeMenuBuilder?.buildMenu())
})
const quitCoordinator = createQuitCoordinator({
  platform: process.platform,
  getWindow: () => mainWindow,
  quitApp: () => app.quit(),
  stopSimulator: () => mainIpcModule?.stopSimulator(),
  canPrompt: () => mainIpcModule?.canPromptQuit() ?? false,
})
registerRuntimeProvisioning({
  ipcMain,
  app,
  service: createDesktopRuntimeProvisioningService(app.getPath('userData')),
})

if (process.env.NODE_ENV === 'production') {
  async function loadSourceMapSupport(): Promise<void> {
    const sourceMapSupport = await import('source-map-support')
    sourceMapSupport.install()
  }

  void loadSourceMapSupport()
}

const userService = new UserService()
// One for the process, like the user service: it holds no window and no state, so a
// window that macOS opens again uses the same one (upstream issue 326).
const pouService = new PouService()

const systemInfo = platform()
// The options to use when creating the titlebar. Type comes from electron.
type OptTitlebar = {
  titleBarStyle?: 'hidden' | 'default' | 'hiddenInset' | 'customButtonsOnHover'
  titlebarOverlay: boolean
  frame: boolean
}

const titlebarOptionsMap: Record<string, OptTitlebar> = {
  darwin: {
    titleBarStyle: 'hidden',
    titlebarOverlay: true,
    frame: false,
  },
  win32: {
    titleBarStyle: 'hidden',
    titlebarOverlay: false,
    frame: false,
  },
  linux: {
    titleBarStyle: 'hidden',
    titlebarOverlay: false,
    frame: false,
  },
  default: {
    titleBarStyle: 'default',
    titlebarOverlay: true,
    frame: true,
  },
}

const titlebarStyles = titlebarOptionsMap[systemInfo] || titlebarOptionsMap.default

// End-to-end tests keep every window off the screen. See hidden-windows.ts.
// The screen module is read only after app ready, when the first window maximizes.
applyHiddenWindowsMode(process.env, BrowserWindow, app, screen)

const isDebug = process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true'

if (isDebug) {
  void import('electron-debug')
}

const installExtensions = async () => {
  const installer = await import('electron-devtools-installer')
  const forceDownload = !!process.env.UPGRADE_EXTENSIONS
  const extensions = ['REACT_DEVELOPER_TOOLS']

  try {
    return await installer.default(
      extensions.map((name) => installer[name as keyof typeof Installer]),
      forceDownload,
    )
  } catch (error) {
    logger.warn(`Skipping development extension installation: ${getErrorMessage(error)}`)
    return []
  }
}

/** Brings the main window back to the front. */
function bringMainWindowToFront(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }

  mainWindow.show()
  mainWindow.focus()
  app.focus({ steal: true })
}

/**
 * Runs a provider sign-in in the system browser, adopts its tokens in the main process, then tells the renderer there
 * is a session to read and brings the main window to the front.
 */
async function completeProviderSignIn(provider: EdgeOAuthProviderId): Promise<void> {
  try {
    const outcome = await runOAuthFlow(provider)

    if (outcome.status !== 'tokens') {
      if (outcome.status === 'failed') {
        log.warn(`[edge-account] provider sign-in did not finish: ${outcome.reason ?? 'unknown'}`)
      }

      return
    }

    const signIn = await adoptProviderTokens({ accessToken: outcome.accessToken, refreshToken: outcome.refreshToken })

    if (signIn.status !== 'signed-in') {
      log.warn(`[edge-account] provider tokens arrived but the session could not be read: ${signIn.status}`)

      return
    }

    mainWindow?.webContents.send('edge-account:signed-in')
    bringMainWindowToFront()
  } catch (error: unknown) {
    log.error(`[edge-account] provider sign-in failed: ${getErrorMessage(error)}`)
  }
}

const createMainWindow = async () => {
  if (isDebug) {
    await installExtensions()
  }
  const RESOURCES_PATH = app.isPackaged ? join(process.resourcesPath, 'assets') : join(__dirname, '../../assets')

  const getAssetPath = (...paths: string[]): string => join(RESOURCES_PATH, ...paths)

  const { bounds } = store.get('window')

  splash = new BrowserWindow({
    width: 580,
    height: 366,
    resizable: false,
    frame: false,
    show: false,
    webPreferences: {
      sandbox: true,
    },
  })

  const builtSplashPath = resolve(__dirname, '../main/splash.html')
  const splashPath =
    app.isPackaged || existsSync(builtSplashPath)
      ? builtSplashPath
      : 'src/main/modules/preload/splash-screen/splash.html'
  splash
    .loadFile(splashPath)
    .then(() => logger.info('Splash screen loaded successfully'))
    .catch((error: unknown) => logger.error('Error loading splash screen: ' + getErrorMessage(error)))

  splash.setIgnoreMouseEvents(false)

  splash.once('ready-to-show', () => {
    splash?.show()
  })

  splash.on('closed', () => (splash = null))

  mainWindow = new BrowserWindow({
    minWidth: 1124,
    minHeight: 628,
    show: false,
    icon: getAssetPath('icon.png'),
    ...titlebarStyles,
    webPreferences: {
      sandbox: true,
      // A production build puts preload.js next to main.js, packaged or not. Only the dev build
      // runs main from configs/dll, where start:preload writes it.
      preload:
        process.env.NODE_ENV === 'production'
          ? join(__dirname, 'preload.js')
          : join(__dirname, '../../configs/dll/preload.js'),
    },
  })

  // Each load of the page starts at the stored zoom, also after a reload.
  mainWindow.webContents.on('did-finish-load', () => uiZoomSetting.apply())

  void mainWindow.loadURL(resolveHtmlPath('index.html'))

  const saveBounds = () => {
    store.set('window.bounds', mainWindow?.getBounds())
  }

  const isMaximizedWindow = () => {
    mainWindow?.webContents.send('window-controls:toggle-maximized')
  }

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined')
    }
    mainWindow.maximize()
    if (process.env.START_MINIMIZED) {
      mainWindow.minimize()
    }
    const minimumSplash = new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 3000))
    void Promise.all([
      minimumSplash,
      getDesktopWasmCompileService().prepare(),
      preparePythonRuntime({ load: () => getDesktopPython().checkFiles() }),
    ])
      .then(([, toolchain, python]) => {
        if (splash === null) {
          mainWindow?.destroy()
          return
        }
        if (!toolchain.ok) {
          showStartupFailure(toolchain.message)
          return
        }
        if (!python.ok) logger.warn(python.message)
        splash.close()
        mainWindow?.show()
      })
      .catch((error: unknown) => {
        showStartupFailure('The editor could not open: ' + getErrorMessage(error))
      })
  })

  const showStartupFailure = (message: string) => {
    logger.error(message)
    mainWindow?.destroy()
    if (splash === null) {
      app.quit()
      return
    }
    splash.once('closed', () => app.quit())
    splash.loadFile(splashPath, { query: { error: message } }).catch((error: unknown) => {
      logger.error('Error showing the startup failure: ' + getErrorMessage(error))
      app.quit()
    })
  }

  mainWindow.on('close', saveBounds)
  mainWindow.on('close', (event) => {
    logger.info('mainWindow close')
    quitCoordinator.handleWindowClose(event)
    if (process.platform !== 'darwin') mainWindow?.webContents.send('window-controls:is-closing')
  })

  mainWindow.on('closed', () => {
    logger.info('mainWindow closed')
    mainWindow = null
  })

  mainWindow.on('move', saveBounds)

  mainWindow.on('maximize', () => {
    isMaximizedWindow()
  })

  mainWindow.on('unmaximize', () => {
    isMaximizedWindow()
  })

  mainWindow.on('resize', saveBounds)

  if (!bounds) {
    mainWindow.maximize()
  }

  if (isDebug) {
    mainWindow.webContents.openDevTools()
  }

  mainWindow.webContents.on('will-frame-navigate', (details) => {
    if (!details.isMainFrame && leavesVendorDocument(details.frame?.url, details.url)) details.preventDefault()
  })

  mainWindow.webContents.setWindowOpenHandler((edata) => {
    const provider = edgeOAuthProviderFromUrl(edata.url)

    if (provider) {
      void completeProviderSignIn(provider)

      return { action: 'deny' }
    }

    if (isWebUrl(edata.url)) {
      void shell.openExternal(edata.url)
    } else {
      log.warn(`[main] refused to open external URL with scheme ${edata.url.split(':')[0] || '(none)'}`)
    }

    return { action: 'deny' }
  })

  const menuBuilder = new MenuBuilder(
    mainWindow,
    updateService,
    autosaveSetting,
    courseModeSetting,
    uiZoomSetting,
    languageSetting,
  )
  void menuBuilder.buildMenu()
  activeMenuBuilder = menuBuilder

  const projectService = new ProjectService(mainWindow)

  const compilerModule = new CompilerModule()

  const hardwareModule = new HardwareModule()

  const firstWindow = arduinoDependencies === undefined
  const packages = (packageManager ??= new PackageManagerModule())
  arduinoDependencies ??= createArduinoDependencyServices(packages, (args) => compilerModule.spawnArduinoCli(args))

  mainIpcModule = new MainProcessBridge({
    mainWindow,
    ipcMain,
    projectService,
    store,
    menuBuilder,
    pouService,
    compilerModule,
    hardwareModule,
    quitCoordinator,
    packageManagerModule: packages,
    arduinoDependencies,
  } as unknown as MainIpcModuleConstructor)
  mainIpcModule.setupMainIpcListener()
  registerSchematicIpc({
    ipcMain,
    dialog,
    getWindow: () => mainWindow,
    pdfFont: () => getEmbeddedFontSet().sans,
    powerCycleSimulator: () => mainIpcModule?.powerCycleSimulator() ?? Promise.resolve(false),
  })
  registerRemoteIoIpc({ ipcMain })
  // Each FMU runs in its own helper process, which a utility process starts. A fault of an FMU
  // stops only that FMU.
  registerFmuHostIpc({
    ipcMain,
    helperPath: fmuHelperPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      cwd: process.cwd(),
      platform: process.platform,
      arch: process.arch,
    }),
    fork: () =>
      utilityProcess.fork(join(__dirname, 'fmu-host-utility.js'), [], {
        serviceName: 'IOloom FMU helpers',
      }),
  })
  registerSymbolLibraryIpc({
    ipcMain,
    dialog,
    getWindow: () => mainWindow,
    root: join(app.getPath('userData'), 'ioloom', 'symbols'),
    builtin: [
      {
        key: 'qet',
        label: 'QElectroTech',
        root: app.isPackaged
          ? join(process.resourcesPath, 'qet-elements')
          : join(__dirname, '../../resources/qet-elements'),
      },
    ],
  })
  if (firstWindow) arduinoDependencies.startup.start(userService.initialize())
}

if (release().startsWith('6.1')) app.disableHardwareAcceleration()

if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

app.on('activate', () => {
  if (mainWindow === null) {
    void createMainWindow()
  } else {
    mainWindow.show()
  }
})

app.on('before-quit', (event) => {
  logger.info('before-quit')
  quitCoordinator.handleBeforeQuit(event)
})

const EDIT_SESSION_RELEASE_BUDGET_MS = 1500
let editSessionsReleased = false

app.on('will-quit', (event) => {
  logger.info('will-quit')
  if (editSessionsReleased || !hasOpenEditSessions()) {
    return
  }
  editSessionsReleased = true
  event.preventDefault()
  void Promise.race([
    releaseAllEditSessions(),
    new Promise<void>((resolve) => setTimeout(resolve, EDIT_SESSION_RELEASE_BUDGET_MS)),
  ]).finally(() => app.quit())
})

app.on('quit', () => {
  logger.info('quit')
})

app.on('window-all-closed', () => {
  logger.info('window-all-closed')
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app
  .whenReady()
  .then(() => {
    const packages = new PackageManagerModule()
    packageManager = packages
    protocol.handle(
      VENDOR_DOCUMENT_SCHEME,
      createVendorDocumentHandler({ listPackages: () => packages.listInstalled() }),
    )
    void createMainWindow()
    void clearCloudBuildRoot().catch((error: unknown) =>
      logger.warn('Could not clear the cloud build scratch directory: ' + getErrorMessage(error)),
    )
    void installCliShimOnFirstRun()
    updateService.start()
    app.on('activate', () => {
      if (mainWindow === null) void createMainWindow()
    })
  })
  .catch((err: unknown) => logger.error(getErrorMessage(err)))

/**
 * Installs the `openplc-cli` shim on the first run of a packaged app. A warning, such as a disk-image or translocated
 * launch, is shown in a dialog; every other outcome goes to the log.
 */
async function installCliShimOnFirstRun(): Promise<void> {
  if (!app.isPackaged) return

  try {
    const outcome = await ensureCliShimInstalled({
      statePath: shimStatePath(app.getPath('userData')),
      appBinaryPath: process.execPath,
      leadingArgs: ['--cli'],
      environment: {
        platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
        home: homedir(),
        pathVariable: process.env.PATH ?? '',
        localAppData: process.env.LOCALAPPDATA,
        appImagePath: process.env.APPIMAGE,
      },
      warn: (message) => {
        logger.info(`[cli-shim] ${message}`)
        void dialog.showMessageBox({
          type: 'info',
          title: 'Command line tool not installed',
          message: 'The openplc-cli command could not be installed',
          detail: message,
          buttons: ['OK'],
        })
      },
      onDiagnostic: (message) => logger.info(`[cli-shim] ${message}`),
    })
    logger.info(`[cli-shim] ${outcome.status}`)
    if ('hint' in outcome && outcome.hint) logger.info(`[cli-shim] ${outcome.hint}`)
  } catch (error) {
    logger.error(`[cli-shim] install failed: ${getErrorMessage(error)}`)
  }
}
