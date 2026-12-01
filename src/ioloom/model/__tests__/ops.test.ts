import {
  addSheet,
  addWire,
  alignPlacements,
  copyItems,
  deleteItems,
  deleteSheet,
  findDevices,
  ids,
  movePlacements,
  pasteClip,
  placeSymbol,
  rotatePlacements,
  setDescription,
  setDesignation,
  setTitleBlock,
  setWireNumber,
} from '../ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../schematic'

let counter = 0
beforeEach(() => {
  counter = 0
  ids.next = () => `id${++counter}`
})

const sym = (id: string): SymbolCopy => ({
  id,
  source: { library: `qet/${id}.elmt`, uuid: `{${id}}` },
  xml: '<definition/>',
})

// A sheet with a coil -K1 and a push button -S1.
function base(): { s: Schematic; sheet: string; coil: string; button: string } {
  const a = addSheet(emptySchematic(), { title: 'Control', project: 'Line 1' })
  const b = placeSymbol(a.schematic, a.sheetId, sym('coil'), { x: 100, y: 100 }, 'Coil')
  const c = placeSymbol(b.schematic, a.sheetId, sym('button'), { x: 200, y: 140 }, 'Push button')
  return { s: c.schematic, sheet: a.sheetId, coil: b.placementId, button: c.placementId }
}
const placements = (s: Schematic) => s.sheets.flatMap((sh) => sh.placements)
const designationOf = (s: Schematic, placementId: string) =>
  s.devices.find((d) => d.id === placements(s).find((p) => p.id === placementId)?.deviceId)?.designation

