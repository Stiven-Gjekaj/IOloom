import type { FmuSetup } from '../../model/fmu'
import { emptySchematic, type Schematic, type Signal } from '../../model/schematic'
import { fmuTick, fmuView, resetFmus } from '../fmu-run'
import type { FmuNativeHost } from '../host'
import type { LiveHost, LiveValue, LiveViewState } from '../live'

const signal = (id: string, name: string, dataType: Signal['dataType'], direction: 'I' | 'Q'): Signal => ({
  id,
  name,
  dataType,
  direction,
  comment: '',
})

// The Feedthrough FMU of the Reference FMUs: each output gives its input.
const feedthrough: FmuSetup = {
  id: 'f',
  fileName: 'Feedthrough.fmu',
  modelName: 'Feedthrough',
  fmiVersion: '2.0',
  modelIdentifier: 'Feedthrough',
  token: '{37B954F1-CC86-4D8F-B97F-C7C36F6670D2}',
  interfaces: ['CoSimulation'],
  platforms: [],
  hasSources: true,
  variables: [
    { name: 'Float64_continuous_input', valueReference: 7, causality: 'input', type: 'Real', kind: 'real', start: '0' },
    { name: 'Float64_continuous_output', valueReference: 8, causality: 'output', type: 'Real', kind: 'real' },
    { name: 'Boolean_input', valueReference: 27, causality: 'input', type: 'Boolean', kind: 'boolean', start: 'false' },
    { name: 'Boolean_output', valueReference: 28, causality: 'output', type: 'Boolean', kind: 'boolean' },
  ],
  links: [
    { variable: 'Float64_continuous_input', signalId: 'speed' },
    { variable: 'Float64_continuous_output', signalId: 'echo' },
    { variable: 'Boolean_input', signalId: 'run' },
    { variable: 'Boolean_output', signalId: 'running' },
  ],
}

const schematic = (fmus: FmuSetup[]): Schematic => ({
  ...emptySchematic(),
  signals: [
    signal('speed', 'Speed', 'REAL', 'Q'),
    signal('echo', 'Echo', 'INT', 'I'),
    signal('run', 'Run', 'BOOL', 'Q'),
    signal('running', 'Running', 'BOOL', 'I'),
  ],
  fmus,
})

const live = (values: Record<string, string>, online = true): LiveViewState => ({
  online,
  values: new Map(Object.entries(values).map(([k, value]) => [k, { value, forced: false } satisfies LiveValue])),
})

let host: LiveHost & { force: jest.Mock; release: jest.Mock }
beforeEach(async () => {
  host = { force: jest.fn(async () => null), release: jest.fn(async () => null) }
  await fmuTick(emptySchematic(), live({}, false), host, 0.2)
  resetFmus()
  host.force.mockClear()
  host.release.mockClear()
})

describe('fmuTick', () => {
  it('gives the PLC outputs to the FMU inputs, and forces the PLC inputs with the FMU outputs', async () => {
    await fmuTick(schematic([feedthrough]), live({ SPEED: '2.6', RUN: 'TRUE' }), host, 0.2)
    expect(host.force.mock.calls).toEqual([
      ['Echo', '3'],
      ['Running', 'TRUE'],
    ])
    expect(fmuView.getState()).toMatchObject({ running: true, message: null })
    expect(fmuView.getState().values.get('f')?.get('Float64_continuous_output')).toBe(2.6)
    expect(fmuView.getState().times.get('f')).toBeCloseTo(0.2, 12)
  })

  it('forces a PLC input again only when its value changes, and releases it when its link goes', async () => {
    const s = schematic([feedthrough])
    await fmuTick(s, live({ SPEED: '1', RUN: 'FALSE' }), host, 0.2)
    await fmuTick(s, live({ SPEED: '1', RUN: 'TRUE' }), host, 0.2)
    expect(host.force.mock.calls).toEqual([
      ['Echo', '1'],
      ['Running', 'FALSE'],
      ['Running', 'TRUE'],
    ])
    const unlinked = schematic([{ ...feedthrough, links: feedthrough.links.filter((l) => l.signalId !== 'running') }])
    await fmuTick(unlinked, live({ SPEED: '1', RUN: 'TRUE' }), host, 0.2)
    expect(host.release.mock.calls).toEqual([['Running']])
  })

  it('stops and forgets the forces when the debug session ends', async () => {
    await fmuTick(schematic([feedthrough]), live({ SPEED: '1', RUN: 'TRUE' }), host, 0.2)
    await fmuTick(schematic([feedthrough]), live({}, false), host, 0.2)
    expect(fmuView.getState()).toMatchObject({ running: false })
    expect(fmuView.getState().forced.size).toBe(0)
  })

  it('gives the reason when an FMU does not run', async () => {
    await fmuTick(schematic([{ ...feedthrough, modelIdentifier: 'Tank' }]), live({}), host, 0.2)
    expect(fmuView.getState().problems.get('f')).toMatch('IOloom cannot run Feedthrough.fmu')
    expect(host.force).not.toHaveBeenCalled()
  })
})

