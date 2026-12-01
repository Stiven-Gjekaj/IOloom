import { addSheet, ids, placeSymbol } from '../../model/ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../../model/schematic'
import { addSignal, linkFieldDevice } from '../../model/signals'
import { sheetFrame } from '../geometry'
import { devicePlaces, deviceReference, variableReference } from '../xref'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})
const sym: SymbolCopy = { id: 'b', source: { library: 'x', uuid: 'b' }, xml: '<definition/>' }

// Two sheets. The push button -S1 is on sheet 2 in column 4.
function base(): { s: Schematic; device: string } {
  const a = addSheet(emptySchematic())
  const b = addSheet(a.schematic)
  const col4 = sheetFrame().columns[3]
  const c = placeSymbol(b.schematic, b.sheetId, sym, { x: col4.x + 5, y: 200 }, 'Push button')
  const device = c.schematic.sheets[1].placements[0].deviceId
  return { s: c.schematic, device }
}

describe('the cross-references', () => {
  it('gives the sheet and the column of a device', () => {
    const { s, device } = base()
    expect(devicePlaces(s, device)).toEqual([
      { sheet: 2, column: '4', sheetId: s.sheets[1].id, placementId: s.sheets[1].placements[0].id },
    ])
    expect(deviceReference(s, device)).toBe('-S1 /2.4')
    expect(deviceReference(s, 'none')).toBeNull()
  })

  it('gives the reference of a variable through its signal, and ignores the case', () => {
    const { s, device } = base()
    const r = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
    expect(variableReference(r.schematic, 'START')).toBeNull()
    const linked = linkFieldDevice(r.schematic, r.signalId, device)
    expect(variableReference(linked, 'START')).toBe('-S1 /2.4')
    expect(variableReference(linked, 'Stop')).toBeNull()
  })
})
