import { IO_CARDS, ioCardXml } from '../../library/io-cards'
import { applyIoList, fromCsv, IO_LIST_COLUMNS, ioListRows, toCsv } from '../io-list'
import { addSheet, ids, placeSymbol } from '../ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../schematic'
import { addSignal, linkChannel, linkFieldDevice } from '../signals'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

const card: SymbolCopy = {
  id: 'card',
  source: { library: 'ioloom/x', uuid: 'c' },
  xml: ioCardXml(IO_CARDS.find((c) => c.key === 'digital-input-8')!),
}
const button: SymbolCopy = { id: 'b', source: { library: 'qet/b', uuid: 'b' }, xml: '<definition/>' }

// A card -A1, a push button -S1, and the signals Start (linked) and Spare (not linked).
function base(): { s: Schematic; a1: string; s1: string } {
  const a = addSheet(emptySchematic())
  const b = placeSymbol(a.schematic, a.sheetId, card, { x: 100, y: 100 }, 'Digital input card')
  const c = placeSymbol(b.schematic, a.sheetId, button, { x: 300, y: 100 }, 'Push button')
  const dev = (pid: string) => c.schematic.sheets[0].placements.find((p) => p.id === pid)!.deviceId
  const a1 = dev(b.placementId)
  const s1 = dev(c.placementId)
  const start = addSignal(c.schematic, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: 'Start, "green"' })
  let s = linkFieldDevice(
    linkChannel(start.schematic, start.signalId, { deviceId: a1, terminal: 'DI0' }),
    start.signalId,
    s1,
  )
  s = addSignal(s, { name: 'Spare', dataType: 'INT', direction: 'Q', comment: '' }).schematic
  return { s, a1, s1 }
}
const address = () => '%IX0.0'

describe('the I/O list', () => {
  it('gives a header and a row for each signal', () => {
    const { s } = base()
    const rows = ioListRows(s, address)
    expect(rows[0]).toEqual([...IO_LIST_COLUMNS])
    expect(rows.slice(1)).toEqual([
      [s.signals[0].id, 'Start', 'BOOL', 'I', '%IX0.0', '-A1', 'DI0', '-S1', 'Start, "green"'],
      [s.signals[1].id, 'Spare', 'INT', 'Q', '%IX0.0', '', '', '', ''],
    ])
  })

  it('goes out as CSV and back with no change', () => {
    const { s } = base()
    const r = applyIoList(s, fromCsv(toCsv(ioListRows(s, address))))
    expect(r.problems).toEqual([])
    expect(r.schematic).toBe(s)
    expect(r.addresses).toEqual([
      { name: 'Start', address: '%IX0.0' },
      { name: 'Spare', address: '%IX0.0' },
    ])
  })

  it('reads a CSV with semicolons, as Excel writes it in many countries', () => {
    expect(fromCsv('Name;Comment\r\nStart;"a;b ""c"""\r\n')).toEqual([
      ['Name', 'Comment'],
      ['Start', 'a;b "c"'],
    ])
  })

  it('applies changed rows: a new name by ID, a new channel, a new signal, and keeps the rest', () => {
    const { s, a1 } = base()
    const rows = ioListRows(s, address)
    rows[1][1] = 'StartPB'
    rows[1][6] = 'DI4'
    rows[1][7] = ''
    rows.push(['', 'Level', 'int', 'i', '%IW0', '', '', '', 'Tank level'])
    rows.splice(2, 1)
    const r = applyIoList(s, rows)
    expect(r.problems).toEqual([])
    expect(r.schematic.signals.map((g) => g.name)).toEqual(['StartPB', 'Spare', 'Level'])
    expect(r.schematic.signals[0]).toMatchObject({ channel: { deviceId: a1, terminal: 'DI4' } })
    expect(r.schematic.signals[0].fieldDevice).toBeUndefined()
    expect(r.schematic.signals[2]).toMatchObject({ dataType: 'INT', direction: 'I', comment: 'Tank level' })
  })

  it('reports the rows that do not apply, and applies the others', () => {
    const { s } = base()
    const r = applyIoList(s, [
      ['Name', 'Type', 'Card', 'Channel', 'Field device'],
      ['1bad', '', '', '', ''],
      ['Speed', 'WORD', '', '', ''],
      ['Fan', 'BOOL', '-A9', 'DQ0', '-S7'],
      ['', '', '', '', ''],
    ])
    expect(r.problems).toEqual([
      'Row 2: "1bad" is not an IEC identifier. Use letters, digits, and "_", and start with a letter or "_".',
      'Row 3: the type "WORD" is not BOOL, INT, or REAL.',
      'Row 4: there is no card -A9.',
      'Row 4: there is no device -S7.',
    ])
    expect(r.schematic.signals.map((g) => g.name)).toEqual(['Start', 'Spare', 'Fan'])
  })

  it('refuses a list with no Name column', () => {
    const { s } = base()
    expect(applyIoList(s, [['Signal', 'Type']]).problems).toEqual(['The list has no "Name" column.'])
  })
})
