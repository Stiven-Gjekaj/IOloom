import { IO_CARDS, ioCardXml } from '../../library/io-cards'
import { addSheet, ids, placeSymbol } from '../../model/ops'
import { emptySchematic, type Schematic, type Signal, type SymbolCopy } from '../../model/schematic'
import { addSignal, linkChannel } from '../../model/signals'
import { boardCheck, boardTerminalOf, boardTerminals } from '../board-link'
import { type BoardMap, RASPBERRY_PI } from '../boards'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

const symbolOf = (key: string): SymbolCopy => {
  const card = IO_CARDS.find((c) => c.key === key)!
  return { id: key, source: { library: `ioloom/${key}`, uuid: key }, xml: ioCardXml(card) }
}

/** Two digital input cards -A1 and -A2 of 16 channels, and one digital output card -A3 of 8. */
function cards(): { s: Schematic; a1: string; a2: string; a3: string } {
  const a = addSheet(emptySchematic())
  const b = placeSymbol(a.schematic, a.sheetId, symbolOf('digital-input-16'), { x: 100, y: 100 }, 'Digital input card')
  const c = placeSymbol(b.schematic, a.sheetId, symbolOf('digital-input-16'), { x: 300, y: 100 }, 'Digital input card')
  const d = placeSymbol(c.schematic, a.sheetId, symbolOf('digital-output-8'), { x: 500, y: 100 }, 'Digital output card')
  const pl = d.schematic.sheets[0].placements
  const dev = (pid: string) => pl.find((p) => p.id === pid)!.deviceId
  return { s: d.schematic, a1: dev(b.placementId), a2: dev(c.placementId), a3: dev(d.placementId) }
}

function withSignal(s: Schematic, name: string, deviceId: string, terminal: string): Schematic {
  const added = addSignal(s, { name, dataType: 'BOOL', direction: terminal.startsWith('DI') ? 'I' : 'Q', comment: '' })
  return linkChannel(added.schematic, added.signalId, { deviceId, terminal })
}

describe('the link from the card channels to the board terminals', () => {
  it('gives each channel the address and the board terminal of that address', () => {
    const { s, a1, a3 } = cards()
    const rows = boardTerminals(s, RASPBERRY_PI)
    const row = (deviceId: string, terminal: string) =>
      rows.find((r) => r.channel.deviceId === deviceId && r.channel.terminal === terminal)!
    expect(row(a1, 'DI0')).toMatchObject({ address: '%IX0.0', pin: { terminal: 'pin 3 (GPIO2)' } })
    expect(row(a1, 'DI13')).toMatchObject({ address: '%IX1.5', pin: { terminal: 'pin 37 (GPIO26)' } })
    expect(row(a3, 'DQ2')).toMatchObject({ address: '%QX0.2', pin: { terminal: 'pin 16 (GPIO23)' } })
    // The Raspberry Pi has 14 inputs, so DI14 of the first card has no terminal.
    expect(row(a1, 'DI14').address).toBe('%IX1.6')
    expect(row(a1, 'DI14').pin).toBeUndefined()
    expect(boardTerminalOf(s, RASPBERRY_PI, a1, 'DI3')?.terminal).toBe('pin 11 (GPIO17)')
    expect(boardTerminalOf(s, RASPBERRY_PI, a1, 'L+')).toBeUndefined()
  })

  it('follows the order of the cards: the second card starts after the first', () => {
    const { s, a2 } = cards()
    const row = boardTerminals(s, RASPBERRY_PI).find((r) => r.channel.deviceId === a2 && r.channel.terminal === 'DI0')
    expect(row?.address).toBe('%IX2.0')
    expect(row?.pin).toBeUndefined()
  })
})

describe('the board check', () => {
  const channelAddressOf = () => ''

  it('finds nothing when each channel of a signal has a terminal and the address agrees', () => {
    const { s, a1, a3 } = cards()
    const t = withSignal(withSignal(s, 'Start', a1, 'DI0'), 'Lamp', a3, 'DQ0')
    expect(boardCheck(t, RASPBERRY_PI, channelAddressOf)).toEqual([])
    expect(boardCheck(t, RASPBERRY_PI, (g: Signal) => (g.name === 'Start' ? '%ix0.0' : '%QX0.0'))).toEqual([])
  })

  it('reports a channel of a signal that the board has no terminal for', () => {
    const { s, a2 } = cards()
    const t = withSignal(s, 'Extra', a2, 'DI0')
    expect(boardCheck(t, RASPBERRY_PI, channelAddressOf).map((f) => f.message)).toEqual([
      'Extra: the board Raspberry Pi (OpenPLC Runtime) has no terminal for -A2 DI0 (%IX2.0).',
    ])
  })

  it('reports a signal with an address that is not the address of its channel', () => {
    const { s, a1 } = cards()
    const t = withSignal(s, 'Start', a1, 'DI0')
    const findings = boardCheck(t, RASPBERRY_PI, () => '%IX0.3')
    expect(findings).toEqual([
      {
        signalId: t.signals[0].id,
        deviceId: a1,
        message:
          'Start: -A1 DI0 goes to pin 3 (GPIO2) (%IX0.0), but the program uses %IX0.3, which is pin 11 (GPIO17).',
      },
    ])
  })

  it('reports a board terminal of another kind at the address of the channel', () => {
    const { s, a1 } = cards()
    const t = withSignal(s, 'Start', a1, 'DI0')
    const odd: BoardMap = {
      id: 'odd',
      name: 'Odd',
      source: 'test',
      pins: [{ terminal: 'X0', address: '%IX0.0', kind: 'AI' }],
    }
    expect(boardCheck(t, odd, channelAddressOf).map((f) => f.message)).toEqual([
      'Start: -A1 DI0 is a digital input, but X0 of the board Odd is an analog input.',
    ])
  })
})
