// What the schematic editor needs from the app. The seams give it.
// This file has no dependency on Node, Electron, or React.
import type { ProgramVariable, Use } from '../program/program'
import type { LiveHost } from './live'

export type ExportKind = 'pdf' | 'svg' | 'png' | 'csv' | 'xlsx' | 'dxf' | 'qet' | 'aml'

/**
 * The kinds of file that an import reads: an I/O list (CSV, XLSX), a QElectroTech project, a DXF
 * drawing, an AutomationML file, or an FMU.
 */
export type ImportKind = 'csv' | 'xlsx' | 'qet' | 'dxf' | 'aml' | 'fmu'

/** A file that the user opened: its name and its bytes. */
export interface OpenedFile {
  name: string
  data: Uint8Array
}

export interface SchematicHost {
  /** Asks the user where to save an export, and writes it. Gives the path, or null if the user cancels. */
  saveExport(defaultName: string, kind: ExportKind, data: Uint8Array): Promise<string | null>
  /** The font of the PDF export. With no font, the PDF uses Helvetica. */
  pdfFont(): Promise<Uint8Array | undefined>
  /** Asks the user for a file to import, and reads it. Gives null if the user cancels. */
  openImport(kinds: ImportKind[]): Promise<OpenedFile | null>
  /** The program of the project. A window with no program has none. */
  program?: ProgramHost
  /** The debugger, to force the signals while a debug session runs. A window with no debugger has none. */
  live?: LiveHost
  /**
   * A power cycle of the simulated PLC: it stops and starts again, and only the RETAIN variables
   * keep their values. Gives false when the simulator does not run. A window with no simulator has none.
   */
  powerCycle?: () => Promise<boolean>
}

/** What the signal table needs from the program. The seams give it. */
export interface ProgramHost {
  /** Adds global variables at the end of the list. Gives a message, or null on success. */
  addGlobals(variables: ProgramVariable[]): string | null
  /** Changes the address or the comment of a global variable. Gives a message, or null on success. */
  setGlobal(name: string, fields: Partial<Pick<ProgramVariable, 'location' | 'documentation'>>): string | null
  /** Opens a use of a variable in its editor: the rung of a ladder diagram, or the line of a text. */
  openUse(use: Use): void
}
