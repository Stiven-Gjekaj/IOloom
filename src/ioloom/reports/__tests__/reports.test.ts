import { exchangeFixture } from '../../exchange/test-fixture'
import { setDesignation } from '../../model/ops'
import type { Schematic } from '../../model/schematic'
import { addSignal, linkChannel, linkFieldDevice } from '../../model/signals'
import { buildReport, cableList, ioCrossReference, partsList, reportTable, terminalPlan, wireList } from '../reports'

/** The fixture: -A1 and -S1 on sheet 1 with wire 12; -X1 and -P1 on sheet 2. */
const fixture = (): Schematic => exchangeFixture()

const placementOf = (s: Schematic, designation: string) => {
  const device = s.devices.find((d) => d.designation === designation)!
  return s.sheets.flatMap((sh) => sh.placements).find((p) => p.deviceId === device.id)!
}

describe('partsList', () => {
  it('lists each device with its description, symbol, library, count, and places, by designation', () => {
    const r = partsList(fixture())
    expect(r.columns).toEqual(['Designation', 'Description', 'Symbol', 'Library', 'Symbols', 'Places'])
    expect(r.rows.map((x) => x[0])).toEqual(['-A1', '-P1', '-S1', '-X1'])
    expect(r.rows[2]).toEqual([
      '-S1',
      'Start & stop <main>',
      'Push button',
      'user/test/button.elmt',
      '1',
      expect.stringMatching(/^1\.\d+$/),
    ])
  })

  it('sorts the numbers of the designations as a person reads them', () => {
    let s = fixture()
    s = setDesignation(s, placementOf(s, '-P1').id, '-S10')
    s = setDesignation(s, placementOf(s, '-X1').id, '-S2')
    expect(partsList(s).rows.map((x) => x[0])).toEqual(['-A1', '-S1', '-S2', '-S10'])
  })
})

describe('wireList', () => {
  it('lists each wire with its number, its two ends by terminal name, and its sheet', () => {
    const r = wireList(fixture())
    expect(r.rows).toEqual([
      ['1', '-X1:2', '-P1:1', '2', expect.stringMatching(/^2\.\d+$/)],
      ['12', '-S1:2', '-A1:DI0', '1', expect.stringMatching(/^1\.\d+$/)],
    ])
  })
})

describe('terminalPlan and cableList', () => {
  it('lists each terminal of a terminal strip -X with its wire and what the wire joins', () => {
    const r = terminalPlan(fixture())
    expect(r.rows.map((x) => x.slice(0, 4))).toEqual([
      ['-X1', '1', '', ''],
      ['-X1', '2', '1', '-P1:1'],
    ])
  })

  it('lists each core of a cable -W, with the description of the cable', () => {
    let s = fixture()
    s = setDesignation(s, placementOf(s, '-X1').id, '-W1')
    s = { ...s, devices: s.devices.map((d) => (d.designation === '-W1' ? { ...d, description: '2 x 1.5 mm2' } : d)) }
    expect(cableList(s).rows.map((x) => x.slice(0, 5))).toEqual([
      ['-W1', '2 x 1.5 mm2', '1', '', ''],
      ['-W1', '2 x 1.5 mm2', '2', '1', '-P1:1'],
    ])
    expect(terminalPlan(s).rows).toEqual([])
  })
})

describe('ioCrossReference', () => {
  it('lists each signal with its address, card channel, field device, and the places of the device', () => {
    let s = fixture()
    const added = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: 'Start push button' })
    s = linkChannel(added.schematic, added.signalId, {
      deviceId: placementOf(added.schematic, '-A1').deviceId,
      terminal: 'DI0',
    })
    s = linkFieldDevice(s, added.signalId, placementOf(s, '-S1').deviceId)
    const r = ioCrossReference(s, () => '%IX0.0')
    expect(r.rows).toEqual([
      ['Start', 'I', 'BOOL', '%IX0.0', '-A1 DI0', '-S1', expect.stringMatching(/^1\.\d+$/), 'Start push button'],
    ])
  })
})

describe('buildReport and reportTable', () => {
  it('builds each kind, and gives the column names as the first row of the table', () => {
    for (const kind of ['parts', 'terminals', 'wires', 'cables', 'io'] as const) {
      const r = buildReport(kind, fixture(), () => '')
      expect(r.kind).toBe(kind)
      expect(reportTable(r)[0]).toEqual(r.columns)
    }
  })
})
