// The edit operations of a schematic. Each operation gives a new schematic and does not change
// the old one, so the undo history can keep the old one. This file has no dependency on Node,
// Electron, or React.
import { designationLetter, letterOf, nextDesignation } from './designation'
import {
  type Device,
  dropDeadSignalLinks,
  emptyTitleBlock,
  type Placement,
  type Point,
  type Rotation,
  type Schematic,
  type Sheet,
  type SymbolCopy,
  type TitleBlock,
  type Wire,
  type WireEnd,
} from './schematic'

/** Makes the IDs of new items. A test can replace it. */
export const ids = { next: (): string => globalThis.crypto.randomUUID() }

const mapSheet = (s: Schematic, sheetId: string, f: (sh: Sheet) => Sheet): Schematic => {
  if (!s.sheets.some((sh) => sh.id === sheetId)) throw new Error(`There is no sheet ${sheetId}.`)
  return { ...s, sheets: s.sheets.map((sh) => (sh.id === sheetId ? f(sh) : sh)) }
}

// Removes the devices that no placement uses, and the links of the signals to them.
const pruneDevices = (s: Schematic): Schematic => {
  const used = new Set(s.sheets.flatMap((sh) => sh.placements.map((p) => p.deviceId)))
  return dropDeadSignalLinks({ ...s, devices: s.devices.filter((d) => used.has(d.id)) })
}

export function addSheet(
  s: Schematic,
  titleBlock: Partial<TitleBlock> = {},
): { schematic: Schematic; sheetId: string } {
  const last = s.sheets[s.sheets.length - 1]
  const sheet: Sheet = {
    id: ids.next(),
    // A new sheet takes the project fields of the last sheet.
    titleBlock: {
      ...emptyTitleBlock(),
      ...(last ? { project: last.titleBlock.project, drawnBy: last.titleBlock.drawnBy } : {}),
      ...titleBlock,
    },
    placements: [],
    wires: [],
  }
  return { schematic: { ...s, sheets: [...s.sheets, sheet] }, sheetId: sheet.id }
}

/** Deletes a sheet and its placements and wires. The last sheet stays. */
export function deleteSheet(s: Schematic, sheetId: string): Schematic {
  if (s.sheets.length <= 1) return s
  return pruneDevices({ ...s, sheets: s.sheets.filter((sh) => sh.id !== sheetId) })
}

export function setTitleBlock(s: Schematic, sheetId: string, fields: Partial<TitleBlock>): Schematic {
  const sheet = s.sheets.find((sh) => sh.id === sheetId)
  if (sheet && Object.entries(fields).every(([k, v]) => sheet.titleBlock[k as keyof TitleBlock] === v)) return s
  return mapSheet(s, sheetId, (sh) => ({ ...sh, titleBlock: { ...sh.titleBlock, ...fields } }))
}

/**
 * Places a symbol on a sheet, for a new device. The device gets the next free designation with
 * the letter of the symbol. The project keeps a copy of the symbol.
 */
export function placeSymbol(
  s: Schematic,
  sheetId: string,
  symbol: SymbolCopy,
  at: Point,
  englishName: string,
): { schematic: Schematic; placementId: string } {
  const device: Device = {
    id: ids.next(),
    designation: nextDesignation(s.devices, designationLetter(englishName)),
    description: '',
  }
  const placement: Placement = {
    id: ids.next(),
    deviceId: device.id,
    symbolId: symbol.id,
    x: at.x,
    y: at.y,
    rotation: 0,
  }
  const withSymbol = { ...s, devices: [...s.devices, device], symbols: { ...s.symbols, [symbol.id]: symbol } }
  return {
    schematic: mapSheet(withSymbol, sheetId, (sh) => ({ ...sh, placements: [...sh.placements, placement] })),
    placementId: placement.id,
  }
}

export function movePlacements(
  s: Schematic,
  sheetId: string,
  placementIds: string[],
  dx: number,
  dy: number,
): Schematic {
  if (dx === 0 && dy === 0) return s
  const set = new Set(placementIds)
  return mapSheet(s, sheetId, (sh) => {
    // The bends of a wire with both ends in the move go with it.
    const moved = (e: WireEnd): boolean => set.has(e.placementId)
    return {
      ...sh,
      placements: sh.placements.map((p) => (set.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p)),
      wires: sh.wires.map((w) =>
        moved(w.from) && moved(w.to) ? { ...w, bends: w.bends.map((b) => ({ x: b.x + dx, y: b.y + dy })) } : w,
      ),
    }
  })
}

