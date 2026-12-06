import { emptySchematic, type Schematic, type Signal, type Tank } from '../../model/schematic'
import { createSchematicStore } from '../store'
import type { LiveHost, LiveValue, LiveViewState } from '../live'
import {
  addFault,
  clearFaults,
  faultText,
  forgetPlantOnProjectChange,
  plantTick,
  powerCycle,
  plantView,
  removeFault,
  resetLevels,
} from '../plant-run'

const signal = (id: string, name: string, direction: 'I' | 'Q', deviceId: string): Signal => ({
  id,
  name,
  dataType: 'BOOL',
  direction,
  comment: '',
  fieldDevice: { deviceId },
})

// A tank of 100 litres that fills at 10 litres a second through the valve Y1, with a high switch
// S2 at 50 percent.
const tank: Tank = {
  id: 't',
  name: 'Tank',
  capacity: 100,
  initial: 40,
  fillRate: 10,
  drainRate: 5,
  fillDeviceIds: ['Y1'],
  drainDeviceIds: [],
  switches: [{ deviceId: 'S2', at: 50 }],
}
const schematic: Schematic = {
  ...emptySchematic(),
  signals: [signal('g1', 'Fill', 'Q', 'Y1'), signal('g2', 'High', 'I', 'S2')],
  tanks: [tank],
}

const live = (values: Record<string, string>, online = true): LiveViewState => ({
  online,
  values: new Map(Object.entries(values).map(([k, value]) => [k, { value, forced: false } satisfies LiveValue])),
})

let host: LiveHost & { force: jest.Mock; release: jest.Mock }
beforeEach(() => {
  host = { force: jest.fn(async () => null), release: jest.fn(async () => null) }
  clearFaults()
  plantView.setState({ levels: new Map(), time: 0, running: false, forced: new Map(), message: null })
})