describe('the schematic operations', () => {
  it('places symbols with designations from their names, and keeps a copy of each symbol', () => {
    const { s, coil, button } = base()
    expect(designationOf(s, coil)).toBe('-K1')
    expect(designationOf(s, button)).toBe('-S1')
    expect(Object.keys(s.symbols).sort()).toEqual(['button', 'coil'])
  })

  it('does not change the old schematic', () => {
    const { s, sheet, coil } = base()
    const before = JSON.stringify(s)
    movePlacements(s, sheet, [coil], 10, 0)
    rotatePlacements(s, sheet, [coil])
    deleteItems(s, sheet, [coil], [])
    expect(JSON.stringify(s)).toBe(before)
  })

  it('moves and turns placements, and moves the bends of a wire inside the move', () => {
    const { s, sheet, coil, button } = base()
    const w = addWire(s, sheet, { placementId: coil, terminalId: 'a' }, { placementId: button, terminalId: 'b' }, [
      { x: 150, y: 100 },
    ])
    const moved = movePlacements(w!.schematic, sheet, [coil, button], 20, -10)
    expect(placements(moved).map((p) => [p.x, p.y])).toEqual([
      [120, 90],
      [220, 130],
    ])
    expect(moved.sheets[0].wires[0].bends).toEqual([{ x: 170, y: 90 }])
    // A move of one end keeps the bends.
    expect(movePlacements(w!.schematic, sheet, [coil], 20, 0).sheets[0].wires[0].bends).toEqual([{ x: 150, y: 100 }])
    let r = s
    for (let i = 0; i < 4; i++) r = rotatePlacements(r, sheet, [coil])
    expect(placements(r)[0].rotation).toBe(0)
    expect(placements(rotatePlacements(s, sheet, [coil]))[0].rotation).toBe(90)
  })

  it('refuses a wire to itself and a second wire between the same terminals', () => {
    const { s, sheet, coil, button } = base()
    const a = { placementId: coil, terminalId: 'a' }
    const b = { placementId: button, terminalId: 'b' }
    expect(addWire(s, sheet, a, a)).toBeNull()
    const w = addWire(s, sheet, a, b)!
    expect(addWire(w.schematic, sheet, b, a)).toBeNull()
    expect(() => addWire(s, sheet, a, { placementId: 'none', terminalId: 'x' })).toThrow('no placement none')
  })

  it('deletes a placement with its wires and its device', () => {
    const { s, sheet, coil, button } = base()
    const w = addWire(s, sheet, { placementId: coil, terminalId: 'a' }, { placementId: button, terminalId: 'b' })!
    const d = deleteItems(w.schematic, sheet, [coil], [])
    expect(placements(d).map((p) => p.id)).toEqual([button])
    expect(d.sheets[0].wires).toEqual([])
    expect(d.devices.map((x) => x.designation)).toEqual(['-S1'])
  })

  it('removes the links of a signal to a device that it deletes, and keeps the signal', () => {
    const { s, sheet, coil, button } = base()
    const coilDevice = placements(s).find((p) => p.id === coil)!.deviceId
    const buttonDevice = placements(s).find((p) => p.id === button)!.deviceId
    const linked: Schematic = {
      ...s,
      signals: [
        {
          id: 'g1',
          name: 'Run',
          dataType: 'BOOL',
          direction: 'Q',
          comment: '',
          channel: { deviceId: buttonDevice, terminal: 'DQ0' },
          fieldDevice: { deviceId: coilDevice },
        },
      ],
    }
    const d = deleteItems(linked, sheet, [coil], [])
    expect(d.signals).toEqual([
      { id: 'g1', name: 'Run', dataType: 'BOOL', direction: 'Q', comment: '', channel: linked.signals[0].channel },
    ])
  })

  it('sets and clears a wire number', () => {
    const { s, sheet, coil, button } = base()
    const w = addWire(s, sheet, { placementId: coil, terminalId: 'a' }, { placementId: button, terminalId: 'b' })!
    const set = setWireNumber(w.schematic, sheet, w.wireId, ' 24V ')
    expect(set.sheets[0].wires[0].wireNumber).toBe('24V')
    expect('wireNumber' in setWireNumber(set, sheet, w.wireId, '').sheets[0].wires[0]).toBe(false)
  })

  it('renames a device, or joins the placement to the device that has the designation', () => {
    const { s, sheet, coil } = base()
    const contact = placeSymbol(s, sheet, sym('contact'), { x: 300, y: 100 }, 'Simple contact')
    expect(designationOf(contact.schematic, contact.placementId)).toBe('-K2')
    // The contact joins -K1: the relay now has a coil and a contact, and -K2 goes.
    const joined = setDesignation(contact.schematic, contact.placementId, '-K1')
    expect(designationOf(joined, contact.placementId)).toBe('-K1')
    expect(joined.devices.map((d) => d.designation).sort()).toEqual(['-K1', '-S1'])
    // A rename of -K1 changes both placements.
    const renamed = setDesignation(joined, coil, '-KM1')
    expect([designationOf(renamed, coil), designationOf(renamed, contact.placementId)]).toEqual(['-KM1', '-KM1'])
    expect(setDesignation(renamed, coil, '  ')).toBe(renamed)
  })

  it('copies and pastes placements, their wires, and new devices', () => {
    const { s, sheet, coil, button } = base()
    const w = addWire(s, sheet, { placementId: coil, terminalId: 'a' }, { placementId: button, terminalId: 'b' }, [
      { x: 150, y: 100 },
    ])!
    const clip = copyItems(w.schematic, sheet, [coil, button])
    const p = pasteClip(w.schematic, sheet, clip, { x: 0, y: 200 })
    const pasted = placements(p.schematic).filter((x) => p.placementIds.includes(x.id))
    expect(pasted.map((x) => [x.x, x.y])).toEqual([
      [100, 300],
      [200, 340],
    ])
    expect(pasted.map((x) => designationOf(p.schematic, x.id))).toEqual(['-K2', '-S2'])
    const newWire = p.schematic.sheets[0].wires[1]
    expect([newWire.from.placementId, newWire.to.placementId]).toEqual(p.placementIds)
    expect(newWire.bends).toEqual([{ x: 150, y: 300 }])
  })

  it('aligns placements', () => {
    const { s, sheet, coil, button } = base()
    expect(placements(alignPlacements(s, sheet, [coil, button], 'left')).map((p) => p.x)).toEqual([100, 100])
    expect(placements(alignPlacements(s, sheet, [coil, button], 'bottom')).map((p) => p.y)).toEqual([140, 140])
    expect(placements(alignPlacements(s, sheet, [coil, button], 'center-x')).map((p) => p.x)).toEqual([150, 150])
    expect(alignPlacements(s, sheet, [coil], 'left')).toBe(s)
  })

  it('finds devices by designation or description', () => {
    const { s, coil } = base()
    expect(findDevices(s, 'k1').map((f) => f.placementId)).toEqual([coil])
    expect(findDevices(s, '')).toEqual([])
  })

  it('adds a sheet with the project fields of the last sheet, and keeps the last sheet on delete', () => {
    const { s, sheet } = base()
    const two = addSheet(setTitleBlock(s, sheet, { drawnBy: 'SG' }))
    expect(two.schematic.sheets[1].titleBlock).toMatchObject({ project: 'Line 1', drawnBy: 'SG', title: '' })
    const one = deleteSheet(two.schematic, sheet)
    expect(one.sheets.map((x) => x.id)).toEqual([two.sheetId])
    expect(one.devices).toEqual([])
    expect(deleteSheet(one, two.sheetId)).toBe(one)
  })

  it('gives the same schematic for an edit that changes nothing, so the history gets no empty step', () => {
    const { s, sheet, coil, button } = base()
    const w = addWire(s, sheet, { placementId: coil, terminalId: 'a' }, { placementId: button, terminalId: 'b' })!
    const t = w.schematic
    expect(setTitleBlock(t, sheet, { title: 'Control' })).toBe(t)
    expect(setWireNumber(t, sheet, w.wireId, '')).toBe(t)
    expect(setDesignation(t, coil, '-K1')).toBe(t)
    const deviceId = t.sheets[0].placements[0].deviceId
    expect(setDescription(t, deviceId, '')).toBe(t)
    expect(setDescription(t, deviceId, 'Main')).not.toBe(t)
  })
})
