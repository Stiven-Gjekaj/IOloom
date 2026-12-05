// The pin maps of the real boards: which terminal of a board has which IEC address.
// A course links the PLC I/O cards of the schematic to a board with these maps.
// This file has no dependency on Node, Electron, or React.
import type { ChannelKind } from '../model/signals'

/** One terminal of a board that the PLC program reads or writes. */
export interface BoardPin {
  /** The name of the terminal on the board, for example "pin 11 (GPIO17)" or "D2". */
  terminal: string
  /** The IEC address of the terminal, for example "%IX0.3". */
  address: string
  kind: ChannelKind
}

/** A board with its pin map. */
export interface BoardMap {
  /** The key of the board in the schematic. */
  id: string
  name: string
  /** Where the pin map comes from. */
  source: string
  pins: BoardPin[]
}

// The physical header pin and the BCM GPIO number of each wiringPi number that the
// OpenPLC Runtime uses on a Raspberry Pi.
const WIRING_PI: Record<number, [number, number]> = {
  0: [11, 17],
  1: [12, 18],
  2: [13, 27],
  3: [15, 22],
  4: [16, 23],
  5: [18, 24],
  6: [22, 25],
  7: [7, 4],
  8: [3, 2],
  9: [5, 3],
  10: [24, 8],
  11: [26, 7],
  12: [19, 10],
  13: [21, 9],
  14: [23, 11],
  15: [8, 14],
  16: [10, 15],
  21: [29, 5],
  22: [31, 6],
  23: [33, 13],
  24: [35, 19],
  25: [37, 26],
  26: [32, 12],
  27: [36, 16],
  28: [38, 20],
  29: [40, 21],
}

// The pin masks of the Raspberry Pi hardware layer of the OpenPLC Runtime v3
// (webserver/core/hardware_layers/raspberrypi.cpp). The numbers are wiringPi numbers,
// because the layer calls wiringPiSetup(). Entry n of a mask is the IEC address n.
const RPI_INPUTS = [8, 9, 7, 0, 2, 3, 12, 13, 14, 21, 22, 23, 24, 25]
const RPI_OUTPUTS = [15, 16, 4, 5, 6, 10, 11, 26, 27, 28, 29]
const RPI_ANALOG_OUTPUTS = [1]

const bitAddress = (direction: 'I' | 'Q', n: number): string => `%${direction}X${Math.floor(n / 8)}.${n % 8}`

const rpiTerminal = (wiringPi: number): string => {
  const [header, bcm] = WIRING_PI[wiringPi]
  return `pin ${header} (GPIO${bcm})`
}

/** The Raspberry Pi with the OpenPLC Runtime v3. */
export const RASPBERRY_PI: BoardMap = {
  id: 'raspberry-pi-openplc',
  name: 'Raspberry Pi (OpenPLC Runtime)',
  source: 'OpenPLC Runtime v3, hardware layer raspberrypi.cpp',
  pins: [
    ...RPI_INPUTS.map((w, n) => ({ terminal: rpiTerminal(w), address: bitAddress('I', n), kind: 'DI' as const })),
    ...RPI_OUTPUTS.map((w, n) => ({ terminal: rpiTerminal(w), address: bitAddress('Q', n), kind: 'DQ' as const })),
    ...RPI_ANALOG_OUTPUTS.map((w, n) => ({ terminal: rpiTerminal(w), address: `%QW${n}`, kind: 'AQ' as const })),
  ],
}

/** The boards that IOloom knows with no board package. */
export const COURSE_BOARDS: readonly BoardMap[] = [RASPBERRY_PI]

/** One row of devices/pin-mapping.json of OpenPLC Editor. */
export interface PinMappingRow {
  pin: string
  pinType: string
  address: string
}

const KIND_OF_PIN_TYPE: Record<string, ChannelKind> = {
  digitalInput: 'DI',
  digitalOutput: 'DQ',
  analogInput: 'AI',
  analogOutput: 'AQ',
}

/** The key of the board in the schematic for the pin map of a board in the project. */
export const projectBoardId = (board: string): string => `project:${board}`

/**
 * Gives the board of a pin map of the project. OpenPLC Editor keeps the pin map of each board in
 * devices/pin-mapping.json, for example for a board of a board package. A row with an unknown
 * pin type or with no address is not in the map.
 */
export function boardFromPinMapping(board: string, rows: readonly PinMappingRow[]): BoardMap {
  const pins: BoardPin[] = []
  for (const row of rows) {
    const kind = KIND_OF_PIN_TYPE[row.pinType]
    const address = row.address.trim().toUpperCase()
    if (!kind || address === '') continue
    pins.push({ terminal: row.pin, address, kind })
  }
  return { id: projectBoardId(board), name: board, source: 'devices/pin-mapping.json of the project', pins }
}

/**
 * Gives the boards that the schematic can link to: the boards of IOloom, then each board of the
 * pin map file of the project that has pins. A pin map file that does not read gives no board.
 */
export function availableBoards(pinMappingJson: string | undefined): BoardMap[] {
  const out: BoardMap[] = [...COURSE_BOARDS]
  if (!pinMappingJson) return out
  let data: unknown
  try {
    data = JSON.parse(pinMappingJson)
  } catch {
    return out
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return out
  for (const [board, rows] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(rows)) continue
    const valid = rows.filter(
      (r): r is PinMappingRow =>
        typeof r === 'object' &&
        r !== null &&
        typeof (r as PinMappingRow).pin === 'string' &&
        typeof (r as PinMappingRow).pinType === 'string' &&
        typeof (r as PinMappingRow).address === 'string',
    )
    const map = boardFromPinMapping(board, valid)
    if (map.pins.length > 0) out.push(map)
  }
  return out
}
