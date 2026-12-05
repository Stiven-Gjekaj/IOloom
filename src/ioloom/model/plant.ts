// The plant model and the faults: how a tank fills and empties, what its switches and its
// transmitter give to the program, and what a broken wire, a stuck sensor, or a tripped overload
// does to the signals. This file has no dependency on Node, Electron, or React.
import { channelWiring } from './checks'
import { ids } from './ops'
import type { Demand, LevelSwitch, Schematic, Signal, Tank, Transmitter } from './schematic'

/** A fault that the teacher or the student puts into the plant. */
export type Fault =
  | { kind: 'broken-wire'; wireId: string }
  /** A sensor that gives one value: TRUE or FALSE for a BOOL signal, a number for an INT or REAL signal. */
  | { kind: 'stuck'; signalId: string; value: boolean | number }
  /** A transmitter whose value is above its value at 100 % (high) or below its value at 0 %. */
  | { kind: 'range'; signalId: string; high: boolean }
  | { kind: 'tripped'; deviceId: string }

/** The key of a fault. Two faults of the same thing have the same key. */
export function faultKey(f: Fault): string {
  switch (f.kind) {
    case 'broken-wire':
      return `wire|${f.wireId}`
    // A signal has one value, so a stuck value and a value out of the range replace each other.
    case 'stuck':
    case 'range':
      return `value|${f.signalId}`
    case 'tripped':
      return `tripped|${f.deviceId}`
  }
}

/** Adds a fault, or replaces the fault with the same key. */
export const addFault = (faults: Fault[], f: Fault): Fault[] => [
  ...faults.filter((x) => faultKey(x) !== faultKey(f)),
  f,
]

/** Removes the fault with the key of f. */
export const removeFault = (faults: Fault[], f: Fault): Fault[] => faults.filter((x) => faultKey(x) !== faultKey(f))

const linked = (wiring: ReturnType<typeof channelWiring>, g: Signal): boolean =>
  wiring.some(
    (w) =>
      w.channel.deviceId === g.channel?.deviceId &&
      w.channel.terminal === g.channel.terminal &&
      g.fieldDevice !== undefined &&
      w.devices.includes(g.fieldDevice.deviceId),
  )

/**
 * The IDs of the signals whose wiring a broken wire cuts: the wires join the channel of the
 * signal to its field device, and without the broken wires they do not.
 */
export function cutSignals(s: Schematic, faults: Fault[]): Set<string> {
  const broken = new Set(faults.flatMap((f) => (f.kind === 'broken-wire' ? [f.wireId] : [])))
  if (broken.size === 0) return new Set()
  const before = channelWiring(s)
  const after = channelWiring({
    ...s,
    sheets: s.sheets.map((sh) => ({ ...sh, wires: sh.wires.filter((w) => !broken.has(w.id)) })),
  })
  return new Set(s.signals.filter((g) => linked(before, g) && !linked(after, g)).map((g) => g.id))
}

/** The IDs of the tripped devices. */
const trippedDevices = (faults: Fault[]): Set<string> =>
  new Set(faults.flatMap((f) => (f.kind === 'tripped' ? [f.deviceId] : [])))

/**
 * True when the PLC drives a device in the field: an output signal of the device is TRUE, its
 * wiring is not cut, and the device is not tripped.
 */
export function deviceDriven(
  s: Schematic,
  deviceId: string,
  isOn: (signalName: string) => boolean,
  faults: Fault[],
): boolean {
  if (trippedDevices(faults).has(deviceId)) return false
  const cut = cutSignals(s, faults)
  return s.signals.some(
    (g) => g.direction === 'Q' && g.fieldDevice?.deviceId === deviceId && !cut.has(g.id) && isOn(g.name),
  )
}

/** The number of fill devices and of drain devices of a tank that the PLC drives now. */
export function runningDevices(
  s: Schematic,
  t: Tank,
  isOn: (signalName: string) => boolean,
  faults: Fault[],
): { fills: number; drains: number } {
  const count = (deviceIds: string[]) => deviceIds.filter((d) => deviceDriven(s, d, isOn, faults)).length
  return { fills: count(t.fillDeviceIds), drains: count(t.drainDeviceIds) }
}

/** The flow of a demand, in litres per second, at a time from the start of the plant, in seconds. */
export function demandFlow(d: Demand | undefined, time: number): number {
  if (!d) return 0
  const t = d.repeat > 0 ? time % d.repeat : time
  let flow = 0
  for (const step of [...d.steps].sort((a, b) => a.from - b.from)) {
    if (step.from <= t) flow = step.flow
  }
  return flow
}

/**
 * The level of a tank after dt seconds, in litres, with the given number of fill devices and drain
 * devices on. Each device gives the flow rate of the tank. A demand, in litres per second, also
 * takes water. The level stays between 0 and the capacity.
 */