describe('fmuTick with the FMU helper', () => {
  const tank: FmuSetup = { ...feedthrough, id: 'tank', modelIdentifier: 'Tank', token: '{tank}', fileName: 'Tank.fmu' }

  const nativeHost = (
    tick: FmuNativeHost['tick'],
    start?: FmuNativeHost['start'],
  ): FmuNativeHost & Record<string, jest.Mock> =>
    ({
      store: jest.fn(async () => undefined),
      start: jest.fn(start ?? (async () => ({ status: 'ready' as const }))),
      tick: jest.fn(tick),
      stop: jest.fn(async () => undefined),
    }) as never

  it('runs the binary of the FMU in the helper, with the inputs as text and the outputs as values', async () => {
    const native = nativeHost(async () => ({ time: 0.2, end: false, values: ['2.6', '2.6', '1', '1'] }))
    await fmuTick(schematic([tank]), live({ SPEED: '2.6', RUN: 'TRUE' }), host, 0.2, native)
    expect(native.start).toHaveBeenCalledWith(tank)
    expect(native.tick).toHaveBeenCalledWith(
      'tank',
      [
        { type: 'Real', vr: 7, value: '2.6' },
        { type: 'Boolean', vr: 27, value: '1' },
      ],
      0.2,
      [
        { type: 'Real', vr: 7 },
        { type: 'Real', vr: 8 },
        { type: 'Boolean', vr: 27 },
        { type: 'Boolean', vr: 28 },
      ],
    )
    expect(host.force.mock.calls).toEqual([
      ['Echo', '3'],
      ['Running', 'TRUE'],
    ])
    expect(fmuView.getState().modes.get('tank')).toBe('native')
  })

  it('runs the built-in model of a Reference FMU when the helper has no binary for this computer', async () => {
    const native = nativeHost(
      async () => {
        throw new Error('no tick')
      },
      async () => ({ status: 'unavailable', reason: 'Feedthrough.fmu has no binary for this computer.' }),
    )
    await fmuTick(schematic([feedthrough]), live({ SPEED: '1', RUN: 'TRUE' }), host, 0.2, native)
    expect(fmuView.getState().modes.get('f')).toBe('builtin')
    expect(fmuView.getState().notes.get('f')).toBe('Feedthrough.fmu has no binary for this computer.')
    expect(host.force.mock.calls).toEqual([
      ['Echo', '1'],
      ['Running', 'TRUE'],
    ])
    // With no binary and no built-in model, the FMU does not run, and the page says why.
    await fmuTick(schematic([{ ...feedthrough, modelIdentifier: 'Tank' }]), live({}), host, 0.2, native)
    expect(fmuView.getState().problems.get('f')).toMatch(/no binary for this computer\. IOloom cannot run/)
  })

  it('stops only the FMU whose helper crashes, releases its forces, and keeps the other FMUs', async () => {
    let crash = false
    const native = nativeHost(async (id) => {
      if (id === 'tank' && crash) throw new Error('The FMU stopped: the helper stopped with the signal SIGSEGV.')
      return { time: 0.2, end: false, values: ['1', '1', '1', '1'] }
    })
    const other = { ...tank, id: 'other', links: [{ variable: 'Boolean_output', signalId: 'running' }] }
    const crashing = { ...tank, links: [{ variable: 'Float64_continuous_output', signalId: 'echo' }] }
    const s = schematic([crashing, other])
    await fmuTick(s, live({}), host, 0.2, native)
    expect(fmuView.getState().forced).toEqual(
      new Map([
        ['Echo', '1'],
        ['Running', 'TRUE'],
      ]),
    )
    crash = true
    await fmuTick(s, live({}), host, 0.2, native)
    expect(fmuView.getState().problems.get('tank')).toBe(
      'The FMU stopped. The FMU stopped: the helper stopped with the signal SIGSEGV.',
    )
    expect(host.release.mock.calls).toEqual([['Echo']])
    expect(fmuView.getState().forced).toEqual(new Map([['Running', 'TRUE']]))
    expect(native.stop).toHaveBeenCalledWith('tank')
    // The FMU stays stopped: the next tick does not start it again.
    await fmuTick(s, live({}), host, 0.2, native)
    expect(native.start).toHaveBeenCalledTimes(2)
    expect(fmuView.getState().modes.get('other')).toBe('native')
    // A restart of the FMUs starts it again.
    resetFmus()
    crash = false
    await fmuTick(s, live({}), host, 0.2, native)
    expect(fmuView.getState().modes.get('tank')).toBe('native')
  })

  it('stops each helper when the debug session ends', async () => {
    const native = nativeHost(async () => ({ time: 0.2, end: false, values: ['0', '0', '0', '0'] }))
    await fmuTick(schematic([tank]), live({}), host, 0.2, native)
    await fmuTick(schematic([tank]), live({}, false), host, 0.2, native)
    expect(native.stop).toHaveBeenCalledWith('tank')
  })
})
