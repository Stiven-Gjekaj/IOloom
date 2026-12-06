// The schematic model and its files in the `ioloom/` folder of a project.
// See docs/architecture.md, section 4. This file has no dependency on Node, Electron, or React.
import { z } from 'zod'

import { type FmuSetup, fmuSetupSchema } from './fmu'

/** The format of the files. A file with a higher version is from a newer IOloom. */
export const FORMAT_VERSION = 1

export type Rotation = 0 | 90 | 180 | 270

export interface Point {
  x: number
  y: number
}

/** The project copy of a symbol. The project keeps it, so it opens with no library. */
export interface SymbolCopy {
  id: string
  /** The symbol ID in the library (for example "qet/10_electric/..."), and the UUID of the element. */
  source: { library: string; uuid: string }
  /** The `.elmt` text. */
  xml: string
}

/** One real item, for example -S1 (a push button) or -K1 (a relay). It can have many placements. */
export interface Device {
  id: string
  designation: string
  description: string
}

/** One symbol of one device on one sheet. (x, y) is the hotspot of the symbol on the sheet. */
export interface Placement {
  id: string
  deviceId: string
  symbolId: string
  x: number
  y: number
  /** Clockwise, in degrees. */
  rotation: Rotation
}

export interface WireEnd {
  placementId: string
  /** The UUID of the terminal in the symbol. */
  terminalId: string
}

/** A connection between two terminals. The bends are the points that the user set. */
export interface Wire {
  id: string
  from: WireEnd
  to: WireEnd
  bends: Point[]
  /** A wire number that the user set. If no wire of a net has one, the net gets an automatic number. */
  wireNumber?: string
}

export interface TitleBlock {
  title: string
  project: string
  drawnBy: string
  date: string
  revision: string
}

export interface Sheet {
  id: string
  titleBlock: TitleBlock
  placements: Placement[]
  wires: Wire[]
}

/** The data type of a signal. */
export type SignalType = 'BOOL' | 'INT' | 'REAL'

/** The direction of a signal, seen from the PLC: I is an input, Q is an output. */
export type SignalDirection = 'I' | 'Q'

/**
 * The shared tag between the schematic and the program. The ID is the link key and does not
 * change. The name is the name of the global variable in the program.
 */
export interface Signal {
  id: string
  /** An IEC identifier. It is the same as the name of the global variable. */
  name: string
  dataType: SignalType
  direction: SignalDirection
  comment: string
  /** The channel of a PLC I/O card: the card device and the terminal name, for example "DI3". */
  channel?: { deviceId: string; terminal: string }
  /** The device in the field, for example the push button -S1. */
  fieldDevice?: { deviceId: string }
}

/**
 * A level switch of a tank. It operates when the level is at or above the percent, or, with
 * `below`, when the level is below the percent (a low level switch LSL). A normally open contact
 * gives TRUE while the switch operates. A normally closed contact gives FALSE while the switch
 * operates, and TRUE while it does not.
 */
export interface LevelSwitch {
  deviceId: string
  /** The level of the switch, in percent of the capacity. */
  at: number
  /** True when the switch operates below its level. */
  below?: boolean
  /** The contact of the switch. With no value, the contact is normally open. */
  contact?: 'NO' | 'NC'
}

/** A level transmitter of a tank, with its raw values at 0 % and at 100 %. */
export interface Transmitter {
  deviceId: string
  /** The raw value at 0 %. With no value, 0. */
  min?: number
  /** The raw value at 100 %. */
  max: number
}

/** A feedback signal: the device `deviceId` gives TRUE while the plant runs the device `of`. */
export interface Feedback {
  deviceId: string
  of: string
}

/** One step of a demand: from this time on, the flow out of the tank. */
export interface DemandStep {
  /** The time from the start of the plant, in seconds. */
  from: number
  /** The flow out, in litres per second. */
  flow: number
}

/**
 * A demand that no PLC output drives, for example the water that other processes take. The teacher
 * sets it. Before the first step, the flow is 0.
 */
export interface Demand {
  /** In the order of their times. */
  steps: DemandStep[]
  /** When more than 0, the profile starts again after this time, in seconds. */
  repeat: number
}

/**
 * A tank of the plant model. The plant connects to devices of the schematic, not to addresses:
 * the signals of the devices carry the values to the program.
 */
