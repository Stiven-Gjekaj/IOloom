// Cross-references: where a device is in the schematic, as a short text such as "-S1 /3.4"
// (sheet 3, column 4). This file has no dependency on Node, Electron, or React.
import type { Schematic, Signal } from '../model/schematic'
import { sheetFrame } from './geometry'

/** One place of a device: the sheet number from 1, the column label, and the placement. */
export interface DevicePlace {
  sheet: number
  column: string
  sheetId: string
  placementId: string
}

/** The places of a device, in the order of the sheets. */
export function devicePlaces(s: Schematic, deviceId: string): DevicePlace[] {
  const columns = sheetFrame().columns
  const out: DevicePlace[] = []
  s.sheets.forEach((sh, i) => {
    for (const p of sh.placements) {
      if (p.deviceId !== deviceId) continue
      const col =
        columns.find((c) => p.x >= c.x && p.x < c.x + c.width) ??
        (p.x < columns[0].x ? columns[0] : columns[columns.length - 1])
      out.push({ sheet: i + 1, column: col.label, sheetId: sh.id, placementId: p.id })
    }
  })
  return out
}

/** The device that a signal shows in the schematic: the field device, else the card. */
export const signalDeviceId = (g: Signal): string | undefined => g.fieldDevice?.deviceId ?? g.channel?.deviceId

/** The cross-reference text of a device, for example "-S1 /3.4", or null for a device with no place. */
export function deviceReference(s: Schematic, deviceId: string): string | null {
  const device = s.devices.find((d) => d.id === deviceId)
  const place = devicePlaces(s, deviceId)[0]
  if (!device || !place) return null
  return `${device.designation} /${place.sheet}.${place.column}`
}

/** The signal with a name. IEC names ignore the case. */
export const signalNamed = (s: Schematic, name: string): Signal | undefined =>
  s.signals.find((g) => g.name.toLowerCase() === name.toLowerCase())

/** The cross-reference text of a program variable, or null if no signal with a device has its name. */
export function variableReference(s: Schematic, name: string): string | null {
  const g = signalNamed(s, name)
  const deviceId = g && signalDeviceId(g)
  return deviceId ? deviceReference(s, deviceId) : null
}