describe('the run of the plant', () => {
  it('fills the tank while the PLC drives the valve, and forces the switch when the level reaches it', async () => {
    await plantTick(schematic, live({ FILL: 'FALSE' }), host, 1)
    expect(plantView.getState().levels.get('t')).toBe(40)
    expect(host.force).toHaveBeenLastCalledWith('High', 'FALSE')
    expect(plantView.getState().running).toBe(true)

    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.5)
    expect(plantView.getState().levels.get('t')).toBe(45)
    // The value did not change, so the plant does not force it again.
    expect(host.force).toHaveBeenCalledTimes(1)

    await plantTick(schematic, live({ FILL: '1' }), host, 1)
    expect(plantView.getState().levels.get('t')).toBe(55)
    expect(host.force).toHaveBeenLastCalledWith('High', 'TRUE')
    expect(plantView.getState().forced).toEqual(new Map([['High', 'TRUE']]))
  })

  it('gives a stuck value, and releases the signal when the plant no longer gives a value', async () => {
    const noSwitch: Schematic = { ...schematic, tanks: [{ ...tank, switches: [] }] }
    const stuck = { kind: 'stuck', signalId: 'g2', value: true } as const
    addFault(stuck)
    await plantTick(noSwitch, live({}), host, 1)
    expect(host.force).toHaveBeenLastCalledWith('High', 'TRUE')
    removeFault(stuck)
    await plantTick(noSwitch, live({}), host, 1)
    expect(host.release).toHaveBeenCalledWith('High')
    expect(plantView.getState().forced.size).toBe(0)
  })

  it('keeps the message of a failed force, and tries again on the next tick', async () => {
    host.force.mockResolvedValueOnce('The debugger does not know High.')
    await plantTick(schematic, live({}), host, 1)
    expect(plantView.getState().message).toBe('The debugger does not know High.')
    await plantTick(schematic, live({}), host, 1)
    expect(host.force).toHaveBeenCalledTimes(2)
    expect(plantView.getState().message).toBeNull()
  })

  it('stops and forgets its forces when the debug session ends, and resets the levels', async () => {
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 1)
    expect(plantView.getState().levels.get('t')).toBe(50)
    resetLevels()
    expect(plantView.getState().levels.size).toBe(0)
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 1)
    await plantTick(schematic, live({}, false), host, 1)
    expect(plantView.getState()).toMatchObject({ running: false, forced: new Map(), levels: new Map() })
  })

  it('takes the water of a demand that the teacher changes while the plant runs', async () => {
    // 2 litres a second for the first 2 seconds, then 6 litres a second.
    const demand = {
      steps: [
        { from: 0, flow: 2 },
        { from: 2, flow: 6 },
      ],
      repeat: 0,
    }
    const withDemand = (d: typeof demand): Schematic => ({ ...schematic, tanks: [{ ...tank, demand: d }] })
    await plantTick(withDemand(demand), live({}), host, 1)
    expect(plantView.getState()).toMatchObject({ time: 1, levels: new Map([['t', 38]]) })
    await plantTick(withDemand(demand), live({}), host, 1)
    await plantTick(withDemand(demand), live({}), host, 1)
    expect(plantView.getState().levels.get('t')).toBe(30)
    // The teacher sets a flow of 1 litre a second. The next step uses it.
    await plantTick(withDemand({ steps: [{ from: 0, flow: 1 }], repeat: 0 }), live({}), host, 1)
    expect(plantView.getState().levels.get('t')).toBe(29)
    resetLevels()
    expect(plantView.getState().time).toBe(0)
  })

  it('describes the faults of an analog signal', () => {
    expect(faultText(schematic, { kind: 'stuck', signalId: 'g2', value: 12.5 })).toBe('High is stuck at 12.5')
    expect(faultText(schematic, { kind: 'range', signalId: 'g2', high: true })).toBe('High is above its range')
    expect(faultText(schematic, { kind: 'range', signalId: 'g2', high: false })).toBe('High is below its range')
  })

  it('forces the feedback of the valve while the PLC drives it', async () => {
    const withFeedback: Schematic = {
      ...schematic,
      signals: [...schematic.signals, signal('g3', 'FillFeedback', 'I', 'K1')],
      tanks: [{ ...tank, feedbacks: [{ deviceId: 'K1', of: 'Y1' }] }],
    }
    await plantTick(withFeedback, live({ FILL: 'TRUE' }), host, 0.1)
    expect(host.force).toHaveBeenCalledWith('FillFeedback', 'TRUE')
    await plantTick(withFeedback, live({ FILL: 'FALSE' }), host, 0.1)
    expect(host.force).toHaveBeenLastCalledWith('FillFeedback', 'FALSE')
  })

  it('forces its values again after a power cycle of the simulator', async () => {
    await plantTick(schematic, live({}), host, 1)
    expect(host.force).toHaveBeenCalledTimes(1)
    await powerCycle(async () => true)
    expect(plantView.getState().forced.size).toBe(0)
    await plantTick(schematic, live({}), host, 1)
    expect(host.force).toHaveBeenCalledTimes(2)
    expect(plantView.getState().levels.get('t')).toBe(40)
  })

  it('forgets the forces of a tick that a power cycle stops', async () => {
    let finish: (v: string | null) => void = () => {}
    host.force.mockImplementationOnce(() => new Promise<string | null>((r) => (finish = r)))
    const tick = plantTick(schematic, live({}), host, 1)
    await powerCycle(async () => true)
    finish(null)
    await tick
    expect(plantView.getState().forced.size).toBe(0)
  })

  it('tells when the simulator does not run', async () => {
    await powerCycle(async () => false)
    expect(plantView.getState().message).toBe(
      'The simulator did no power cycle. It does not run, or the program has Python blocks.',
    )
  })

  it('adds the time of the ticks that came while a slow force ran', async () => {
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.2)
    expect(plantView.getState().levels.get('t')).toBe(42)
    let finish: (v: string | null) => void = () => {}
    host.force.mockImplementationOnce(() => new Promise<string | null>((r) => (finish = r)))
    // The level reaches the switch at 50 %, so the tick forces it. The force is slow.
    const slow = plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.9)
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.2)
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.2)
    finish(null)
    await slow
    expect(plantView.getState().levels.get('t')).toBe(51)
    await plantTick(schematic, live({ FILL: 'TRUE' }), host, 0.1)
    // 0.4 seconds of missed ticks and 0.1 seconds of this tick: 5 litres.
    expect(plantView.getState().levels.get('t')).toBe(56)
    expect(plantView.getState().time).toBeCloseTo(1.6)
  })

  it('forgets the faults and the levels when another project opens', () => {
    const project = createSchematicStore()
    project.getState().open('/projects/1A', {})
    const stop = forgetPlantOnProjectChange(project)
    addFault({ kind: 'tripped', deviceId: 'K1' })
    plantView.setState({ levels: new Map([['t', 70]]), time: 12 })

    project.getState().open('/projects/1A', {})
    expect(plantView.getState().faults).toHaveLength(1)

    project.getState().open('/projects/1B', {})
    expect(plantView.getState().faults).toEqual([])
    expect(plantView.getState().levels.size).toBe(0)
    expect(plantView.getState().time).toBe(0)

    addFault({ kind: 'tripped', deviceId: 'K1' })
    project.getState().close()
    expect(plantView.getState().faults).toEqual([])
    stop()
  })
})
