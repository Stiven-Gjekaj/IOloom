import { IO_CARDS } from '../../library/io-cards'
import { addSheet, addWire, ids, placeSymbol } from '../../model/ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../../model/schematic'
import { addSignal, linkChannel } from '../../model/signals'
import type { Program } from '../../program/program'
import { cardsForSignals, cardSymbol, channelAddress, globalsForSignals, signalsFromCards } from '../create'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

const card = (key: string): SymbolCopy => cardSymbol(IO_CARDS.find((c) => c.key === key)!)
const button: SymbolCopy = {
  id: 'button',
  source: { library: 'qet/button', uuid: 'b' },
  xml:
    '<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><description>' +
    '<terminal x="0" y="-20" orientation="n" name="1" uuid="{b1}"/><terminal x="0" y="20" orientation="s" name="2" uuid="{b2}"/>' +
    '</description></definition>',
}
const terminalId = (copy: SymbolCopy, name: string): string =>
  new RegExp(`name="${name}" uuid="([^"]+)"`).exec(copy.xml)![1]

// Two 16-channel input cards -A1 and -A2, an analog input card -A3, and a push button -S1.
function base(): { s: Schematic; sheet: string; ids: Record<string, string>; places: Record<string, string> } {
  let s = emptySchematic()
  const a = addSheet(s)
  s = a.schematic
  const places: Record<string, string> = {}
  for (const [name, copy, x, english] of [
    ['a1', card('digital-input-16'), 100, 'Digital input card'],
    ['a2', card('digital-input-16'), 300, 'Digital input card'],
    ['a3', card('analog-input-4'), 500, 'Analog input card'],
    ['s1', button, 700, 'Push button'],
  ] as const) {
    const r = placeSymbol(s, a.sheetId, copy, { x, y: 100 }, english)
    s = r.schematic
    places[name] = r.placementId
  }
  const dev = (pid: string) => s.sheets[0].placements.find((p) => p.id === pid)!.deviceId
  return {
    s,
    sheet: a.sheetId,
    ids: { a1: dev(places.a1), a2: dev(places.a2), a3: dev(places.a3), s1: dev(places.s1) },
    places,
  }
}

describe('the addresses of the channels', () => {
  it('counts the bits of the digital cards and the words of the analog cards in device order', () => {
    const { s, ids: d } = base()
    expect(channelAddress(s, d.a1, 'DI0')).toBe('%IX0.0')
    expect(channelAddress(s, d.a1, 'DI9')).toBe('%IX1.1')
    expect(channelAddress(s, d.a2, 'DI0')).toBe('%IX2.0')
    expect(channelAddress(s, d.a3, 'AI2')).toBe('%IW2')
    expect(channelAddress(s, d.s1, 'DI0')).toBeNull()
  })
})

describe('signals from the cards', () => {
  it('adds a signal for each free channel, and names it from the wired device', () => {
    const { s, sheet, ids: d, places } = base()
    const wired = addWire(
      s,
      sheet,
      { placementId: places.s1, terminalId: '{b2}' },
      { placementId: places.a1, terminalId: terminalId(card('digital-input-16'), 'DI3') },
    )!.schematic
    const taken = addSignal(wired, { name: 'Level', dataType: 'INT', direction: 'I', comment: '' })
    const linked = linkChannel(taken.schematic, taken.signalId, { deviceId: d.a3, terminal: 'AI0' })
    const next = signalsFromCards(linked)
    expect(next.signals).toHaveLength(1 + 16 + 16 + 3)
    expect(next.signals.find((g) => g.channel?.terminal === 'DI3' && g.channel.deviceId === d.a1)).toMatchObject({
      name: 'S1',
      direction: 'I',
      dataType: 'BOOL',
      fieldDevice: { deviceId: d.s1 },
    })
    expect(next.signals.find((g) => g.channel?.terminal === 'DI0' && g.channel.deviceId === d.a1)?.name).toBe('A1_DI0')
    expect(next.signals.find((g) => g.channel?.terminal === 'AI1')).toMatchObject({ name: 'A3_AI1', dataType: 'INT' })
    expect(signalsFromCards(next)).toBe(next)
  })
})

describe('cards from the signals', () => {
  it('places the smallest card that takes the signals, and links each signal in order', () => {
    let s = addSheet(emptySchematic()).schematic
    const add = (name: string, direction: 'I' | 'Q', dataType: 'BOOL' | 'INT' = 'BOOL') => {
      s = addSignal(s, { name, dataType, direction, comment: '' }).schematic
    }
    for (let i = 0; i < 10; i++) add(`In${i}`, 'I')
    add('Motor', 'Q')
    add('Speed', 'Q', 'INT')
    const r = cardsForSignals(s, s.sheets[0].id, { x: 100, y: 100 })
    expect(r.cards).toBe(3)
    const designations = r.schematic.devices.map((x) => x.designation)
    expect(designations).toEqual(['-A1', '-A2', '-A3'])
    const symbols = r.schematic.sheets[0].placements.map((p) => r.schematic.symbols[p.symbolId].source.library)
    expect(symbols).toEqual([
      'ioloom/PLC cards/digital-input-16.elmt',
      'ioloom/PLC cards/digital-output-8.elmt',
      'ioloom/PLC cards/analog-output-2.elmt',
    ])
    expect(r.schematic.signals.map((g) => g.channel?.terminal)).toEqual([
      ...Array.from({ length: 10 }, (_, i) => `DI${i}`),
      'DQ0',
      'AQ0',
    ])
  })
})

describe('global variables from the signals', () => {
  it('gives a variable with the address and the comment for each signal with no variable', () => {
    const { s, ids: d } = base()
    let x = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: 'Start button' })
    let sch = linkChannel(x.schematic, x.signalId, { deviceId: d.a2, terminal: 'DI1' })
    x = addSignal(sch, { name: 'Lamp', dataType: 'BOOL', direction: 'Q', comment: '' })
    sch = x.schematic
    const program: Program = {
      globals: [{ name: 'LAMP', type: { definition: 'base-type', value: 'BOOL' }, location: '', documentation: '' }],
      pous: [],
      ladderFlows: [],
      fbdFlows: [],
    }
    expect(globalsForSignals(sch, program)).toEqual([
      {
        name: 'Start',
        class: 'global',
        type: { definition: 'base-type', value: 'BOOL' },
        location: '%IX2.1',
        documentation: 'Start button',
      },
    ])
  })
})
