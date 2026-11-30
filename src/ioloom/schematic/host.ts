// What the schematic editor needs from the app. The seams give it.
// This file has no dependency on Node, Electron, or React.
export type ExportKind = 'pdf' | 'svg' | 'png'

export interface SchematicHost {
  /** Asks the user where to save an export, and writes it. Gives the path, or null if the user cancels. */
  saveExport(defaultName: string, kind: ExportKind, data: Uint8Array): Promise<string | null>
  /** The font of the PDF export. With no font, the PDF uses Helvetica. */
  pdfFont(): Promise<Uint8Array | undefined>
}