export interface Tank {
  id: string
  name: string
  /** The capacity, in litres. */
  capacity: number
  /** The level when the plant starts, in litres. */
  initial: number
  /** The flow in, in litres per second, of each fill device that is on. */
  fillRate: number
  /** The flow out, in litres per second, of each drain device that is on. */
  drainRate: number
  /** The devices that fill the tank, for example the valve -Y1, or the pumps P-101A and P-101B. */
  fillDeviceIds: string[]
  /** The devices that empty the tank, for example the valve -Y2. */
  drainDeviceIds: string[]
  /** The demand, or none. */
  demand?: Demand
  /** The level switches. */
  switches: LevelSwitch[]
  /**
   * The feedback signals: the input device gives TRUE while the plant runs the device `of`, for
   * example PUMP_FEEDBACK of a pump. A tripped device gives no feedback.
   */
  feedbacks?: Feedback[]
  /** The flow switches, for example FS-101: TRUE while a fill device of the tank runs. */
  flowSwitchIds?: string[]
  /**
   * The level transmitter: its signal goes from min (0 with no value) at an empty tank to max at a
   * full tank. A live zero, for example 4 mA, is a min above 0: then a broken wire, which gives 0,
   * reads below the live zero and not as an empty tank.
   */
  transmitter?: Transmitter
}

export interface Schematic {
  devices: Device[]
  /** In the order of the sheet numbers. */
  sheets: Sheet[]
  symbols: Record<string, SymbolCopy>
  /** In the order of the signal table. */
  signals: Signal[]
  /** The tanks of the plant model. */
  tanks: Tank[]
  /** The ID of the real board that the PLC I/O cards link to. Not set when no board is chosen. */
  board?: string
  /** The FMUs of the project and their links to the signals. A project with no FMU has none. */
  fmus?: FmuSetup[]
}

const point = z.object({ x: z.number(), y: z.number() })
const id = z.string().min(1)
const symbolSchema = z.object({
  id,
  source: z.object({ library: z.string(), uuid: z.string() }),
  xml: z.string(),
})
const deviceSchema = z.object({ id, designation: z.string(), description: z.string() })
const placementSchema = z.object({
  id,
  deviceId: id,
  symbolId: id,
  x: z.number(),
  y: z.number(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
})
const endSchema = z.object({ placementId: id, terminalId: z.string() })
const wireSchema = z.object({
  id,
  from: endSchema,
  to: endSchema,
  bends: z.array(point),
  wireNumber: z.string().optional(),
})
const titleBlockSchema = z.object({
  title: z.string(),
  project: z.string(),
  drawnBy: z.string(),
  date: z.string(),
  revision: z.string(),
})
const sheetSchema = z.object({
  id,
  titleBlock: titleBlockSchema,
  placements: z.array(placementSchema),
  wires: z.array(wireSchema),
})

const signalSchema = z.object({
  id,
  name: z.string(),
  dataType: z.union([z.literal('BOOL'), z.literal('INT'), z.literal('REAL')]),
  direction: z.union([z.literal('I'), z.literal('Q')]),
  comment: z.string(),
  channel: z.object({ deviceId: id, terminal: z.string() }).optional(),
  fieldDevice: z.object({ deviceId: id }).optional(),
})

const finite = z.number().finite()
/**
 * A tank file of IOloom 1.0 has one fill device in `fillDeviceId` and one drain device in
 * `drainDeviceId`. They become the first items of the lists.
 */
function oldTankDevices(data: unknown): unknown {
  if (typeof data !== 'object' || data === null) return data
  const { fillDeviceId, drainDeviceId, ...rest } = data as Record<string, unknown>
  const list = (key: string, old: unknown) => (key in rest ? rest[key] : old === undefined ? [] : [old])
  return {
    ...rest,
    fillDeviceIds: list('fillDeviceIds', fillDeviceId),
    drainDeviceIds: list('drainDeviceIds', drainDeviceId),
  }
}

const tankSchema = z.preprocess(
  oldTankDevices,
  z.object({
    id,
    name: z.string(),
    capacity: finite.positive(),
    initial: finite.nonnegative(),
    fillRate: finite.nonnegative(),
    drainRate: finite.nonnegative(),
    fillDeviceIds: z.array(id),
    drainDeviceIds: z.array(id),
    demand: z
      .object({
        steps: z.array(z.object({ from: finite.nonnegative(), flow: finite.nonnegative() })),
        repeat: finite.nonnegative(),
      })
      .optional(),
    switches: z.array(
      z.object({
        deviceId: id,
        at: finite,
        below: z.boolean().optional(),
        contact: z.union([z.literal('NO'), z.literal('NC')]).optional(),
      }),
    ),
    feedbacks: z.array(z.object({ deviceId: id, of: id })).optional(),
    flowSwitchIds: z.array(id).optional(),
    transmitter: z
      .object({ deviceId: id, min: finite.nonnegative().optional(), max: finite.positive() })
      .refine((x) => (x.min ?? 0) < x.max, { message: 'the value at 0 % must be less than the value at 100 %.' })
      .optional(),
  }),
)

const version = z.number().int().positive()
const rootFile = z.object({ formatVersion: version, sheets: z.array(id), board: id.optional() })
const devicesFile = z.object({ formatVersion: version, devices: z.array(deviceSchema) })
const sheetFile = z.object({ formatVersion: version, sheet: sheetSchema })
const symbolFile = z.object({ formatVersion: version, symbol: symbolSchema })
const signalsFile = z.object({ formatVersion: version, signals: z.array(signalSchema) })
const tankFile = z.object({ formatVersion: version, tank: tankSchema })
const fmuFile = z.object({ formatVersion: version, fmu: fmuSetupSchema })

/** The folder of the schematic in the project folder. */
export const SCHEMATIC_FOLDER = 'ioloom'
export const ROOT_FILE = 'ioloom.json'
export const DEVICES_FILE = 'devices.json'
export const SIGNALS_FILE = 'signals.json'

/** A file name that is safe on each operating system, from an ID. */
const fileName = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, '_')
export const sheetPath = (sheetId: string): string => `sheets/${fileName(sheetId)}.json`
export const symbolPath = (symbolId: string): string => `symbols/${fileName(symbolId)}.json`
export const tankPath = (tankId: string): string => `plant/${fileName(tankId)}.json`
export const fmuPath = (fmuId: string): string => `fmu/${fileName(fmuId)}.json`

