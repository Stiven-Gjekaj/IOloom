import { IO_CARDS, ioCardXml } from '../../library/io-cards'
import { addSheet, addWire, ids, placeSymbol } from '../ops'
import {
  addFault,
  cutSignals,
  demandFlow,
  deviceDriven,
  type Fault,
  levelPercent,
  newTank,
  plantInputs,
  removeFault,
  runningDevices,
  stepTank,
  switchContact,
  transmitterRaw,
} from '../plant'
import { emptySchematic, type Schematic, type SymbolCopy, type Tank } from '../schematic'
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

// A card -A1 and two level switches -S1 and -S2. The signal Low links DI0 and -S1. The signal
// High links DI1 and -S2. The tests add the wires, the valve, and the tank.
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
  const start = addSignal(s, { name: 'Low', dataType: 'BOOL', direction: 'I', comment: '' })
  s = linkFieldDevice(
    linkChannel(start.schematic, start.signalId, { deviceId: dev(b.placementId), terminal: 'DI0' }),
    start.signalId,
    dev(c.placementId),
  )
  const stop = addSignal(s, { name: 'High', dataType: 'BOOL', direction: 'I', comment: '' })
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

// The wires of both switches, the valve -Y1 with the output signal Fill, and the tank.
function plant(): { s: Schematic; w1: string; w2: string; y1: string; tank: Tank } {
  const b = base()
  const a = addWire(
    b.s,
    b.sheet,
    { placementId: b.p1, terminalId: '{start-2}' },
    { placementId: b.pa, terminalId: terminalOf('DI0') },
  )!
  const c = addWire(
    a.schematic,
    b.sheet,
    { placementId: b.p2, terminalId: '{stop-2}' },
    { placementId: b.pa, terminalId: terminalOf('DI1') },
  )!
  const v = placeSymbol(c.schematic, b.sheet, contact('valve', 'NO'), { x: 200, y: 300 }, 'Valve')
  const y1 = v.schematic.sheets[0].placements.find((p) => p.id === v.placementId)!.deviceId
  const fill = addSignal(v.schematic, { name: 'Fill', dataType: 'BOOL', direction: 'Q', comment: '' })
  const level = addSignal(linkFieldDevice(fill.schematic, fill.signalId, y1), {
    name: 'Level',
    dataType: 'INT',
    direction: 'I',
    comment: '',
  })
  const tank: Tank = {
    ...newTank('Tank'),
    capacity: 1000,
    initial: 0,
    fillRate: 100,
    drainRate: 50,
    fillDeviceIds: [y1],
    switches: [
      { deviceId: b.s1, at: 20 },
      { deviceId: b.s2, at: 80 },
    ],
    transmitter: { deviceId: y1, max: 27648 },
  }
  const s = linkFieldDevice(level.schematic, level.signalId, y1)
  return { s: { ...s, tanks: [tank] }, w1: a.wireId, w2: c.wireId, y1, tank }
}

const signalId = (s: Schematic, name: string) => s.signals.find((g) => g.name === name)!.id

describe('the tank', () => {
  it('fills, drains, and stays between empty and full', () => {
    const t = { ...newTank('T'), capacity: 100, fillRate: 10, drainRate: 4 }
    expect(stepTank(t, 50, 1, 0, 0.5)).toBe(55)
    expect(stepTank(t, 50, 1, 1, 1)).toBe(56)
    expect(stepTank(t, 50, 0, 1, 1)).toBe(46)
    expect(stepTank(t, 98, 1, 0, 1)).toBe(100)
    expect(stepTank(t, 2, 0, 1, 1)).toBe(0)
    // Two pumps that run give two times the flow of one pump.
    expect(stepTank(t, 50, 2, 1, 1)).toBe(66)
    expect(levelPercent(t, 25)).toBe(25)
  })

  it('gives the values of the switches and the transmitter to the input signals', () => {
    const { s, tank } = plant()
    expect([...plantInputs(s, new Map([[tank.id, 500]]), [])]).toEqual([
      ['Low', 'TRUE'],
      ['High', 'FALSE'],
      ['Level', '13824'],
    ])
    expect(plantInputs(s, new Map([[tank.id, 800]]), []).get('High')).toBe('TRUE')
    // With no level yet, the tank is at its initial level.
    expect(plantInputs(s, new Map(), []).get('Low')).toBe('FALSE')
  })
})

