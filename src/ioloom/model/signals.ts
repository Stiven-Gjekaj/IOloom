// The signal list: the shared tags between the schematic and the program, and the channels of
// the PLC I/O cards. This file has no dependency on Node, Electron, or React.
import { readElmt } from '../qet/read-elmt'
import { ids } from './ops'
import type { Schematic, Signal, SignalDirection, SignalType } from './schematic'

/** The kind of a channel. DI and DQ are digital, AI and AQ are analog. */
export type ChannelKind = 'DI' | 'DQ' | 'AI' | 'AQ'

/** One channel of a PLC I/O card in the schematic. */
export interface CardChannel {
  deviceId: string
  designation: string
  /** The terminal name, for example "DI3". */
  terminal: string
  kind: ChannelKind
  /** The channel number on the card, from 0. */
  index: number
}

const CHANNEL = /^(DI|DQ|AI|AQ)(\d+)$/

/** The kind and the number of a channel terminal name, or null for a name that is not a channel. */
export function parseChannel(terminal: string): { kind: ChannelKind; index: number } | null {
  const m = CHANNEL.exec(terminal)
  return m ? { kind: m[1] as ChannelKind, index: Number(m[2]) } : null
}

/** The direction of the signal of a channel kind. */
export const channelDirection = (kind: ChannelKind): SignalDirection => (kind === 'DI' || kind === 'AI' ? 'I' : 'Q')

/** The data type of the signal of a channel kind. */
export const channelType = (kind: ChannelKind): SignalType => (kind === 'DI' || kind === 'DQ' ? 'BOOL' : 'INT')

// The terminal names of a symbol, from its `.elmt` text. A symbol that does not read has none.
const terminalCache = new Map<string, string[]>()
export function symbolTerminalNames(xml: string): string[] {
  let names = terminalCache.get(xml)
  if (!names) {
    try {
      names = readElmt(xml).terminals.map((t) => t.name)
    } catch {
      names = []
    }
    terminalCache.set(xml, names)
  }
  return names
}

/**
 * Gives the channels of the PLC I/O cards. A card is a device with a symbol that has terminals
 * with a channel name (DI0, DQ0, AI0, AQ0, and so on). The order is the order of the devices,
 * then the order of the terminals.
 */
export function cardChannels(s: Schematic): CardChannel[] {
  const out: CardChannel[] = []
  const seen = new Set<string>()
  for (const device of s.devices) {
    for (const sheet of s.sheets) {
      for (const p of sheet.placements) {
        if (p.deviceId !== device.id) continue
        const symbol = s.symbols[p.symbolId]
        if (!symbol) continue
        for (const terminal of symbolTerminalNames(symbol.xml)) {
          const ch = parseChannel(terminal)
          const key = `${device.id}|${terminal}`
          if (!ch || seen.has(key)) continue
          seen.add(key)
          out.push({ deviceId: device.id, designation: device.designation, terminal, ...ch })
        }
      }
    }
  }
  return out
}

const KEYWORDS = new Set([
  'ABS',
  'ACTION',
  'AND',
  'ANY',
  'ARRAY',
  'AT',
  'BOOL',
  'BY',
  'BYTE',
  'CASE',
  'CLASS',
  'CONFIGURATION',
  'CONSTANT',
  'CONTINUE',
  'DATE',
  'DINT',
  'DO',
  'DT',
  'DWORD',
  'ELSE',
  'ELSIF',
  'END_ACTION',
  'END_CASE',
  'END_CONFIGURATION',
  'END_FOR',
  'END_FUNCTION',
  'END_FUNCTION_BLOCK',
  'END_IF',
  'END_PROGRAM',
  'END_REPEAT',
  'END_RESOURCE',
  'END_STEP',
  'END_STRUCT',
  'END_TRANSITION',
  'END_TYPE',
  'END_VAR',
  'END_WHILE',
  'EXIT',
  'EXTENDS',
  'FALSE',
  'FOR',
  'FROM',
  'FUNCTION',
  'FUNCTION_BLOCK',
  'IF',
  'INT',
  'INTERFACE',
  'LINT',
  'LREAL',
  'LWORD',
  'MOD',
  'NOT',
  'OF',
  'ON',
  'OR',
  'PROGRAM',
  'REAL',
  'REPEAT',
  'RESOURCE',
  'RETAIN',
  'RETURN',
  'SINT',
  'STEP',
  'STRING',
  'STRUCT',
  'SUPER',
  'THEN',
  'THIS',
  'TIME',
  'TO',
  'TOD',
  'TRANSITION',
  'TRUE',
  'TYPE',
  'UDINT',
  'UINT',
  'ULINT',
  'UNTIL',
  'USINT',
  'VAR',
  'VAR_ACCESS',
  'VAR_CONFIG',
  'VAR_EXTERNAL',
  'VAR_GLOBAL',
  'VAR_IN_OUT',
  'VAR_INPUT',
  'VAR_OUTPUT',
  'VAR_TEMP',
  'WCHAR',
  'WHILE',
  'WITH',
  'WORD',
  'WSTRING',
  'XOR',
])