export class SchematicFileError extends Error {
  constructor(file: string, detail: string) {
    super(`${SCHEMATIC_FOLDER}/${file}: ${detail}`)
    this.name = 'SchematicFileError'
  }
}

/** The IDs of the symbols that a placement uses. The files hold only these symbols. */
export const usedSymbolIds = (s: Schematic): Set<string> =>
  new Set(s.sheets.flatMap((sh) => sh.placements.map((p) => p.symbolId)))

/** The IDs of the devices that a placement uses. */
export const usedDeviceIds = (s: Schematic): Set<string> =>
  new Set(s.sheets.flatMap((sh) => sh.placements.map((p) => p.deviceId)))

/** Removes the links of the signals and of the tanks to devices that no placement uses. */
export function dropDeadSignalLinks(s: Schematic): Schematic {
  const used = usedDeviceIds(s)
  let changed = false
  const signals = s.signals.map((sig) => {
    const channel = sig.channel && !used.has(sig.channel.deviceId)
    const field = sig.fieldDevice && !used.has(sig.fieldDevice.deviceId)
    if (!channel && !field) return sig
    changed = true
    const next = { ...sig }
    if (channel) delete next.channel
    if (field) delete next.fieldDevice
    return next
  })
  const dead = (deviceId: string | undefined) => deviceId !== undefined && !used.has(deviceId)
  const tanks = s.tanks.map((t) => {
    const switches = t.switches.filter((w) => used.has(w.deviceId))
    const fillDeviceIds = t.fillDeviceIds.filter((d) => used.has(d))
    const drainDeviceIds = t.drainDeviceIds.filter((d) => used.has(d))
    const feedbacks = t.feedbacks?.filter((f) => used.has(f.deviceId) && used.has(f.of))
    const flowSwitchIds = t.flowSwitchIds?.filter((d) => used.has(d))
    if (
      feedbacks?.length === t.feedbacks?.length &&
      flowSwitchIds?.length === t.flowSwitchIds?.length &&
      fillDeviceIds.length === t.fillDeviceIds.length &&
      drainDeviceIds.length === t.drainDeviceIds.length &&
      !dead(t.transmitter?.deviceId) &&
      switches.length === t.switches.length
    )
      return t
    changed = true
    const next: Tank = { ...t, switches, fillDeviceIds, drainDeviceIds }
    if (feedbacks) next.feedbacks = feedbacks
    if (flowSwitchIds) next.flowSwitchIds = flowSwitchIds
    if (dead(t.transmitter?.deviceId)) delete next.transmitter
    return next
  })
  return changed ? { ...s, signals, tanks } : s
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

/**
 * Gives the files of a schematic, by their path in the `ioloom/` folder. A device or a symbol
 * that no placement uses stays out. One file for each sheet gives small diffs in version control.
 */
export function toFiles(s: Schematic): Record<string, string> {
  const files: Record<string, string> = {}
  const devices = usedDeviceIds(s)
  files[ROOT_FILE] = json({
    formatVersion: FORMAT_VERSION,
    sheets: s.sheets.map((sh) => sh.id),
    ...(s.board ? { board: s.board } : {}),
  })
  files[DEVICES_FILE] = json({ formatVersion: FORMAT_VERSION, devices: s.devices.filter((d) => devices.has(d.id)) })
  files[SIGNALS_FILE] = json({ formatVersion: FORMAT_VERSION, signals: s.signals })
  for (const sheet of s.sheets) files[sheetPath(sheet.id)] = json({ formatVersion: FORMAT_VERSION, sheet })
  for (const symbolId of usedSymbolIds(s)) {
    const symbol = s.symbols[symbolId]
    if (symbol) files[symbolPath(symbolId)] = json({ formatVersion: FORMAT_VERSION, symbol })
  }
  for (const tank of s.tanks) files[tankPath(tank.id)] = json({ formatVersion: FORMAT_VERSION, tank })
  for (const fmu of s.fmus ?? []) files[fmuPath(fmu.id)] = json({ formatVersion: FORMAT_VERSION, fmu })
  return files
}

function parse<T>(schema: z.ZodType<T, unknown>, files: Record<string, string>, path: string): T {
  const text = files[path]
  if (text === undefined) throw new SchematicFileError(path, 'the file is missing.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (e) {
    throw new SchematicFileError(path, `the file is not valid JSON (${e instanceof Error ? e.message : String(e)}).`)
  }
  const v = (data as { formatVersion?: unknown } | null)?.formatVersion
  if (typeof v === 'number' && v > FORMAT_VERSION) {
    throw new SchematicFileError(path, `the file has format ${v}. This IOloom reads format ${FORMAT_VERSION} or lower.`)
  }
  const r = schema.safeParse(data)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new SchematicFileError(path, `${issue.path.join('.') || 'the file'}: ${issue.message}`)
  }
  return r.data
}

