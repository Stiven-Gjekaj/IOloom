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

/**
 * The exchange schematic with a project around it: two signals with links to the PLC card -A1
 * and to the push button -S1, and a tank that the lamp -P1 fills, with a level switch and a
 * transmitter. The tests of AutomationML need this.
 */
export function projectFixture(): Schematic {
  const s = exchangeFixture()
  const [card, button, , lamp] = s.devices
  return {
    ...s,
    signals: [
      {
        id: 'sig-start',
        name: 'Start',
        dataType: 'BOOL',
        direction: 'I',
        comment: 'Start & stop <main>',
        channel: { deviceId: card.id, terminal: 'DI0' },
        fieldDevice: { deviceId: button.id },
      },
      { id: 'sig-level', name: 'Level', dataType: 'INT', direction: 'I', comment: '' },
      {
        id: 'sig-lamp',
        name: 'Lamp',
        dataType: 'BOOL',
        direction: 'Q',
        comment: 'On',
        fieldDevice: { deviceId: lamp.id },
      },
    ],
    tanks: [
      {
        id: 'tank-1',
        name: 'Mixer tank',
        capacity: 120.5,
        initial: 10,
        fillRate: 2.25,
        drainRate: 0,
        fillDeviceIds: [lamp.id, button.id],
        drainDeviceIds: [],
        switches: [
          { deviceId: button.id, at: 90 },
          { deviceId: card.id, at: 10 },
        ],
        transmitter: { deviceId: card.id, max: 27648 },
      },
      {
        id: 'tank-2',
        name: 'Empty',
        capacity: 1,
        initial: 0,
        fillRate: 0,
        drainRate: 0,
        fillDeviceIds: [],
        drainDeviceIds: [],
        switches: [],
      },
    ],
  }
}

/**
 * The project with a tank of a pump station: two pumps, a demand profile, the feedback of a pump,
 * a flow switch, a low level switch with a normally closed contact, and a transmitter with a live
 * zero.
 */
export function pumpStationFixture(): Schematic {
  const s = projectFixture()
  const [card, button, terminal, lamp] = s.devices
  return {
    ...s,
    tanks: [
      ...s.tanks,
      {
        id: 'tank-pump',
        name: 'Wet well',
        capacity: 5000,
        initial: 1200.5,
        fillRate: 12.5,
        drainRate: 8,
        fillDeviceIds: [lamp.id],
        drainDeviceIds: [button.id, terminal.id],
        demand: {
          steps: [
            { from: 0, flow: 2 },
            { from: 60, flow: 7.5 },
          ],
          repeat: 120,
        },
        switches: [
          { deviceId: card.id, at: 20, below: true, contact: 'NC' },
          { deviceId: terminal.id, at: 95, contact: 'NO' },
          { deviceId: lamp.id, at: 50 },
        ],
        feedbacks: [
          { deviceId: card.id, of: button.id },
          { deviceId: lamp.id, of: terminal.id },
        ],
        flowSwitchIds: [terminal.id],
        transmitter: { deviceId: card.id, min: 5530, max: 27648 },
      },
    ],
  }
}
