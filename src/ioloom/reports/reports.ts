// The reports of a schematic: the parts list, the terminal plan, the wire list, the cable list,
// and the I/O cross-reference. Each report is a table; the exports write it as PDF, CSV, or XLSX.
// This file has no dependency on Node, Electron, or React.
//
// The schematic has no cable object. A device with the letter W (for example -W1) is a cable, and
// its terminals are its cores. A device with the letter X (for example -X1) is a terminal strip.
import { nameIn } from '../library/library-index'
import { letterOf } from '../model/designation'
import { wireNumbers } from '../model/nets'
import type { Placement, Schematic, Signal, WireEnd } from '../model/schematic'
import { symbolOf } from '../schematic/geometry'
import { devicePlaces, signalDeviceId } from '../schematic/xref'

export type ReportKind = 'parts' | 'terminals' | 'wires' | 'cables' | 'io'

export interface Report {
  kind: ReportKind
  title: string
  columns: string[]
  rows: string[][]
}

export const REPORT_TITLES: Record<ReportKind, string> = {
  parts: 'Parts list',
  terminals: 'Terminal plan',
  wires: 'Wire list',
  cables: 'Cable list',
  io: 'I/O cross-reference',
}

/** Sorts designations as a person reads them: -K2 before -K10. */
const byDesignation = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })

/** What a report needs to name the places and the ends of the schematic. */
class Names {
  private readonly designation: Map<string, string>
  private readonly placement = new Map<string, { placement: Placement; sheet: number }>()

  constructor(private readonly s: Schematic) {
    this.designation = new Map(s.devices.map((d) => [d.id, d.designation]))
    s.sheets.forEach((sh, i) => {
      for (const p of sh.placements) this.placement.set(p.id, { placement: p, sheet: i + 1 })
    })
  }

  designationOf = (deviceId: string): string => this.designation.get(deviceId) ?? '?'

  /** The name of a terminal of a placement: its name in the symbol, else its number from 1. */
  terminalName(placementId: string, terminalId: string): string {
    const found = this.placement.get(placementId)
    const copy = found && this.s.symbols[found.placement.symbolId]
    if (!copy) return '?'
    const terminals = symbolOf(copy).terminals
    const i = terminals.findIndex((t) => t.id === terminalId)
    return i < 0 ? '?' : terminals[i].name || String(i + 1)
  }

  /** An end of a wire, such as "-S1:13". */
  end(e: WireEnd): string {
    const found = this.placement.get(e.placementId)
    return found
      ? `${this.designationOf(found.placement.deviceId)}:${this.terminalName(e.placementId, e.terminalId)}`
      : '?'
  }

  /** The places of a device, such as "1.3, 2.5" (sheet and column). */
  places(deviceId: string): string {
    return devicePlaces(this.s, deviceId)
      .map((p) => `${p.sheet}.${p.column}`)
      .join(', ')
  }

  /** The place of the placement of an end, such as "1.3". */
  placeOf(e: WireEnd): string {
    const found = this.placement.get(e.placementId)
    if (!found) return ''
    const place = devicePlaces(this.s, found.placement.deviceId).find((p) => p.placementId === e.placementId)
    return place ? `${place.sheet}.${place.column}` : ''
  }
}

/** Each device with its description, its symbol, and its places. */
export function partsList(s: Schematic): Report {
  const names = new Names(s)
  const rows = s.devices
    .map((d) => {
      const placements = s.sheets.flatMap((sh) => sh.placements.filter((p) => p.deviceId === d.id))
      const copy = placements[0] && s.symbols[placements[0].symbolId]
      const symbol = copy ? symbolOf(copy) : null
      return [
        d.designation,
        d.description,
        symbol ? nameIn(symbol.names, 'en') : '',
        copy?.source.library ?? '',
        String(placements.length),
        names.places(d.id),
      ]
    })
    .filter((r) => r[4] !== '0')
    .sort((a, b) => byDesignation(a[0], b[0]))
  return {
    kind: 'parts',
    title: REPORT_TITLES.parts,
    columns: ['Designation', 'Description', 'Symbol', 'Library', 'Symbols', 'Places'],
    rows,
  }
}

