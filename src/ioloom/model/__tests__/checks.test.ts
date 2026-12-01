import { IO_CARDS, ioCardXml } from '../../library/io-cards'
import type { Program } from '../../program/program'
import { contactState, polarityCheck, signalFindings, wireCheck } from '../checks'
import { addSheet, addWire, ids, placeSymbol } from '../ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../schematic'
import { addSignal, linkChannel, linkFieldDevice } from '../signals'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

const di8 = IO_CARDS.find((c) => c.key === 'digital-input-8')!
const card: SymbolCopy = { id: 'card', source: { library: 'ioloom/x', uuid: 'c' }, xml: ioCardXml(di8) }
const contact = (id: string, state: 'NO' | 'NC'): SymbolCopy => ({
  id,
  source: { library: `qet/${id}`, uuid: id },
  xml:
    '<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><names><name lang="en">Push button</name></names>' +
    `<kindInformations><kindInformation name="state">${state}</kindInformation></kindInformations><description>` +
    `<terminal x="0" y="-20" orientation="n" name="1" uuid="{${id}-1}"/><terminal x="0" y="20" orientation="s" name="2" uuid="{${id}-2}"/>` +
    '</description></definition>',
})
const terminalOf = (name: string) => {
  const m = new RegExp(`name="${name.replace('+', '\\+')}" uuid="([^"]+)"`).exec(card.xml)
  return m![1]
}

// A card -A1, a start button -S1 (NO), and a stop button -S2 (NC). The signal Start links DI0
// and -S1. The signal Stop links DI1 and -S2.
function base(): {
  s: Schematic
  sheet: string
  a1: string
  s1: string
  s2: string
  pa: string
  p1: string
  p2: string
} {
  const a = addSheet(emptySchematic())
  const b = placeSymbol(a.schematic, a.sheetId, card, { x: 300, y: 100 }, 'Digital input card')
  const c = placeSymbol(b.schematic, a.sheetId, contact('start', 'NO'), { x: 100, y: 100 }, 'Push button')
  const d = placeSymbol(c.schematic, a.sheetId, contact('stop', 'NC'), { x: 150, y: 100 }, 'Push button')
  const pl = d.schematic.sheets[0].placements
  const dev = (pid: string) => pl.find((p) => p.id === pid)!.deviceId
  let s = d.schematic
  const start = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
  s = linkFieldDevice(
    linkChannel(start.schematic, start.signalId, { deviceId: dev(b.placementId), terminal: 'DI0' }),
    start.signalId,
    dev(c.placementId),
  )
  const stop = addSignal(s, { name: 'Stop', dataType: 'BOOL', direction: 'I', comment: '' })
  s = linkFieldDevice(
    linkChannel(stop.schematic, stop.signalId, { deviceId: dev(b.placementId), terminal: 'DI1' }),
    stop.signalId,
    dev(d.placementId),
  )
  return {
    s,
    sheet: a.sheetId,
    a1: dev(b.placementId),
    s1: dev(c.placementId),
    s2: dev(d.placementId),
    pa: b.placementId,
    p1: c.placementId,
    p2: d.placementId,
  }
}
const wire = (s: Schematic, sheet: string, a: [string, string], b: [string, string]): Schematic =>
  addWire(s, sheet, { placementId: a[0], terminalId: a[1] }, { placementId: b[0], terminalId: b[1] })!.schematic

describe('the wire check', () => {
  it('reports each link that has no wire', () => {
    const { s } = base()
    expect(wireCheck(s).map((f) => f.message)).toEqual([
      'Start: the channel -A1 DI0 has no wire.',
      'Stop: the channel -A1 DI1 has no wire.',
    ])
  })

  it('accepts the wires that follow the links', () => {
    const { s, sheet, pa, p1, p2 } = base()
    let x = wire(s, sheet, [p1, '{start-2}'], [pa, terminalOf('DI0')])
    x = wire(x, sheet, [p2, '{stop-2}'], [pa, terminalOf('DI1')])
    expect(wireCheck(x)).toEqual([])
  })

  it('reports crossed wires and a wire to a channel with no signal', () => {
    const { s, sheet, pa, p1, p2 } = base()
    let x = wire(s, sheet, [p1, '{start-2}'], [pa, terminalOf('DI1')])
    x = wire(x, sheet, [p2, '{stop-2}'], [pa, terminalOf('DI0')])
    x = wire(x, sheet, [p2, '{stop-1}'], [pa, terminalOf('DI5')])
    expect(wireCheck(x).map((f) => f.message)).toEqual([
      'Start: no wire joins -A1 DI0 and -S1.',
      'Start: a wire joins -A1 DI0 and -S2, but the signal names -S1.',
      'Stop: no wire joins -A1 DI1 and -S2.',
      'Stop: a wire joins -A1 DI1 and -S1, but the signal names -S2.',
      'A wire joins -A1 DI5 and -S2, but no signal has this channel.',
    ])
  })
})

describe('the polarity check', () => {
  it('reads the contact kind of a symbol', () => {
    expect(contactState(contact('a', 'NC').xml)).toBe('NC')
    expect(contactState('<definition><names><name lang="de">Taster, Öffner</name></names></definition>')).toBe('NC')
    expect(contactState('<definition><names><name lang="en">Push button NO</name></names></definition>')).toBe('NO')
    expect(contactState('<definition><names><name lang="en">Lamp</name></names></definition>')).toBeNull()
  })

  const program = (variant: string): Program => ({
    globals: [],
    pous: [
      {
        name: 'main',
        interface: {
          variables: ['Start', 'Stop'].map((name) => ({
            name,
            class: 'external',
            type: { definition: 'base-type', value: 'BOOL' },
            location: '',
            documentation: '',
          })),
        },
        body: { language: 'ld', value: {} },
      },
    ],
    ladderFlows: [
      {
        name: 'main',
        rungs: [
          {
            id: 'r1',
            nodes: [
              { id: 'c1', type: 'contact', data: { variant: 'negated', variable: { name: 'Start' } } },
              { id: 'c2', type: 'contact', data: { variant, variable: { name: 'Stop' } } },
            ],
          },
        ],
      },
    ],
    fbdFlows: [],
  })

  it('warns when the program negates a normally closed field contact', () => {
    const { s } = base()
    expect(polarityCheck(s, program('negated')).map((f) => f.message)).toEqual([
      'Stop: -S2 is a normally closed contact, but main, rung 1 reads it with a negated contact. A broken wire then reads as a closed contact.',
    ])
  })

  it('accepts a normal contact on a normally closed field contact', () => {
    const { s } = base()
    expect(polarityCheck(s, program('default'))).toEqual([])
    expect(signalFindings(s, program('default'))).toHaveLength(2)
  })
})
