// Seam: the renderer side of the schematic IPC. The preload script exposes it as `window.ioloom.schematic`.
import type { IpcRenderer, IpcRendererEvent } from 'electron'

import type { ExportKind, ImportKind, OpenedFile } from '../schematic/host'
import { SCHEMATIC_CHANNELS } from './schematic-channels'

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
  }
}
