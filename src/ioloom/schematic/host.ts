// What the schematic editor needs from the app. The seams give it.
// This file has no dependency on Node, Electron, or React.
export type ExportKind = 'pdf' | 'svg' | 'png' | 'csv' | 'xlsx'

/** The kinds of file that the import of the I/O list reads. */
export type ImportKind = 'csv' | 'xlsx'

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
}