describe('the level switches', () => {
  it('operates at or above its level, or below it, and gives the value of its contact', () => {
    const high = { deviceId: 'd', at: 80 }
    expect([switchContact(high, 79), switchContact(high, 80)]).toEqual([false, true])
    const lsl = { deviceId: 'd', at: 20, below: true }
    expect([switchContact(lsl, 19), switchContact(lsl, 20)]).toEqual([true, false])
    const nc = { deviceId: 'd', at: 80, contact: 'NC' } as const
    expect([switchContact(nc, 79), switchContact(nc, 80)]).toEqual([true, false])
    const lslNc = { deviceId: 'd', at: 20, below: true, contact: 'NC' } as const
    expect([switchContact(lslNc, 19), switchContact(lslNc, 20)]).toEqual([false, true])
  })

  it('gives the value of a low level switch to its input signal', () => {
    const { s, tank } = plant()
    const lsl: Schematic = {
      ...s,
      tanks: [{ ...tank, switches: [{ ...tank.switches[0], below: true }, tank.switches[1]] }],
    }
    expect(plantInputs(lsl, new Map([[tank.id, 100]]), []).get('Low')).toBe('TRUE')
    expect(plantInputs(lsl, new Map([[tank.id, 500]]), []).get('Low')).toBe('FALSE')
  })
})

describe('the transmitter', () => {
  it('gives its raw value between the value at 0 % and the value at 100 %', () => {
    expect(transmitterRaw({ deviceId: 'd', max: 1000 }, 25)).toBe(250)
    // 4 mA to 20 mA, as a module gives them in 0 to 27648.
    const live = { deviceId: 'd', min: 5530, max: 27648 }
    expect(transmitterRaw(live, 0)).toBe(5530)
    expect(transmitterRaw(live, 50)).toBe(16589)
    expect(transmitterRaw(live, 100)).toBe(27648)
  })

  it('reads below the live zero when its wire is broken, and not as an empty tank', () => {
    const { s, tank } = plant()
    const live: Schematic = {
      ...s,
      tanks: [{ ...tank, transmitter: { deviceId: tank.transmitter!.deviceId, min: 5530, max: 27648 } }],
    }
    expect(plantInputs(live, new Map([[tank.id, 0]]), []).get('Level')).toBe('5530')
    const tripped: Fault[] = [{ kind: 'tripped', deviceId: tank.transmitter!.deviceId }]
    expect(Number(plantInputs(live, new Map([[tank.id, 0]]), tripped).get('Level'))).toBeLessThan(5530)
  })
})