/** The wires at each terminal of the devices with a letter, one row for each terminal. */
function terminalRows(s: Schematic, letter: string): string[][] {
  const names = new Names(s)
  const numbers = wireNumbers(s)
  const rows: string[][] = []
  const devices = s.devices
    .filter((d) => letterOf(d.designation) === letter)
    .sort((a, b) => byDesignation(a.designation, b.designation))
  for (const d of devices) {
    for (const sh of s.sheets) {
      for (const p of sh.placements.filter((x) => x.deviceId === d.id)) {
        const copy = s.symbols[p.symbolId]
        if (!copy) continue
        for (const t of symbolOf(copy).terminals) {
          const here = (e: WireEnd) => e.placementId === p.id && e.terminalId === t.id
          const wires = sh.wires.filter((w) => here(w.from) || here(w.to))
          rows.push([
            d.designation,
            names.terminalName(p.id, t.id),
            [...new Set(wires.map((w) => numbers.get(w.id) ?? ''))].join(', '),
            wires.map((w) => names.end(here(w.from) ? w.to : w.from)).join(', '),
            names.placeOf({ placementId: p.id, terminalId: t.id }),
          ])
        }
      }
    }
  }
  return rows
}

/** Each terminal of each terminal strip (-X), with its wires and what they join. */
export function terminalPlan(s: Schematic): Report {
  return {
    kind: 'terminals',
    title: REPORT_TITLES.terminals,
    columns: ['Terminal strip', 'Terminal', 'Wire', 'Connected to', 'Place'],
    rows: terminalRows(s, 'X'),
  }
}

/** Each core of each cable (-W), with its wires and what they join. */
export function cableList(s: Schematic): Report {
  const description = new Map(s.devices.map((d) => [d.designation, d.description]))
  return {
    kind: 'cables',
    title: REPORT_TITLES.cables,
    columns: ['Cable', 'Description', 'Core', 'Wire', 'Connected to', 'Place'],
    rows: terminalRows(s, 'W').map(([cable, ...rest]) => [cable, description.get(cable) ?? '', ...rest]),
  }
}

/** Each wire with its number, its two ends, and its sheet. */
export function wireList(s: Schematic): Report {
  const names = new Names(s)
  const numbers = wireNumbers(s)
  const rows = s.sheets.flatMap((sh, i) =>
    sh.wires.map((w) => [
      numbers.get(w.id) ?? '',
      names.end(w.from),
      names.end(w.to),
      String(i + 1),
      names.placeOf(w.from),
    ]),
  )
  return {
    kind: 'wires',
    title: REPORT_TITLES.wires,
    columns: ['Wire', 'From', 'To', 'Sheet', 'Place'],
    rows: rows.sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })),
  }
}

/** Each signal with its address, its card channel, its field device, and where the device is. */
export function ioCrossReference(s: Schematic, addressOf: (g: Signal) => string): Report {
  const names = new Names(s)
  const rows = s.signals.map((g) => {
    const shown = signalDeviceId(g)
    return [
      g.name,
      g.direction,
      g.dataType,
      addressOf(g),
      g.channel ? `${names.designationOf(g.channel.deviceId)} ${g.channel.terminal}` : '',
      g.fieldDevice ? names.designationOf(g.fieldDevice.deviceId) : '',
      shown ? names.places(shown) : '',
      g.comment,
    ]
  })
  return {
    kind: 'io',
    title: REPORT_TITLES.io,
    columns: ['Signal', 'Direction', 'Type', 'Address', 'Card channel', 'Field device', 'Places', 'Comment'],
    rows,
  }
}

/** The report of this kind. */
export function buildReport(kind: ReportKind, s: Schematic, addressOf: (g: Signal) => string): Report {
  switch (kind) {
    case 'parts':
      return partsList(s)
    case 'terminals':
      return terminalPlan(s)
    case 'wires':
      return wireList(s)
    case 'cables':
      return cableList(s)
    case 'io':
      return ioCrossReference(s, addressOf)
  }
}

/** The report as table rows for CSV and XLSX: the column names, then the rows. */
export const reportTable = (r: Report): string[][] => [r.columns, ...r.rows]
