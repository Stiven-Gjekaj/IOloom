// The link from the PLC I/O cards of the schematic to the terminals of a real board. The IEC
// address joins the two: a card channel has an address, and the pin map of the board gives the
// terminal of that address. The board check finds where the drawing and the board do not agree.
// This file has no dependency on Node, Electron, or React.
import type { Finding } from '../model/checks'
import type { Schematic, Signal } from '../model/schematic'
import { type CardChannel, cardChannels } from '../model/signals'
import { channelAddress } from '../schematic/create'
import type { BoardMap, BoardPin } from './boards'

/** One card channel with its IEC address and the terminal of the board at that address. */
export interface ChannelTerminal {
  channel: CardChannel
  address: string
  /** The terminal of the board. Not set when the board has no terminal at the address. */
  pin?: BoardPin
}

const normal = (address: string): string => address.trim().toUpperCase()

const pinIndex = (board: BoardMap): Map<string, BoardPin> => new Map(board.pins.map((p) => [normal(p.address), p]))

/** Gives each card channel with its address and its board terminal, in the order of the channels. */
export function boardTerminals(s: Schematic, board: BoardMap): ChannelTerminal[] {
  const pins = pinIndex(board)
  return cardChannels(s).map((channel) => {
    const address = channelAddress(s, channel.deviceId, channel.terminal) ?? ''
    const pin = pins.get(normal(address))
    return pin ? { channel, address, pin } : { channel, address }
  })
}

/** Gives the board terminal of one card channel, or undefined. */
export function boardTerminalOf(
  s: Schematic,
  board: BoardMap,
  deviceId: string,
  terminal: string,
): BoardPin | undefined {
  const address = channelAddress(s, deviceId, terminal)
  return address === null ? undefined : pinIndex(board).get(normal(address))
}

const KIND_WORD: Record<CardChannel['kind'], string> = {
  DI: 'a digital input',
  DQ: 'a digital output',
  AI: 'an analog input',
  AQ: 'an analog output',
}

/**
 * Compares the card channels of the signals with the pin map of the board. It reports a channel
 * with no terminal on the board, a terminal of another kind, and a signal with an address that
 * is not the address of its channel: the wire then goes to one terminal, and the program uses
 * another.
 */
export function boardCheck(s: Schematic, board: BoardMap, addressOf: (g: Signal) => string): Finding[] {
  const out: Finding[] = []
  const pins = pinIndex(board)
  const channels = new Map(cardChannels(s).map((c) => [`${c.deviceId}|${c.terminal}`, c]))
  for (const g of s.signals) {
    if (!g.channel) continue
    const ch = channels.get(`${g.channel.deviceId}|${g.channel.terminal}`)
    if (!ch) continue
    const label = `${ch.designation} ${ch.terminal}`
    const address = normal(channelAddress(s, ch.deviceId, ch.terminal) ?? '')
    const pin = pins.get(address)
    const base = { signalId: g.id, deviceId: ch.deviceId }
    if (!pin) {
      out.push({ ...base, message: `${g.name}: the board ${board.name} has no terminal for ${label} (${address}).` })
      continue
    }
    if (pin.kind !== ch.kind) {
      out.push({
        ...base,
        message: `${g.name}: ${label} is ${KIND_WORD[ch.kind]}, but ${pin.terminal} of the board ${board.name} is ${KIND_WORD[pin.kind]}.`,
      })
    }
    const used = normal(addressOf(g))
    if (used !== '' && used !== address) {
      const other = pins.get(used)
      out.push({
        ...base,
        message: `${g.name}: ${label} goes to ${pin.terminal} (${address}), but the program uses ${used}${other ? `, which is ${other.terminal}` : ''}.`,
      })
    }
  }
  return out
}

/** Links the cards of the schematic to a board, or to no board with null. */
export function setBoard(s: Schematic, boardId: string | null): Schematic {
  if ((s.board ?? null) === boardId) return s
  const { board: _old, ...rest } = s
  return boardId === null ? rest : { ...rest, board: boardId }
}
