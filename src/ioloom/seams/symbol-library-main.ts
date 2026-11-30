// Seam: the IPC handlers of the user symbol library, in the Electron main process.
import type { BrowserWindow, Dialog, IpcMain } from 'electron'

import { type ImportResult, SYMBOL_CHANNELS } from '../library/api'
import { BuiltinLibrary } from '../library/builtin-library'
import { CombinedLibrary } from '../library/combined-library'
import { ioloomLibrary } from '../library/io-cards'
import { UserLibrary } from '../library/user-library'

/** A built-in library that the installer holds. */
export interface BuiltinRoot {
  /** The first part of the symbol IDs of this library. */
  key: string
  /** The name of the library in the browser. */
  label: string
  root: string
}

/** The key of the user library in the symbol IDs. */
export const USER_KEY = 'user'
/** The key of the IOloom library (the generic PLC I/O cards) in the symbol IDs. */
export const IOLOOM_KEY = 'ioloom'

export interface SymbolLibraryMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  dialog: Pick<Dialog, 'showOpenDialog'>
  /** Gives the window that owns the file dialog. */
  getWindow: () => BrowserWindow | null | undefined
  /** The folder of the user library. */
  root: string
  /** The built-in libraries on the disk, in the order of the browser. The IOloom library comes first. */
  builtin?: BuiltinRoot[]
}

/**
 * Registers the handlers. The main process can call this again for a new window:
 * the new handlers replace the old ones.
 */
export function registerSymbolLibraryIpc(deps: SymbolLibraryMainDeps): UserLibrary {
  const library = new UserLibrary(deps.root)
  const all = new CombinedLibrary([
    {
      key: IOLOOM_KEY,
      label: 'IOloom',
      list: () => ioloomLibrary.list(),
      svg: (id: string) => ioloomLibrary.svg(id),
      xml: (id: string) => ioloomLibrary.xml(id),
    },
    ...(deps.builtin ?? []).map((b) => {
      const lib = new BuiltinLibrary(b.root)
      return {
        key: b.key,
        label: b.label,
        list: () => lib.list(),
        svg: (id: string) => lib.svg(id),
        xml: (id: string) => lib.xml(id),
      }
    }),
    {
      key: USER_KEY,
      label: 'User library',
      list: () => library.list(),
      svg: (id: string) => library.svg(id),
      xml: (id: string) => library.xml(id),
    },
  ])
  const { ipcMain } = deps

  const pick = async (kind: 'file' | 'folder'): Promise<string | null> => {
    const window = deps.getWindow()
    const options: Electron.OpenDialogOptions =
      kind === 'file'
        ? {
            title: 'Import a symbol',
            filters: [{ name: 'QElectroTech element', extensions: ['elmt'] }],
            properties: ['openFile'],
          }
        : { title: 'Import a folder of symbols', properties: ['openDirectory'] }
    const r = window ? await deps.dialog.showOpenDialog(window, options) : await deps.dialog.showOpenDialog(options)
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  }

  const handlers: Record<string, (event: unknown, ...args: unknown[]) => Promise<unknown>> = {
    [SYMBOL_CHANNELS.list]: () => all.list(),
    [SYMBOL_CHANNELS.svg]: async (_e, id) => {
      if (typeof id !== 'string') throw new Error('The symbol ID must be a string.')
      return all.svg(id)
    },
    [SYMBOL_CHANNELS.xml]: async (_e, id) => {
      if (typeof id !== 'string') throw new Error('The symbol ID must be a string.')
      return all.xml(id)
    },
    [SYMBOL_CHANNELS.importFile]: async (): Promise<ImportResult | null> => {
      const file = await pick('file')
      return file === null ? null : CombinedLibrary.qualifyImport(USER_KEY, await library.importFile(file))
    },
    [SYMBOL_CHANNELS.importFolder]: async (): Promise<ImportResult | null> => {
      const dir = await pick('folder')
      return dir === null ? null : CombinedLibrary.qualifyImport(USER_KEY, await library.importFolder(dir))
    },
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, handler)
  }
  return library
}
