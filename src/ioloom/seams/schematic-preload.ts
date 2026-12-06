// Seam: the renderer side of the schematic IPC. The preload script exposes it as `window.ioloom.schematic`.
import type { IpcRenderer, IpcRendererEvent } from 'electron'

import type { FmuSetup } from '../model/fmu'
import type {
  ExportKind,
  FmuGet,
  FmuSet,
  FmuStartResult,
  FmuTickResult,
  ImportKind,
  OpenedFile,
} from '../schematic/host'
import { FMU_HOST_CHANNELS } from './fmu-host-channels'
import { SCHEMATIC_CHANNELS } from './schematic-channels'

/** The FMU helper of the main process. Each FMU runs in its own helper process. */
export interface FmuBridge {
  store(projectPath: string, fmuId: string, data: Uint8Array): Promise<void>
  start(projectPath: string, fmu: FmuSetup): Promise<FmuStartResult>
  tick(fmuId: string, sets: FmuSet[], h: number, gets: FmuGet[]): Promise<FmuTickResult>
  stop(fmuId: string): Promise<void>
}

export interface SchematicBridge {
  load(projectPath: string): Promise<Record<string, string>>
  save(projectPath: string, files: Record<string, string>): Promise<void>
  saveExport(defaultName: string, kind: ExportKind, data: Uint8Array): Promise<string | null>
  pdfFont(): Promise<Uint8Array | undefined>
  openImport(kinds: ImportKind[]): Promise<OpenedFile | null>
  /** A power cycle of the simulator. Gives false when the simulator does not run. */
  powerCycle(): Promise<boolean>
  /** The Undo and Redo of the Edit menu. Gives a function that stops the listener. */
  onUndo(callback: () => void): () => void
  onRedo(callback: () => void): () => void
  /** The FMU helper. A window with no helper has none. */
  fmu?: FmuBridge
}

// The channels of the Edit menu (src/main/menu.ts).
const UNDO = 'edit:undo-request'
const REDO = 'edit:redo-request'

export function createSchematicBridge(ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>): SchematicBridge {
  const listen = (channel: string, callback: () => void): (() => void) => {
    const handler = (_e: IpcRendererEvent) => callback()
    ipc.on(channel, handler)
    return () => {
      ipc.removeListener(channel, handler)
    }
  }
  return {
    load: (projectPath) => ipc.invoke(SCHEMATIC_CHANNELS.load, projectPath) as Promise<Record<string, string>>,
    save: (projectPath, files) => ipc.invoke(SCHEMATIC_CHANNELS.save, projectPath, files) as Promise<void>,
    saveExport: (defaultName, kind, data) =>
      ipc.invoke(SCHEMATIC_CHANNELS.saveExport, defaultName, kind, data) as Promise<string | null>,
    pdfFont: () => ipc.invoke(SCHEMATIC_CHANNELS.pdfFont) as Promise<Uint8Array | undefined>,
    openImport: (kinds) => ipc.invoke(SCHEMATIC_CHANNELS.openImport, kinds) as Promise<OpenedFile | null>,
    powerCycle: () => ipc.invoke(SCHEMATIC_CHANNELS.powerCycle) as Promise<boolean>,
    onUndo: (callback) => listen(UNDO, callback),
    onRedo: (callback) => listen(REDO, callback),
    fmu: {
      store: (projectPath, fmuId, data) =>
        ipc.invoke(FMU_HOST_CHANNELS.store, projectPath, fmuId, data) as Promise<void>,
      start: (projectPath, fmu) => ipc.invoke(FMU_HOST_CHANNELS.start, projectPath, fmu) as Promise<FmuStartResult>,
      tick: (fmuId, sets, h, gets) =>
        ipc.invoke(FMU_HOST_CHANNELS.tick, fmuId, sets, h, gets) as Promise<FmuTickResult>,
      stop: (fmuId) => ipc.invoke(FMU_HOST_CHANNELS.stop, fmuId) as Promise<void>,
    },
  }
}