export function stepTank(t: Tank, level: number, fills: number, drains: number, dt: number, demand = 0): number {
  const next = level + (fills * t.fillRate - drains * t.drainRate - demand) * dt
  return Math.min(t.capacity, Math.max(0, next))
}

/** The level of a tank in percent of its capacity. */
export const levelPercent = (t: Tank, level: number): number => (t.capacity > 0 ? (level / t.capacity) * 100 : 0)

/** The value of the contact of a level switch at a level, in percent. */
export function switchContact(sw: LevelSwitch, percent: number): boolean {
  const operated = sw.below ? percent < sw.at : percent >= sw.at
  return sw.contact === 'NC' ? !operated : operated
}

/** The raw value of a transmitter at a level, in percent. */
export function transmitterRaw(tr: Transmitter, percent: number): number {
  const min = tr.min ?? 0
  return min + (percent / 100) * (tr.max - min)
}

/**
 * The levels, in percent, of a transmitter value out of its range: 22 mA and 2 mA of a
 * transmitter of 4 mA to 20 mA. A module or a program finds a fault outside 3.6 mA to 21 mA.
 */
const OVER = 112.5
const UNDER = -12.5

/** The text of a number for an INT signal (a whole number) or a REAL signal. */
const numberText = (g: Signal, v: number): string =>
  String(g.dataType === 'INT' ? Math.round(v) : Math.round(v * 100) / 100)

const falseOf = (g: Signal): string => (g.dataType === 'BOOL' ? 'FALSE' : '0')

/**
 * The values that the plant and the faults write into the input signals, by signal name. The
 * plant gives the values of the switches and the transmitters of the tanks, and of the feedback
 * signals and the flow switches of the devices that the PLC drives (isOn tells which outputs are
 * TRUE). Then the faults win: a cut wire or a tripped device gives FALSE (or 0), and a stuck
 * sensor gives its stuck value.
 */
export function plantInputs(
  s: Schematic,
  levels: ReadonlyMap<string, number>,
  faults: Fault[],
  isOn: (signalName: string) => boolean = () => false,
): Map<string, string> {
  const out = new Map<string, string>()
  const inputsOf = (deviceId: string) =>
    s.signals.filter((g) => g.direction === 'I' && g.fieldDevice?.deviceId === deviceId)
  for (const t of s.tanks) {
    const percent = levelPercent(t, levels.get(t.id) ?? t.initial)
    for (const sw of t.switches) {
      for (const g of inputsOf(sw.deviceId)) {
        if (g.dataType === 'BOOL') out.set(g.name, switchContact(sw, percent) ? 'TRUE' : 'FALSE')
      }
    }
    const setBool = (deviceId: string, value: boolean) => {
      for (const g of inputsOf(deviceId)) if (g.dataType === 'BOOL') out.set(g.name, value ? 'TRUE' : 'FALSE')
    }
    for (const f of t.feedbacks ?? []) setBool(f.deviceId, deviceDriven(s, f.of, isOn, faults))
    if (t.flowSwitchIds && t.flowSwitchIds.length > 0) {
      const flow = t.fillDeviceIds.some((d) => deviceDriven(s, d, isOn, faults))
      for (const d of t.flowSwitchIds) setBool(d, flow)
    }
    if (t.transmitter) {
      const raw = transmitterRaw(t.transmitter, percent)
      for (const g of inputsOf(t.transmitter.deviceId)) {
        if (g.dataType !== 'BOOL') out.set(g.name, numberText(g, raw))
      }
    }
  }
  const cut = cutSignals(s, faults)
  const tripped = trippedDevices(faults)
  for (const g of s.signals) {
    if (g.direction !== 'I') continue
    if (cut.has(g.id) || (g.fieldDevice && tripped.has(g.fieldDevice.deviceId))) out.set(g.name, falseOf(g))
  }
  for (const f of faults) {
    if (f.kind !== 'stuck' && f.kind !== 'range') continue
    const g = s.signals.find((x) => x.id === f.signalId)
    if (g?.direction !== 'I') continue
    if (f.kind === 'stuck') {
      if (g.dataType === 'BOOL' && typeof f.value === 'boolean') out.set(g.name, f.value ? 'TRUE' : 'FALSE')
      if (g.dataType !== 'BOOL' && typeof f.value === 'number') out.set(g.name, numberText(g, f.value))
    } else {
      const tr = s.tanks.find((t) => t.transmitter?.deviceId === g.fieldDevice?.deviceId)?.transmitter
      if (tr && g.dataType !== 'BOOL') out.set(g.name, numberText(g, transmitterRaw(tr, f.high ? OVER : UNDER)))
    }
  }
  return out
}

/** A new tank with the values of a small course tank. */
export function newTank(name: string): Tank {
  return {
    id: ids.next(),
    name,
    capacity: 1000,
    initial: 0,
    fillRate: 100,
    drainRate: 50,
    fillDeviceIds: [],
    drainDeviceIds: [],
    switches: [],
  }
}