/**
 * Reads a schematic from its files. A project with no `ioloom.json` has an empty schematic.
 * A file that is not valid gives a SchematicFileError that names the file.
 */
export function fromFiles(files: Record<string, string>): Schematic {
  if (files[ROOT_FILE] === undefined) return emptySchematic()
  const root = parse(rootFile, files, ROOT_FILE)
  const devices = parse(devicesFile, files, DEVICES_FILE).devices
  const sheets = root.sheets.map((sheetId) => parse(sheetFile, files, sheetPath(sheetId)).sheet)
  const symbols: Record<string, SymbolCopy> = {}
  const deviceIds = new Set(devices.map((d) => d.id))
  for (const sheet of sheets) {
    for (const p of sheet.placements) {
      if (!deviceIds.has(p.deviceId)) {
        throw new SchematicFileError(
          sheetPath(sheet.id),
          `placement ${p.id} names device ${p.deviceId}, which is not in ${DEVICES_FILE}.`,
        )
      }
      if (!symbols[p.symbolId]) symbols[p.symbolId] = parse(symbolFile, files, symbolPath(p.symbolId)).symbol
    }
    const placementIds = new Set(sheet.placements.map((p) => p.id))
    for (const w of sheet.wires) {
      for (const end of [w.from, w.to]) {
        if (!placementIds.has(end.placementId)) {
          throw new SchematicFileError(
            sheetPath(sheet.id),
            `wire ${w.id} names placement ${end.placementId}, which is not on the sheet.`,
          )
        }
      }
    }
  }
  // A project from IOloom 0.3 has no signal file.
  const signals = files[SIGNALS_FILE] === undefined ? [] : parse(signalsFile, files, SIGNALS_FILE).signals
  // A project from IOloom 0.5 or before has no plant folder. The tanks are in the order of their file names.
  const tanks = Object.keys(files)
    .filter((p) => p.startsWith('plant/'))
    .sort()
    .map((p) => parse(tankFile, files, p).tank)
  // A project from IOloom 1.0 or before has no FMU folder. The FMUs are in the order of their file names.
  const fmus = Object.keys(files)
    .filter((p) => p.startsWith('fmu/'))
    .sort()
    .map((p) => parse(fmuFile, files, p).fmu)
  // A project from IOloom 1.0 or before has no board.
  return {
    devices,
    sheets,
    symbols,
    signals,
    tanks,
    ...(root.board ? { board: root.board } : {}),
    ...(fmus.length > 0 ? { fmus } : {}),
  }
}

export const emptyTitleBlock = (): TitleBlock => ({ title: '', project: '', drawnBy: '', date: '', revision: '' })

export const emptySchematic = (): Schematic => ({ devices: [], sheets: [], symbols: {}, signals: [], tanks: [] })