/** Gives a message if a name is not a valid IEC identifier, or null if it is valid. */
export function identifierProblem(name: string): string | null {
  if (name === '') return 'The name is empty.'
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    return `"${name}" is not an IEC identifier. Use letters, digits, and "_", and start with a letter or "_".`
  if (name.includes('__')) return `"${name}" has two "_" together. IEC 61131-3 does not permit this.`
  if (KEYWORDS.has(name.toUpperCase())) return `"${name}" is a keyword of IEC 61131-3.`
  return null
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** Gives a message if a signal cannot have this name, or null if it can. IEC names ignore the case. */
export function signalNameProblem(s: Schematic, name: string, exceptId?: string): string | null {
  const problem = identifierProblem(name)
  if (problem) return problem
  const other = s.signals.find((g) => g.id !== exceptId && sameName(g.name, name))
  return other ? `The signal "${other.name}" has this name.` : null
}

/** A free signal name from a stem: the stem, else the stem with 1, 2, and so on. */
export function freeSignalName(s: Schematic, stem: string): string {
  const taken = new Set(s.signals.map((g) => g.name.toLowerCase()))
  if (!taken.has(stem.toLowerCase())) return stem
  for (let n = 1; ; n++) if (!taken.has(`${stem}${n}`.toLowerCase())) return `${stem}${n}`
}

/** Adds a signal at the end of the list. The name must be valid and free. */
export function addSignal(s: Schematic, fields: Omit<Signal, 'id'>): { schematic: Schematic; signalId: string } {
  const problem = signalNameProblem(s, fields.name)
  if (problem) throw new Error(problem)
  const signal: Signal = { id: ids.next(), ...fields }
  return { schematic: { ...s, signals: [...s.signals, signal] }, signalId: signal.id }
}

export type SignalFields = Partial<Pick<Signal, 'name' | 'dataType' | 'direction' | 'comment'>>

/** Changes the fields of a signal. A change of the name must give a valid, free name. */
export function updateSignal(s: Schematic, signalId: string, fields: SignalFields): Schematic {
  const signal = s.signals.find((g) => g.id === signalId)
  if (!signal) throw new Error(`There is no signal ${signalId}.`)
  if (Object.entries(fields).every(([k, v]) => signal[k as keyof Signal] === v)) return s
  if (fields.name !== undefined && fields.name !== signal.name) {
    const problem = signalNameProblem(s, fields.name, signalId)
    if (problem) throw new Error(problem)
  }
  return { ...s, signals: s.signals.map((g) => (g.id === signalId ? { ...g, ...fields } : g)) }
}

export function deleteSignals(s: Schematic, signalIds: string[]): Schematic {
  const gone = new Set(signalIds)
  if (!s.signals.some((g) => gone.has(g.id))) return s
  return { ...s, signals: s.signals.filter((g) => !gone.has(g.id)) }
}

/**
 * Links a signal to a card channel, or removes the link with null. A channel has one signal: the
 * link moves from another signal to this one. The direction and the data type follow the channel.
 */
export function linkChannel(
  s: Schematic,
  signalId: string,
  channel: { deviceId: string; terminal: string } | null,
): Schematic {
  const signal = s.signals.find((g) => g.id === signalId)
  if (!signal) throw new Error(`There is no signal ${signalId}.`)
  if (
    (channel === null && !signal.channel) ||
    (channel && signal.channel?.deviceId === channel.deviceId && signal.channel.terminal === channel.terminal)
  )
    return s
  const ch = channel ? parseChannel(channel.terminal) : null
  if (channel && !ch) throw new Error(`"${channel.terminal}" is not a channel.`)
  return {
    ...s,
    signals: s.signals.map((g) => {
      if (g.id === signalId) {
        const next = { ...g }
        delete next.channel
        if (channel && ch) {
          next.channel = { deviceId: channel.deviceId, terminal: channel.terminal }
          next.direction = channelDirection(ch.kind)
          next.dataType = ch.kind === 'DI' || ch.kind === 'DQ' ? 'BOOL' : g.dataType === 'BOOL' ? 'INT' : g.dataType
        }
        return next
      }
      if (channel && g.channel?.deviceId === channel.deviceId && g.channel.terminal === channel.terminal) {
        const next = { ...g }
        delete next.channel
        return next
      }
      return g
    }),
  }
}

/** Links a signal to its field device, or removes the link with null. */
export function linkFieldDevice(s: Schematic, signalId: string, deviceId: string | null): Schematic {
  const signal = s.signals.find((g) => g.id === signalId)
  if (!signal) throw new Error(`There is no signal ${signalId}.`)
  if ((signal.fieldDevice?.deviceId ?? null) === deviceId) return s
  return {
    ...s,
    signals: s.signals.map((g) => {
      if (g.id !== signalId) return g
      const next = { ...g }
      delete next.fieldDevice
      if (deviceId) next.fieldDevice = { deviceId }
      return next
    }),
  }
}

/** The signal of a channel, if a signal has a link to it. */
export const signalOfChannel = (s: Schematic, deviceId: string, terminal: string): Signal | undefined =>
  s.signals.find((g) => g.channel?.deviceId === deviceId && g.channel.terminal === terminal)

/** The signals that a device takes part in: as a card, or as a field device. */
export const signalsOfDevice = (s: Schematic, deviceId: string): Signal[] =>
  s.signals.filter((g) => g.channel?.deviceId === deviceId || g.fieldDevice?.deviceId === deviceId)

/** Gives the renames of the signals between two lists, by signal ID. */
export function signalRenames(before: Signal[], after: Signal[]): { from: string; to: string }[] {
  if (before === after) return []
  const old = new Map(before.map((g) => [g.id, g.name]))
  const out: { from: string; to: string }[] = []
  for (const g of after) {
    const name = old.get(g.id)
    if (name !== undefined && name !== g.name) out.push({ from: name, to: g.name })
  }
  return out
}

/** Renames the signal with a name, if there is one. The new name must be valid and free. */
export function renameSignalNamed(s: Schematic, from: string, to: string): Schematic {
  const signal = s.signals.find((g) => g.name.toLowerCase() === from.toLowerCase())
  return signal ? updateSignal(s, signal.id, { name: to }) : s
}

/**
 * Where a signal is in the schematic: its field device and its channel, for example
 * "-S1 at -A1 DI3". Empty when the signal has neither.
 */
export function signalPlace(s: Schematic, g: Signal): string {
  const designation = (deviceId: string) => s.devices.find((d) => d.id === deviceId)?.designation ?? '?'
  const field = g.fieldDevice ? designation(g.fieldDevice.deviceId) : ''
  const channel = g.channel ? `${designation(g.channel.deviceId)} ${g.channel.terminal}` : ''
  return field && channel ? `${field} at ${channel}` : field || channel
}

/**
 * The comment of a global variable in an export: the comment of its signal and the place of the
 * signal in the schematic, for example "Start push button (-S1 at -A1 DI3)". The comment that the
 * program already has wins over the signal comment, because the user wrote it there.
 */
export function exportedSignalComment(s: Schematic, g: Signal, programComment: string): string {
  const comment = programComment.trim() || g.comment.trim()
  const place = signalPlace(s, g)
  if (!place || comment.includes(place)) return comment
  return comment ? `${comment} (${place})` : place
}