describe('the faults of an analog signal', () => {
  it('gives the stuck value of a transmitter', () => {
    const { s, tank } = plant()
    const stuck: Fault = { kind: 'stuck', signalId: signalId(s, 'Level'), value: 1234.6 }
    expect(plantInputs(s, new Map([[tank.id, 500]]), [stuck]).get('Level')).toBe('1235')
    // A BOOL value does not go into an INT signal, and a number does not go into a BOOL signal.
    const wrong: Fault[] = [
      { kind: 'stuck', signalId: signalId(s, 'Level'), value: true },
      { kind: 'stuck', signalId: signalId(s, 'High'), value: 1 },
    ]
    expect(plantInputs(s, new Map([[tank.id, 500]]), wrong).get('Level')).toBe('13824')
    expect(plantInputs(s, new Map([[tank.id, 500]]), wrong).get('High')).toBe('FALSE')
  })

  it('gives a value above or below the range of a transmitter', () => {
    const { s, tank } = plant()
    const live: Schematic = {
      ...s,
      tanks: [{ ...tank, transmitter: { deviceId: tank.transmitter!.deviceId, min: 5530, max: 27648 } }],
    }
    const level = (f: Fault) => Number(plantInputs(live, new Map([[tank.id, 500]]), [f]).get('Level'))
    expect(level({ kind: 'range', signalId: signalId(s, 'Level'), high: true })).toBeGreaterThan(27648)
    const low = level({ kind: 'range', signalId: signalId(s, 'Level'), high: false })
    expect(low).toBeLessThan(5530)
    expect(low).toBeGreaterThan(0)
  })

  it('keeps one value fault for each signal', () => {
    const stuck: Fault = { kind: 'stuck', signalId: 'g', value: 5 }
    const range: Fault = { kind: 'range', signalId: 'g', high: true }
    expect(addFault([stuck], range)).toEqual([range])
  })
})

describe('the demand', () => {
  const d = {
    steps: [
      { from: 10, flow: 5 },
      { from: 0, flow: 2 },
      { from: 30, flow: 0 },
    ],
    repeat: 0,
  }

  it('gives the flow of the last step that started', () => {
    expect(demandFlow(undefined, 5)).toBe(0)
    expect(demandFlow({ steps: [{ from: 5, flow: 3 }], repeat: 0 }, 4)).toBe(0)
    expect(demandFlow(d, 0)).toBe(2)
    expect(demandFlow(d, 9.9)).toBe(2)
    expect(demandFlow(d, 10)).toBe(5)
    expect(demandFlow(d, 45)).toBe(0)
  })

  it('starts the profile again after the repeat time', () => {
    expect(demandFlow({ ...d, repeat: 20 }, 25)).toBe(2)
    expect(demandFlow({ ...d, repeat: 20 }, 35)).toBe(5)
  })

  it('takes the water of the demand from the tank', () => {
    const t = { ...newTank('T'), capacity: 100, fillRate: 10, drainRate: 4 }
    expect(stepTank(t, 50, 1, 0, 1, 3)).toBe(57)
    expect(stepTank(t, 2, 0, 0, 1, 3)).toBe(0)
  })
})

describe('the devices of a tank', () => {
  // The pumps P1 and P2 fill the tank, and the valve V1 empties it.
  const out = (name: string, deviceId: string) =>
    ({ id: name, name, dataType: 'BOOL', direction: 'Q', comment: '', fieldDevice: { deviceId } }) as const
  const s: Schematic = {
    ...emptySchematic(),
    signals: [out('RunP1', 'P1'), out('RunP2', 'P2'), out('OpenV1', 'V1')],
  }
  const t: Tank = { ...newTank('T'), fillDeviceIds: ['P1', 'P2'], drainDeviceIds: ['V1'] }
  const on = (names: string[]) => (name: string) => names.includes(name)

  it('counts each fill device and each drain device that the PLC drives', () => {
    expect(runningDevices(s, t, on([]), [])).toEqual({ fills: 0, drains: 0 })
    expect(runningDevices(s, t, on(['RunP2']), [])).toEqual({ fills: 1, drains: 0 })
    expect(runningDevices(s, t, on(['RunP1', 'RunP2', 'OpenV1']), [])).toEqual({ fills: 2, drains: 1 })
  })

  it('does not count a tripped pump', () => {
    const tripped: Fault[] = [{ kind: 'tripped', deviceId: 'P1' }]
    expect(runningDevices(s, t, on(['RunP1', 'RunP2']), tripped)).toEqual({ fills: 1, drains: 0 })
  })
})

