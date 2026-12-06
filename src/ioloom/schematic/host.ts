// What the schematic editor needs from the app. The seams give it.
// This file has no dependency on Node, Electron, or React.
import type { FmuSetup } from '../model/fmu'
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

/** A value to set in an FMU: the FMI type, the value reference, and the value as text. */
export interface FmuSet {
  type: string
  vr: number
  value: string
}

/** A value to get from an FMU. */
export interface FmuGet {
  type: string
  vr: number
}

/** The result of a tick: the time after the step, true at the end of the model, and the values as text. */
export interface FmuTickResult {
  time: number
  end: boolean
  values: string[]
}

/**
 * The start of the binary of an FMU. With no binary for this computer, no helper, or no copy of
 * the FMU in the project, the FMU can run with a built-in model.
 */
export type FmuStartResult = { status: 'ready' } | { status: 'unavailable'; reason: string }

/** The FMU helper of the app. It runs the binary of each FMU in its own process. */
export interface FmuNativeHost {
  /** Keeps a copy of the `.fmu` file in the project, so that the helper can run it. */
  store(fmuId: string, data: Uint8Array): Promise<void>
  start(fmu: FmuSetup): Promise<FmuStartResult>
  tick(fmuId: string, sets: FmuSet[], h: number, gets: FmuGet[]): Promise<FmuTickResult>
  stop(fmuId: string): Promise<void>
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
  /** The FMU helper. A window with no helper has none, and its FMUs run with the built-in models. */
  fmu?: FmuNativeHost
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
