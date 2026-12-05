// Seam: the IPC handlers of the schematic, in the Electron main process.
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'

import type { BrowserWindow, Dialog, IpcMain } from 'electron'

import { readSchematicFolder, writeSchematicFolder } from '../project/schematic-folder'
import type { ExportKind, ImportKind, OpenedFile } from '../schematic/host'
import { SCHEMATIC_CHANNELS } from './schematic-channels'

export { SCHEMATIC_CHANNELS }

const FILTERS: Record<ExportKind | ImportKind, Electron.FileFilter> = {
  pdf: { name: 'PDF document', extensions: ['pdf'] },
  svg: { name: 'SVG image', extensions: ['svg'] },
  png: { name: 'PNG image', extensions: ['png'] },
  csv: { name: 'CSV table', extensions: ['csv'] },
  xlsx: { name: 'Excel workbook', extensions: ['xlsx'] },
  dxf: { name: 'DXF drawing', extensions: ['dxf'] },
  qet: { name: 'QElectroTech project', extensions: ['qet'] },
  aml: { name: 'AutomationML file', extensions: ['aml'] },
  fmu: { name: 'Functional Mock-up Unit', extensions: ['fmu'] },
}

const EXPORT_KINDS: ExportKind[] = ['pdf', 'svg', 'png', 'csv', 'xlsx', 'dxf', 'qet', 'aml']
const IMPORT_KINDS: ImportKind[] = ['csv', 'xlsx', 'qet', 'dxf', 'aml', 'fmu']

/** The largest file that an import reads. An I/O list, a project, a drawing, and an FMU of a course are much smaller. */
const IMPORT_LIMIT = 20 * 1024 * 1024

export interface SchematicMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  dialog: Pick<Dialog, 'showSaveDialog' | 'showOpenDialog'>
  getWindow: () => BrowserWindow | null | undefined
  /** The font of the PDF export. The main process has the fonts of the upstream print. */
  pdfFont?: () => Uint8Array
  /** A power cycle of the simulator. Gives false when the simulator does not run. */
  powerCycleSimulator?: () => boolean | Promise<boolean>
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
    [SCHEMATIC_CHANNELS.powerCycle]: async () => (await deps.powerCycleSimulator?.()) ?? false,
    [SCHEMATIC_CHANNELS.saveExport]: async (_e, defaultName, kind, data) => {
      if (
        typeof defaultName !== 'string' ||
        typeof kind !== 'string' ||
        !EXPORT_KINDS.includes(kind as ExportKind) ||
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
    [SCHEMATIC_CHANNELS.openImport]: async (_e, kinds): Promise<OpenedFile | null> => {
      const valid =
        Array.isArray(kinds) && kinds.length > 0 && kinds.every((k) => IMPORT_KINDS.includes(k as ImportKind))
      if (!valid) throw new Error('The import request is not valid.')
      const extensions = (kinds as ImportKind[]).flatMap((k) => FILTERS[k].extensions)
      const options: Electron.OpenDialogOptions = {
        properties: ['openFile'],
        filters: [
          { name: kinds.every((k) => k === 'csv' || k === 'xlsx') ? 'I/O list' : 'Supported files', extensions },
          ...(kinds as ImportKind[]).map((k) => FILTERS[k]),
        ],
      }
      const window = deps.getWindow()
      const r = window ? await deps.dialog.showOpenDialog(window, options) : await deps.dialog.showOpenDialog(options)
      const path = r.filePaths[0]
      if (r.canceled || !path) return null
      if ((await stat(path)).size > IMPORT_LIMIT) throw new Error(`${basename(path)} is larger than 20 MB.`)
      return { name: basename(path), data: new Uint8Array(await readFile(path)) }
    },
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    deps.ipcMain.removeHandler(channel)
    deps.ipcMain.handle(channel, handler)
  }
}
