// The IPC channels of the schematic. The preload script imports this file, so it imports nothing
// of Node: a preload in a sandbox has no Node modules.
export const SCHEMATIC_CHANNELS = {
  load: 'ioloom:schematic:load',
  save: 'ioloom:schematic:save',
  saveExport: 'ioloom:schematic:save-export',
  pdfFont: 'ioloom:schematic:pdf-font',
  openImport: 'ioloom:schematic:open-import',
  powerCycle: 'ioloom:simulator:power-cycle',
} as const