/** Turns each placement 90 degrees clockwise about its hotspot. */
export function rotatePlacements(s: Schematic, sheetId: string, placementIds: string[]): Schematic {
  const set = new Set(placementIds)
  return mapSheet(s, sheetId, (sh) => ({
    ...sh,
    placements: sh.placements.map((p) =>
      set.has(p.id) ? { ...p, rotation: ((p.rotation + 90) % 360) as Rotation } : p,
    ),
  }))
}

/** Deletes placements and wires. A wire to a deleted placement goes too. */
export function deleteItems(s: Schematic, sheetId: string, placementIds: string[], wireIds: string[]): Schematic {
  const ps = new Set(placementIds)
  const ws = new Set(wireIds)
  return pruneDevices(
    mapSheet(s, sheetId, (sh) => ({
      ...sh,
      placements: sh.placements.filter((p) => !ps.has(p.id)),
      wires: sh.wires.filter((w) => !ws.has(w.id) && !ps.has(w.from.placementId) && !ps.has(w.to.placementId)),
    })),
  )
}

const sameEnd = (a: WireEnd, b: WireEnd): boolean => a.placementId === b.placementId && a.terminalId === b.terminalId

/**
 * Adds a wire between two terminals of a sheet. Gives null for a wire from a terminal to
 * itself, and for a second wire between the same two terminals.
 */
export function addWire(
  s: Schematic,
  sheetId: string,
  from: WireEnd,
  to: WireEnd,
  bends: Point[] = [],
): { schematic: Schematic; wireId: string } | null {
  if (sameEnd(from, to)) return null
  const sheet = s.sheets.find((sh) => sh.id === sheetId)
  if (!sheet) throw new Error(`There is no sheet ${sheetId}.`)
  for (const end of [from, to]) {
    if (!sheet.placements.some((p) => p.id === end.placementId))
      throw new Error(`There is no placement ${end.placementId} on the sheet.`)
  }
  if (
    sheet.wires.some(
      (w) => (sameEnd(w.from, from) && sameEnd(w.to, to)) || (sameEnd(w.from, to) && sameEnd(w.to, from)),
    )
  ) {
    return null
  }
  const wire: Wire = { id: ids.next(), from, to, bends }
  return { schematic: mapSheet(s, sheetId, (sh) => ({ ...sh, wires: [...sh.wires, wire] })), wireId: wire.id }
}

/** Sets the wire number of a wire. An empty number gives the wire an automatic number again. */
export function setWireNumber(s: Schematic, sheetId: string, wireId: string, wireNumber: string): Schematic {
  const n = wireNumber.trim()
  const wire = s.sheets.find((sh) => sh.id === sheetId)?.wires.find((w) => w.id === wireId)
  if (wire && (wire.wireNumber ?? '') === n) return s
  return mapSheet(s, sheetId, (sh) => ({
    ...sh,
    wires: sh.wires.map((w) => {
      if (w.id !== wireId) return w
      const { wireNumber: _old, ...rest } = w
      return n ? { ...rest, wireNumber: n } : rest
    }),
  }))
}

const findPlacement = (s: Schematic, placementId: string): Placement | undefined =>
  s.sheets.flatMap((sh) => sh.placements).find((p) => p.id === placementId)

/**
 * Sets the designation of the device of a placement. If another device has that designation,
 * the placement joins that device: for example a contact joins the coil of its relay. Else the
 * device gets the new designation, on each of its placements.
 */
export function setDesignation(s: Schematic, placementId: string, designation: string): Schematic {
  const d = designation.trim()
  const placement = findPlacement(s, placementId)
  if (!placement || d === '') return s
  if (s.devices.find((dev) => dev.id === placement.deviceId)?.designation === d) return s
  const other = s.devices.find((dev) => dev.designation === d && dev.id !== placement.deviceId)
  if (other) {
    return pruneDevices({
      ...s,
      sheets: s.sheets.map((sh) => ({
        ...sh,
        placements: sh.placements.map((p) => (p.id === placementId ? { ...p, deviceId: other.id } : p)),
      })),
    })
  }
  return { ...s, devices: s.devices.map((dev) => (dev.id === placement.deviceId ? { ...dev, designation: d } : dev)) }
}

export function setDescription(s: Schematic, deviceId: string, description: string): Schematic {
  if (s.devices.find((d) => d.id === deviceId)?.description === description) return s
  return { ...s, devices: s.devices.map((d) => (d.id === deviceId ? { ...d, description } : d)) }
}

