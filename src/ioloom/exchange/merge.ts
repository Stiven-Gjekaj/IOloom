// Adds the sheets of an imported schematic at the end of a schematic. This file has no dependency
// on Node, Electron, or React.
import { letterOf, nextDesignation } from '../model/designation'
import type { Device, Schematic } from '../model/schematic'

/**
 * True for a schematic with nothing in it: no device, no wire, no signal, and no tank. A new
 * project has one empty sheet. An AutomationML import goes only into an empty schematic, because
 * it keeps the IDs of the file.
 */
export function isEmptySchematic(s: Schematic): boolean {
  return (
    s.devices.length === 0 &&
    s.signals.length === 0 &&
    s.tanks.length === 0 &&
    s.sheets.every((sh) => sh.placements.length === 0 && sh.wires.length === 0)
  )
}

/**
 * The schematic with the sheets, the devices, and the symbols of the other at its end. A device
 * whose designation the schematic has gets the next free designation of its letter, so that two
 * devices do not share a designation. The signals and the tanks of the other do not come in: they
 * belong to a project. Gives the new designations by the old ones.
 */
export function appendSchematic(
  s: Schematic,
  other: Schematic,
): { schematic: Schematic; renamed: Map<string, string> } {
  const devices: Device[] = [...s.devices]
  const renamed = new Map<string, string>()
  const taken = new Set(s.devices.map((d) => d.designation).filter(Boolean))
  for (const d of other.devices) {
    let designation = d.designation
    if (designation && taken.has(designation)) {
      designation = nextDesignation(devices, letterOf(designation) ?? 'X')
      renamed.set(d.designation, designation)
    }
    if (designation) taken.add(designation)
    devices.push({ ...d, designation })
  }
  return {
    schematic: {
      ...s,
      devices,
      symbols: { ...other.symbols, ...s.symbols },
      sheets: [...s.sheets, ...other.sheets],
    },
    renamed,
  }
}
