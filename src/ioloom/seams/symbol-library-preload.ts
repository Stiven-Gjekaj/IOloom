// Seam: the renderer side of the user symbol library. The preload script exposes it as
// `window.ioloom.symbols`.
import type { IpcRenderer } from 'electron'

import { type ImportResult, type ListResult, SYMBOL_CHANNELS, type SymbolLibraryApi } from '../library/api'
import type { RemoteIoBridge } from './remote-io-preload'
import type { SchematicBridge } from './schematic-preload'

export function createSymbolLibraryBridge(ipc: Pick<IpcRenderer, 'invoke'>): SymbolLibraryApi {
  return {
    list: () => ipc.invoke(SYMBOL_CHANNELS.list) as Promise<ListResult>,
    svg: (id) => ipc.invoke(SYMBOL_CHANNELS.svg, id) as Promise<string>,
    xml: (id) => ipc.invoke(SYMBOL_CHANNELS.xml, id) as Promise<string>,
    importFile: () => ipc.invoke(SYMBOL_CHANNELS.importFile) as Promise<ImportResult | null>,
    importFolder: () => ipc.invoke(SYMBOL_CHANNELS.importFolder) as Promise<ImportResult | null>,
  }
}

export interface IoloomBridge {
  symbols: SymbolLibraryApi
  schematic?: SchematicBridge
  remoteIo?: RemoteIoBridge
}

declare global {
  interface Window {
    /** The IOloom API. It is not set outside Electron, for example in a unit test. */
    ioloom?: IoloomBridge
  }
}