describe('the feedback signals', () => {
  // The pumps P1 and P2 fill the tank. The auxiliary contact K1 gives the feedback of P1, and the
  // flow switch FS gives TRUE while a pump runs.
  const sig = (name: string, direction: 'I' | 'Q', deviceId: string) =>
    ({ id: name, name, dataType: 'BOOL', direction, comment: '', fieldDevice: { deviceId } }) as const
  const t: Tank = {
    ...newTank('T'),
    fillDeviceIds: ['P1', 'P2'],
    feedbacks: [{ deviceId: 'K1', of: 'P1' }],
    flowSwitchIds: ['FS'],
  }
  const s: Schematic = {
    ...emptySchematic(),
    signals: [sig('RunP1', 'Q', 'P1'), sig('RunP2', 'Q', 'P2'), sig('FbP1', 'I', 'K1'), sig('FlowOk', 'I', 'FS')],
    tanks: [t],
  }
  const inputs = (on: string[], faults: Fault[] = []) => plantInputs(s, new Map(), faults, (name) => on.includes(name))

  it('gives TRUE while the plant runs the device, and FALSE while it does not', () => {
    expect(inputs([]).get('FbP1')).toBe('FALSE')
    expect(inputs(['RunP1']).get('FbP1')).toBe('TRUE')
    expect(inputs(['RunP2']).get('FbP1')).toBe('FALSE')
  })

  it('gives the flow of a flow switch while a fill device runs', () => {
    expect(inputs([]).get('FlowOk')).toBe('FALSE')
    expect(inputs(['RunP2']).get('FlowOk')).toBe('TRUE')
  })

  it('gives no feedback and no flow for a tripped pump', () => {
    const tripped: Fault[] = [{ kind: 'tripped', deviceId: 'P1' }]
    expect(inputs(['RunP1'], tripped).get('FbP1')).toBe('FALSE')
    expect(inputs(['RunP1'], tripped).get('FlowOk')).toBe('FALSE')
    expect(inputs(['RunP1', 'RunP2'], tripped).get('FlowOk')).toBe('TRUE')
  })
})

describe('the faults', () => {
  it('keeps one fault for each thing', () => {
    const a: Fault = { kind: 'stuck', signalId: 'g', value: true }
    const b: Fault = { kind: 'stuck', signalId: 'g', value: false }
    expect(addFault(addFault([], a), b)).toEqual([b])
    expect(removeFault([a, { kind: 'tripped', deviceId: 'd' }], b)).toEqual([{ kind: 'tripped', deviceId: 'd' }])
  })

  it('cuts the signal of a broken wire, and only that signal', () => {
    const { s, w2, tank } = plant()
    const faults: Fault[] = [{ kind: 'broken-wire', wireId: w2 }]
    expect([...cutSignals(s, faults)]).toEqual([signalId(s, 'High')])
    // The tank is full, but the program sees FALSE for the switch of the broken wire.
    const inputs = plantInputs(s, new Map([[tank.id, 900]]), faults)
    expect(inputs.get('High')).toBe('FALSE')
    expect(inputs.get('Low')).toBe('TRUE')
    expect(cutSignals(s, [])).toEqual(new Set())
  })

  it('gives the stuck value of a sensor, and FALSE or 0 for a tripped device', () => {
    const { s, y1, tank } = plant()
    const stuck: Fault = { kind: 'stuck', signalId: signalId(s, 'High'), value: true }
    expect(plantInputs(s, new Map([[tank.id, 0]]), [stuck]).get('High')).toBe('TRUE')
    const tripped: Fault = { kind: 'tripped', deviceId: y1 }
    expect(plantInputs(s, new Map([[tank.id, 500]]), [tripped]).get('Level')).toBe('0')
  })

  it('drives a device when its output signal is TRUE, and not when it is tripped', () => {
    const { s, y1 } = plant()
    const on = (name: string) => name === 'Fill'
    expect(deviceDriven(s, y1, on, [])).toBe(true)
    expect(deviceDriven(s, y1, () => false, [])).toBe(false)
    expect(deviceDriven(s, y1, on, [{ kind: 'tripped', deviceId: y1 }])).toBe(false)
  })
})
