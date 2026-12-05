// Used only by the tests of the exchange formats.
// A small schematic for the exchange tests: a digital input card -A1 and a push button -S1 on
// sheet 1, joined by wire 12; a terminal block -X1 and a turned lamp -P1 on sheet 2.
import { IO_CARDS, ioCardXml } from '../library/io-cards'
import { addSheet, addWire, ids, placeSymbol, setDescription, setTitleBlock, setWireNumber } from '../model/ops'
import { emptySchematic, type Schematic, type SymbolCopy } from '../model/schematic'
import { symbolOf } from '../schematic/geometry'

const twoTerminals = (id: string, name: string, extra = ''): SymbolCopy => ({
  id,
  source: { library: `user/test/${id}.elmt`, uuid: `{${id}}` },
  xml:
    `<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><uuid uuid="{${id}}"/>` +
    `<names><name lang="en">${name}</name></names><description>` +
    '<line x1="0" y1="-20" x2="0" y2="20" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    extra +
    `<terminal x="0" y="-20" orientation="n" name="1" uuid="{${id}-t1}"/>` +
    `<terminal x="0" y="20" orientation="s" name="2" uuid="{${id}-t2}"/>` +
    '</description></definition>',
})

export const button = twoTerminals('button', 'Push button')
export const terminalBlock = twoTerminals('terminal', 'Terminal')
export const lamp = twoTerminals(
  'lamp',
  'Lamp',
  '<circle x="-8" y="-8" diameter="16" style="line-style:normal;line-weight:normal;filling:none;color:black"/>',
)

export const di8: SymbolCopy = (() => {
  const c = IO_CARDS.find((x) => x.key === 'digital-input-8')!
  return { id: 'di8', source: { library: `ioloom/PLC cards/${c.key}.elmt`, uuid: c.key }, xml: ioCardXml(c) }
})()

/** The schematic, and the IDs that the tests need. */
export function exchangeFixture(): Schematic {
  let n = 0
  ids.next = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const one = addSheet(emptySchematic(), { title: 'Inputs' })
  let s = setTitleBlock(one.schematic, one.sheetId, {
    project: 'Mixer',
    drawnBy: 'A. Teacher',
    date: '2026-12-05',
    revision: 'B',
  })
  const card = placeSymbol(s, one.sheetId, di8, { x: 300, y: 300 }, 'Digital input card')
  const pb = placeSymbol(card.schematic, one.sheetId, button, { x: 600, y: 300 }, 'Push button')
  s = pb.schematic
  const pbDevice = s.sheets[0].placements.find((p) => p.id === pb.placementId)!.deviceId
  s = setDescription(s, pbDevice, 'Start & stop <main>')
  const di0 = symbolOf(di8).terminals.find((t) => t.name === 'DI0')!
  const wire = addWire(
    s,
    one.sheetId,
    { placementId: pb.placementId, terminalId: '{button-t2}' },
    { placementId: card.placementId, terminalId: di0.id },
  )!
  s = setWireNumber(wire.schematic, one.sheetId, wire.wireId, '12')

  const two = addSheet(s, { title: 'Lamps' })
  const x1 = placeSymbol(two.schematic, two.sheetId, terminalBlock, { x: 300, y: 400 }, 'Terminal')
  const p1 = placeSymbol(x1.schematic, two.sheetId, lamp, { x: 500, y: 400 }, 'Lamp')
  s = p1.schematic
  s = {
    ...s,
    sheets: s.sheets.map((sh) => ({
      ...sh,
      placements: sh.placements.map((p) => (p.id === p1.placementId ? { ...p, rotation: 90 as const } : p)),
    })),
  }
  const w2 = addWire(
    s,
    two.sheetId,
    { placementId: x1.placementId, terminalId: '{terminal-t2}' },
    { placementId: p1.placementId, terminalId: '{lamp-t1}' },
  )!
  return w2.schematic
}
