// Seam: the IPC handlers of the schematic, in the Electron main process.
import { writeFile } from 'node:fs/promises'

import type { BrowserWindow, Dialog, IpcMain } from 'electron'

import { readSchematicFolder, writeSchematicFolder } from '../project/schematic-folder'
import type { ExportKind } from '../schematic/host'

/** The IPC channels of the schematic. */
export const SCHEMATIC_CHANNELS = {
  load: 'ioloom:schematic:load',
  save: 'ioloom:schematic:save',
  saveExport: 'ioloom:schematic:save-export',
  pdfFont: 'ioloom:schematic:pdf-font',
} as const

const FILTERS: Record<ExportKind, Electron.FileFilter> = {
  pdf: { name: 'PDF document', extensions: ['pdf'] },
  svg: { name: 'SVG image', extensions: ['svg'] },
  png: { name: 'PNG image', extensions: ['png'] },
}

export interface SchematicMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  dialog: Pick<Dialog, 'showSaveDialog'>
  getWindow: () => BrowserWindow | null | undefined
  /** The font of the PDF export. The main process has the fonts of the upstream print. */
  pdfFont?: () => Uint8Array
}

/** Registers the handlers. A second call replaces them. */
export function registerSchematicIpc(deps: SchematicMainDeps): void {
  const handlers: Record<string, (event: unknown, ...args: unknown[]) => Promise<unknown>> = {
    [SCHEMATIC_CHANNELS.load]: (_e, projectPath) => readSchematicFolder(projectPath as string),
    [SCHEMATIC_CHANNELS.save]: async (_e, projectPath, files) => {
      if (typeof files !== 'object' || files === null) throw new Error('The schematic files must be an object.')
      await writeSchematicFolder(projectPath as string, files as Record<string, string>)
    },
    [SCHEMATIC_CHANNELS.pdfFont]: () => Promise.resolve(deps.pdfFont?.()),
    [SCHEMATIC_CHANNELS.saveExport]: async (_e, defaultName, kind, data) => {
      if (
        typeof defaultName !== 'string' ||
        typeof kind !== 'string' ||
        !(kind in FILTERS) ||
        !(data instanceof Uint8Array)
      ) {
        throw new Error('The export request is not valid.')
      }
      const options: Electron.SaveDialogOptions = { defaultPath: defaultName, filters: [FILTERS[kind as ExportKind]] }
      const window = deps.getWindow()
      const r = window ? await deps.dialog.showSaveDialog(window, options) : await deps.dialog.showSaveDialog(options)
      if (r.canceled || !r.filePath) return null
      await writeFile(r.filePath, data)
      return r.filePath
    },
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    deps.ipcMain.removeHandler(channel)
    deps.ipcMain.handle(channel, handler)
  }
}
