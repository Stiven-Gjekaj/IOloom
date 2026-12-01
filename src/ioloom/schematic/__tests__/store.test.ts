import { ids } from '../../model/ops'
import { ROOT_FILE, type SymbolCopy } from '../../model/schematic'
import { createSchematicStore, PASTE_OFFSET } from '../store'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

const copy: SymbolCopy = { id: 'coil', source: { library: 'qet/coil.elmt', uuid: '{c}' }, xml: '<definition/>' }

// A store with an open project and one sheet.
function opened() {
  const store = createSchematicStore()
  store.getState().open('/p', {})
  store.getState().ensureSheet()
  return store
}
const s = (store: ReturnType<typeof opened>) => store.getState()
const sheet = (store: ReturnType<typeof opened>) => s(store).history.present.sheets[s(store).sheetIndex]

describe('the schematic editor store', () => {
  it('adds a first sheet that is not an unsaved change', () => {
    const store = opened()
    expect(s(store).history.present.sheets).toHaveLength(1)
    expect(s(store).isDirty()).toBe(false)
  })

  it('places a symbol, selects it, and marks the schematic as changed until a save', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    expect(s(store).tool).toBe('place')
    s(store).placeAt({ x: 100, y: 100 })
    expect(sheet(store).placements).toHaveLength(1)
    expect(s(store).selection.placements).toEqual([sheet(store).placements[0].id])
    expect(s(store).tool).toBe('select')
    expect(s(store).isDirty()).toBe(true)
    const written = s(store).history.present
    expect(Object.keys(s(store).files())).toContain(ROOT_FILE)
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 200, y: 100 })
    s(store).markSaved(written)
    // An edit after the files were taken stays unsaved.
    expect(s(store).isDirty()).toBe(true)
    s(store).markSaved(s(store).history.present)
    expect(s(store).isDirty()).toBe(false)
  })

  it('undoes and redoes a step', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 100, y: 100 })
    s(store).undo()
    expect(sheet(store).placements).toHaveLength(0)
    expect(s(store).isDirty()).toBe(false)
    s(store).redo()
    expect(sheet(store).placements).toHaveLength(1)
  })

  it('draws a wire from one terminal through bends to another', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 100, y: 100 })
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 200, y: 100 })
    const [a, b] = sheet(store).placements.map((p) => p.id)
    s(store).setTool('wire')
    s(store).wireTerminal({ placementId: a, terminalId: 't' })
    s(store).wireBend({ x: 150, y: 150 })
    s(store).wireTerminal({ placementId: b, terminalId: 't' })
    expect(sheet(store).wires).toEqual([
      expect.objectContaining({
        from: { placementId: a, terminalId: 't' },
        to: { placementId: b, terminalId: 't' },
        bends: [{ x: 150, y: 150 }],
      }),
    ])
    expect(s(store).wireStart).toBeNull()
  })

  it('cancels a wire, then the tool', () => {
    const store = opened()
    s(store).setTool('wire')
    s(store).wireTerminal({ placementId: 'x', terminalId: 't' })
    s(store).cancel()
    expect([s(store).tool, s(store).wireStart]).toEqual(['wire', null])
    s(store).cancel()
    expect(s(store).tool).toBe('select')
  })

  it('copies and pastes the selection, each paste one step further', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 100, y: 100 })
    s(store).copySelection()
    s(store).paste()
    s(store).paste()
    expect(sheet(store).placements.map((p) => [p.x, p.y])).toEqual([
      [100, 100],
      [100 + PASTE_OFFSET.x, 100 + PASTE_OFFSET.y],
      [100 + 2 * PASTE_OFFSET.x, 100 + 2 * PASTE_OFFSET.y],
    ])
    const designations = s(store).history.present.devices.map((d) => d.designation)
    expect(designations).toEqual(['-K1', '-K2', '-K3'])
  })

  it('moves, turns, and deletes the selection', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 100, y: 100 })
    s(store).moveSelection(10, 20)
    s(store).rotateSelection()
    expect(sheet(store).placements[0]).toMatchObject({ x: 110, y: 120, rotation: 90 })
    s(store).deleteSelection()
    expect(sheet(store).placements).toEqual([])
  })

  it('adds and deletes sheets, and keeps the sheet on screen valid', () => {
    const store = opened()
    s(store).addSheet()
    expect(s(store).sheetIndex).toBe(1)
    s(store).deleteSheet()
    expect(s(store).history.present.sheets).toHaveLength(1)
    expect(s(store).sheetIndex).toBe(0)
    s(store).setSheet(5)
    expect(s(store).sheetIndex).toBe(0)
  })

  it('opens a schematic that is not valid as an empty one with a message', () => {
    const store = createSchematicStore()
    store.getState().open('/p', { [ROOT_FILE]: '{' })
    expect(store.getState().message).toContain('ioloom/ioloom.json')
    expect(store.getState().history.present.sheets).toEqual([])
  })

  it('shows a device on its sheet from the signal page, with a new focus each time', () => {
    const store = opened()
    s(store).startPlacing({ symbol: copy, englishName: 'Coil' })
    s(store).placeAt({ x: 100, y: 100 })
    s(store).addSheet()
    s(store).setPage('signals')
    const placement = s(store).history.present.sheets[0].placements[0]
    s(store).showDevice(placement.deviceId)
    expect(s(store).page).toBe('sheets')
    expect(s(store).sheetIndex).toBe(0)
    expect(s(store).selection.placements).toEqual([placement.id])
    expect(s(store).focus).toEqual({ placementId: placement.id, seq: 1 })
    s(store).showDevice(placement.deviceId)
    expect(s(store).focus?.seq).toBe(2)
    s(store).showDevice('none')
    expect(s(store).focus?.seq).toBe(2)
  })
})