/** What the copy command keeps: placements, the wires between them, and their devices and symbols. */
export interface Clip {
  placements: Placement[]
  wires: Wire[]
  devices: Device[]
  symbols: SymbolCopy[]
}

export function copyItems(s: Schematic, sheetId: string, placementIds: string[]): Clip {
  const sheet = s.sheets.find((sh) => sh.id === sheetId)
  const set = new Set(placementIds)
  const placements = (sheet?.placements ?? []).filter((p) => set.has(p.id))
  const wires = (sheet?.wires ?? []).filter((w) => set.has(w.from.placementId) && set.has(w.to.placementId))
  const deviceIds = new Set(placements.map((p) => p.deviceId))
  const symbolIds = new Set(placements.map((p) => p.symbolId))
  return {
    placements,
    wires,
    devices: s.devices.filter((d) => deviceIds.has(d.id)),
    symbols: Object.values(s.symbols).filter((sym) => symbolIds.has(sym.id)),
  }
}

/**
 * Pastes a clip on a sheet, moved by an offset. Each copied device becomes a new device with the
 * next free designation of the same letter. Gives the IDs of the new placements.
 */
export function pasteClip(
  s: Schematic,
  sheetId: string,
  clip: Clip,
  offset: Point,
): { schematic: Schematic; placementIds: string[] } {
  let devices = [...s.devices]
  const deviceMap = new Map<string, string>()
  for (const d of clip.devices) {
    const copy: Device = {
      id: ids.next(),
      designation: nextDesignation(devices, letterOf(d.designation) ?? 'D'),
      description: d.description,
    }
    devices = [...devices, copy]
    deviceMap.set(d.id, copy.id)
  }
  const placementMap = new Map<string, string>()
  const placements = clip.placements.map((p) => {
    const id = ids.next()
    placementMap.set(p.id, id)
    return { ...p, id, deviceId: deviceMap.get(p.deviceId) ?? p.deviceId, x: p.x + offset.x, y: p.y + offset.y }
  })
  const wires = clip.wires.map((w) => ({
    ...w,
    id: ids.next(),
    from: { ...w.from, placementId: placementMap.get(w.from.placementId) ?? w.from.placementId },
    to: { ...w.to, placementId: placementMap.get(w.to.placementId) ?? w.to.placementId },
    bends: w.bends.map((b) => ({ x: b.x + offset.x, y: b.y + offset.y })),
  }))
  const symbols = { ...s.symbols }
  for (const sym of clip.symbols) symbols[sym.id] ??= sym
  return {
    schematic: mapSheet({ ...s, devices, symbols }, sheetId, (sh) => ({
      ...sh,
      placements: [...sh.placements, ...placements],
      wires: [...sh.wires, ...wires],
    })),
    placementIds: placements.map((p) => p.id),
  }
}

export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y'

/** Aligns the hotspots of placements: on one vertical line (left, right, center-x) or one horizontal line. */
export function alignPlacements(s: Schematic, sheetId: string, placementIds: string[], mode: AlignMode): Schematic {
  const set = new Set(placementIds)
  const sheet = s.sheets.find((sh) => sh.id === sheetId)
  const chosen = (sheet?.placements ?? []).filter((p) => set.has(p.id))
  if (chosen.length < 2) return s
  const xs = chosen.map((p) => p.x)
  const ys = chosen.map((p) => p.y)
  const target: Record<AlignMode, number> = {
    left: Math.min(...xs),
    right: Math.max(...xs),
    'center-x': Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
    'center-y': Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
  }
  const vertical = mode === 'left' || mode === 'right' || mode === 'center-x'
  return mapSheet(s, sheetId, (sh) => ({
    ...sh,
    placements: sh.placements.map((p) =>
      set.has(p.id) ? (vertical ? { ...p, x: target[mode] } : { ...p, y: target[mode] }) : p,
    ),
  }))
}

/** A placement that a search found. */
export interface Found {
  sheetId: string
  placementId: string
  designation: string
}

/** Finds the placements of each device whose designation or description holds the text. */
export function findDevices(s: Schematic, text: string): Found[] {
  const q = text.trim().toLowerCase()
  if (!q) return []
  const match = new Map(
    s.devices
      .filter((d) => d.designation.toLowerCase().includes(q) || d.description.toLowerCase().includes(q))
      .map((d) => [d.id, d.designation]),
  )
  return s.sheets.flatMap((sh) =>
    sh.placements.flatMap((p) => {
      const designation = match.get(p.deviceId)
      return designation === undefined ? [] : [{ sheetId: sh.id, placementId: p.id, designation }]
    }),
  )
}
