import type { FmuSetup } from '../../model/fmu'
import { emptySchematic, type Schematic, type Signal } from '../../model/schematic'
import { fmuTick, fmuView, resetFmus } from '../fmu-run'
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
