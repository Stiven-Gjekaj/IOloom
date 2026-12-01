import { IO_CARDS, ioCardXml } from '../../library/io-cards'
import { addSheet, ids, placeSymbol } from '../ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../schematic'
import {
  addSignal,
  cardChannels,
  deleteSignals,
  freeSignalName,
  identifierProblem,
  linkChannel,
  linkFieldDevice,
  parseChannel,
  renameSignalNamed,
  signalNameProblem,
  signalOfChannel,
  signalRenames,
  updateSignal,
} from '../signals'

let counter = 0
beforeEach(() => {
  counter = 0
  ids.next = () => `id${++counter}`
})

const card = (key: string): SymbolCopy => {
  const c = IO_CARDS.find((x) => x.key === key)!
  return { id: key, source: { library: `ioloom/PLC cards/${key}.elmt`, uuid: key }, xml: ioCardXml(c) }
}
const button: SymbolCopy = {
  id: 'button',
  source: { library: 'qet/button.elmt', uuid: 'b' },
  xml:
    '<definition type="element" width="20" height="20" hotspot_x="10" hotspot_y="10"><description>' +
    '<terminal x="0" y="-10" orientation="n" name="13" uuid="{t1}"/><terminal x="0" y="10" orientation="s" name="14" uuid="{t2}"/>' +
    '</description></definition>',
}

// A sheet with a digital input card -A1, an analog input card -A2, and a push button -S1.
function base(): { s: Schematic; a1: string; a2: string; s1: string } {
  const a = addSheet(emptySchematic())
  const b = placeSymbol(a.schematic, a.sheetId, card('digital-input-8'), { x: 100, y: 100 }, 'Digital input card')
  const c = placeSymbol(b.schematic, a.sheetId, card('analog-input-4'), { x: 300, y: 100 }, 'Analog input card')
  const d = placeSymbol(c.schematic, a.sheetId, button, { x: 500, y: 100 }, 'Push button')
  const dev = (pid: string) => d.schematic.sheets[0].placements.find((p) => p.id === pid)!.deviceId
  return { s: d.schematic, a1: dev(b.placementId), a2: dev(c.placementId), s1: dev(d.placementId) }
}

describe('the channels of the PLC I/O cards', () => {
  it('reads a channel name', () => {
    expect(parseChannel('DI12')).toEqual({ kind: 'DI', index: 12 })
    expect(parseChannel('L+')).toBeNull()
    expect(parseChannel('DI')).toBeNull()
  })

  it('gives each channel of each card, and no supply terminal and no field device terminal', () => {
    const { s, a1, a2 } = base()
    const channels = cardChannels(s)
    expect(channels).toHaveLength(12)
    expect(channels[0]).toEqual({ deviceId: a1, designation: '-A1', terminal: 'DI0', kind: 'DI', index: 0 })
    expect(channels[11]).toEqual({ deviceId: a2, designation: '-A2', terminal: 'AI3', kind: 'AI', index: 3 })
  })
})

describe('the names of the signals', () => {
  it('accepts an IEC identifier and refuses the rest', () => {
    expect(identifierProblem('Start_PB1')).toBeNull()
    expect(identifierProblem('_x')).toBeNull()
    expect(identifierProblem('')).toMatch(/empty/)
    expect(identifierProblem('1x')).toMatch(/not an IEC identifier/)
    expect(identifierProblem('a b')).toMatch(/not an IEC identifier/)
    expect(identifierProblem('a__b')).toMatch(/two "_"/)
    expect(identifierProblem('end_if')).toMatch(/keyword/)
  })

  it('refuses a name that another signal has, with a different case', () => {
    const { schematic } = addSignal(emptySchematic(), {
      name: 'Start',
      dataType: 'BOOL',
      direction: 'I',
      comment: '',
    })
    expect(signalNameProblem(schematic, 'START')).toMatch(/"Start" has this name/)
    expect(signalNameProblem(schematic, 'START', schematic.signals[0].id)).toBeNull()
    expect(freeSignalName(schematic, 'start')).toBe('start1')
    expect(() => addSignal(schematic, { name: 'start', dataType: 'BOOL', direction: 'I', comment: '' })).toThrow(
      /has this name/,
    )
  })
})

describe('the signal operations', () => {
  const one = (s: Schematic) => addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'Q', comment: '' })

  it('changes the fields of a signal, and gives the same schematic for no change', () => {
    const { schematic, signalId } = one(emptySchematic())
    const next = updateSignal(schematic, signalId, { comment: 'Start button', name: 'StartPB' })
    expect(next.signals[0]).toMatchObject({ name: 'StartPB', comment: 'Start button' })
    expect(updateSignal(next, signalId, { comment: 'Start button' })).toBe(next)
    expect(() => updateSignal(next, signalId, { name: 'if' })).toThrow(/keyword/)
  })

  it('deletes signals', () => {
    const { schematic, signalId } = one(emptySchematic())
    expect(deleteSignals(schematic, [signalId]).signals).toEqual([])
    expect(deleteSignals(schematic, ['none'])).toBe(schematic)
  })

  it('links a channel, takes the direction of the channel, and moves the link from another signal', () => {
    const { s, a1, a2 } = base()
    const first = one(s)
    const second = addSignal(first.schematic, { name: 'Level', dataType: 'BOOL', direction: 'Q', comment: '' })
    let x = linkChannel(second.schematic, first.signalId, { deviceId: a1, terminal: 'DI2' })
    expect(x.signals[0]).toMatchObject({ direction: 'I', dataType: 'BOOL', channel: { deviceId: a1, terminal: 'DI2' } })
    x = linkChannel(x, second.signalId, { deviceId: a1, terminal: 'DI2' })
    expect(x.signals[0].channel).toBeUndefined()
    expect(signalOfChannel(x, a1, 'DI2')?.name).toBe('Level')
    x = linkChannel(x, second.signalId, { deviceId: a2, terminal: 'AI0' })
    expect(x.signals[1]).toMatchObject({ direction: 'I', dataType: 'INT' })
    expect(linkChannel(x, second.signalId, null).signals[1].channel).toBeUndefined()
    expect(() => linkChannel(x, second.signalId, { deviceId: a1, terminal: 'L+' })).toThrow(/not a channel/)
  })

  it('links a field device and removes the link', () => {
    const { s, s1 } = base()
    const { schematic, signalId } = one(s)
    const linked = linkFieldDevice(schematic, signalId, s1)
    expect(linked.signals[0].fieldDevice).toEqual({ deviceId: s1 })
    expect(linkFieldDevice(linked, signalId, s1)).toBe(linked)
    expect(linkFieldDevice(linked, signalId, null).signals[0].fieldDevice).toBeUndefined()
  })
})

describe('the renames of the signals', () => {
  it('finds the signals with a new name, by ID', () => {
    const a = addSignal(emptySchematic(), { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
    const b = updateSignal(a.schematic, a.signalId, { name: 'StartPB' })
    expect(signalRenames(a.schematic.signals, b.signals)).toEqual([{ from: 'Start', to: 'StartPB' }])
    expect(signalRenames(b.signals, b.signals)).toEqual([])
    expect(signalRenames([], b.signals)).toEqual([])
  })

  it('renames a signal by its name, and ignores a name that no signal has', () => {
    const a = addSignal(emptySchematic(), { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
    expect(renameSignalNamed(a.schematic, 'START', 'Go').signals[0].name).toBe('Go')
    expect(renameSignalNamed(a.schematic, 'Other', 'Go')).toBe(a.schematic)
  })
})
