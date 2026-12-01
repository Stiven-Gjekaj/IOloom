// Create from either side: signals from the channels of the cards, cards from the signals, and
// global variables from the signals. This file has no dependency on Node, Electron, or React.
import { IO_CARD_FOLDER, IO_CARDS, type IoCard, ioCardXml } from '../library/io-cards'
import { channelWiring } from '../model/checks'
import { placeSymbol } from '../model/ops'
import type { Point, Schematic, Signal, SymbolCopy } from '../model/schematic'
import {
  addSignal,
  cardChannels,
  type ChannelKind,
  freeSignalName,
  identifierProblem,
  linkChannel,
  linkFieldDevice,
} from '../model/signals'
import { globalNamed, type Program, type ProgramVariable } from '../program/program'
import { GRID } from './geometry'
import { schematicCopyId } from './symbol-copy'

/**
 * Gives the IEC address of a channel. The cards of one kind fill one address space in the order
 * of the devices: digital channels take 8 bits for each byte (%IX0.0 to %IX0.7, then %IX1.0), and
 * analog channels take one word each (%IW0, %IW1). Gives null for a channel that is not on a card.
 */
export function channelAddress(s: Schematic, deviceId: string, terminal: string): string | null {
  const channels = cardChannels(s)
  const ch = channels.find((c) => c.deviceId === deviceId && c.terminal === terminal)
  if (!ch) return null
  const direction = ch.kind === 'DI' || ch.kind === 'AI' ? 'I' : 'Q'
  // The base of a card is the sum of the sizes of the cards of the same kind before it.
  let base = 0
  for (const device of s.devices) {
    if (device.id === ch.deviceId) break
    const size = channels.filter((c) => c.deviceId === device.id && c.kind === ch.kind).length
    base += ch.kind === 'DI' || ch.kind === 'DQ' ? Math.ceil(size / 8) * 8 : size
  }
  if (ch.kind === 'DI' || ch.kind === 'DQ') {
    const bit = base + ch.index
    return `%${direction}X${Math.floor(bit / 8)}.${bit % 8}`
  }
  return `%${direction}W${base + ch.index}`
}

// An identifier from a designation, for example "-S1" gives "S1".
const stemOf = (text: string): string => {
  const stem = text
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  return /^[A-Za-z_]/.test(stem) ? stem : `S_${stem}`
}

/**
 * Adds a signal for each channel with no signal. If a wire joins the channel to one device, the
 * signal takes the designation of that device as its name and the device as its field device.
 * Else the name is the card and the channel, for example "A1_DI0".
 */
export function signalsFromCards(s: Schematic): Schematic {
  let next = s
  for (const { channel: ch, devices } of channelWiring(s)) {
    if (next.signals.some((g) => g.channel?.deviceId === ch.deviceId && g.channel.terminal === ch.terminal)) continue
    const field = devices.length === 1 ? devices[0] : undefined
    const fieldName = field ? next.devices.find((d) => d.id === field)?.designation : undefined
    let stem = stemOf(fieldName ?? `${ch.designation}_${ch.terminal}`)
    if (identifierProblem(stem)) stem = `S_${stem}`
    const r = addSignal(next, {
      name: freeSignalName(next, stem),
      dataType: ch.kind === 'DI' || ch.kind === 'DQ' ? 'BOOL' : 'INT',
      direction: ch.kind === 'DI' || ch.kind === 'AI' ? 'I' : 'Q',
      comment: '',
    })
    next = linkChannel(r.schematic, r.signalId, { deviceId: ch.deviceId, terminal: ch.terminal })
    if (field) next = linkFieldDevice(next, r.signalId, field)
  }
  return next
}

/** The channel kind for a signal. */
export const kindOfSignal = (g: Signal): ChannelKind =>
  g.dataType === 'BOOL' ? (g.direction === 'I' ? 'DI' : 'DQ') : g.direction === 'I' ? 'AI' : 'AQ'

/** The project copy of the symbol of a card. */
export function cardSymbol(card: IoCard): SymbolCopy {
  const library = `ioloom/${IO_CARD_FOLDER}/${card.key}.elmt`
  return { id: schematicCopyId(library), source: { library, uuid: card.key }, xml: ioCardXml(card) }
}

const ENGLISH: Record<ChannelKind, string> = {
  DI: 'Digital input card',
  DQ: 'Digital output card',
  AI: 'Analog input card',
  AQ: 'Analog output card',
}

/**
 * Places PLC I/O cards for the signals that have no channel, and links each signal to the next
 * free channel. The cards go on a sheet from a point, from left to right. A digital card has 16
 * channels when more than 8 signals need it, else 8.
 */
export function cardsForSignals(s: Schematic, sheetId: string, at: Point): { schematic: Schematic; cards: number } {
  let next = s
  let x = at.x
  let cards = 0
  for (const kind of ['DI', 'DQ', 'AI', 'AQ'] as ChannelKind[]) {
    let waiting = next.signals.filter((g) => !g.channel && kindOfSignal(g) === kind)
    while (waiting.length > 0) {
      const options = IO_CARDS.filter((c) => c.kind === kind).sort((a, b) => a.channels - b.channels)
      const card = options.find((c) => c.channels >= waiting.length) ?? options[options.length - 1]
      const r = placeSymbol(next, sheetId, cardSymbol(card), { x, y: at.y }, ENGLISH[kind])
      next = r.schematic
      cards++
      x += 14 * GRID
      const deviceId = next.sheets.flatMap((sh) => sh.placements).find((p) => p.id === r.placementId)!.deviceId
      waiting.slice(0, card.channels).forEach((g, i) => {
        next = linkChannel(next, g.id, { deviceId, terminal: `${kind}${i}` })
      })
      waiting = waiting.slice(card.channels)
    }
  }
  return { schematic: next, cards }
}

/**
 * Gives a global variable for each signal with no global variable of its name. The address of
 * the linked channel is the location, and the comment is the documentation.
 */
export function globalsForSignals(s: Schematic, program: Program): ProgramVariable[] {
  return s.signals
    .filter((g) => !globalNamed(program, g.name))
    .map((g) => ({
      name: g.name,
      class: 'global',
      type: { definition: 'base-type', value: g.dataType },
      location: (g.channel && channelAddress(s, g.channel.deviceId, g.channel.terminal)) ?? '',
      documentation: g.comment,
    }))
}

/** The address of a signal: the location of its global variable, else the address of its channel. */
export function signalAddress(s: Schematic, program: Program | null, g: Signal): string {
  const global = program && globalNamed(program, g.name)
  if (global) return global.location
  return (g.channel && channelAddress(s, g.channel.deviceId, g.channel.terminal)) ?? ''
}
