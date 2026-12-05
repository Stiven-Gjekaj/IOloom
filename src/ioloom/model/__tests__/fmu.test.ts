import { addFmu, type FmuSetup, fmuLinkProblem, linkFmuVariable, removeFmu } from '../fmu'
import { emptySchematic, fromFiles, type Schematic, toFiles } from '../schematic'

const fmu = (id = 'f1'): FmuSetup => ({
  id,
  fileName: 'Tank.fmu',
  modelName: 'Tank',
  fmiVersion: '2.0',
  modelIdentifier: 'Tank',
  token: '{1}',
  interfaces: ['CoSimulation'],
  stepSize: 0.01,
  platforms: ['linux64'],
  hasSources: false,
  variables: [
    { name: 'valve', valueReference: 1, causality: 'input', type: 'Boolean', kind: 'boolean' },
    { name: 'pump', valueReference: 2, causality: 'input', type: 'Real', kind: 'real', start: '0', unit: 'l/s' },
    { name: 'level', valueReference: 3, causality: 'output', type: 'Real', kind: 'real', description: 'Level' },
    { name: 'full', valueReference: 4, causality: 'output', type: 'Boolean', kind: 'boolean' },
    { name: 'area', valueReference: 5, causality: 'parameter', type: 'Real', kind: 'real', start: '2' },
    { name: 'tag', valueReference: 6, causality: 'output', type: 'String', kind: 'string' },
  ],
  links: [],
})

const project = (): Schematic => ({
  ...emptySchematic(),
  signals: [
    { id: 'q1', name: 'Valve', dataType: 'BOOL', direction: 'Q', comment: '' },
    { id: 'q2', name: 'Speed', dataType: 'INT', direction: 'Q', comment: '' },
    { id: 'i1', name: 'Level', dataType: 'REAL', direction: 'I', comment: '' },
    { id: 'i2', name: 'Full', dataType: 'BOOL', direction: 'I', comment: '' },
  ],
  fmus: [fmu()],
})

describe('the FMUs of a project', () => {
  it('saves the FMUs and their links with the project and opens them again', () => {
    let s = project()
    for (const [v, g] of [
      ['valve', 'q1'],
      ['pump', 'q2'],
      ['level', 'i1'],
      ['full', 'i2'],
    ]) {
      const r = linkFmuVariable(s, 'f1', v, g)
      if (typeof r === 'string') throw new Error(r)
      s = r
    }
    const files = toFiles(s)
    expect(Object.keys(files)).toContain('fmu/f1.json')
    expect(fromFiles(files).fmus).toEqual(s.fmus)
    expect(fromFiles(files).fmus?.[0].links).toHaveLength(4)
  })

  it('writes no FMU file for a project with no FMU, and opens it with no FMU', () => {
    const files = toFiles(emptySchematic())
    expect(Object.keys(files).some((p) => p.startsWith('fmu/'))).toBe(false)
    expect(fromFiles(files)).not.toHaveProperty('fmus')
  })

  it('links an input to a PLC output and an output to a PLC input of a matching type', () => {
    const s = project()
    const [valve, pump, level, full, area, tag] = s.fmus![0].variables
    const [q1, q2, i1, i2] = s.signals
    expect(fmuLinkProblem(valve, q1)).toBeNull()
    expect(fmuLinkProblem(pump, q2)).toBeNull()
    expect(fmuLinkProblem(level, i1)).toBeNull()
    expect(fmuLinkProblem(full, i2)).toBeNull()
    expect(fmuLinkProblem(valve, i2)).toMatch('reads a PLC output')
    expect(fmuLinkProblem(level, q2)).toMatch('drives a PLC input')
    expect(fmuLinkProblem(full, i1)).toMatch('is not BOOL')
    expect(fmuLinkProblem(pump, q1)).toMatch('is BOOL')
    expect(fmuLinkProblem(area, q2)).toMatch('is a parameter')
    expect(fmuLinkProblem({ ...tag, causality: 'output' }, i1)).toMatch('its type is String')
  })

  it('refuses a link that is not possible, and replaces or removes a link', () => {
    const s = project()
    expect(linkFmuVariable(s, 'f1', 'valve', 'i2')).toMatch('reads a PLC output')
    expect(linkFmuVariable(s, 'f1', 'nothing', 'q1')).toMatch('no variable nothing')
    expect(linkFmuVariable(s, 'f1', 'valve', 'gone')).toMatch('not in the project')
    const one = linkFmuVariable(s, 'f1', 'level', 'i1') as Schematic
    const two = linkFmuVariable(
      { ...one, signals: [...one.signals, { ...one.signals[2], id: 'i3' }] },
      'f1',
      'level',
      'i3',
    ) as Schematic
    expect(two.fmus![0].links).toEqual([{ variable: 'level', signalId: 'i3' }])
    expect((linkFmuVariable(two, 'f1', 'level', null) as Schematic).fmus![0].links).toEqual([])
  })

  it('adds, replaces, and removes an FMU', () => {
    const s = addFmu(addFmu(emptySchematic(), fmu('a')), fmu('b'))
    expect(s.fmus!.map((f) => f.id)).toEqual(['a', 'b'])
    expect(addFmu(s, { ...fmu('a'), modelName: 'New' }).fmus!.map((f) => f.modelName)).toEqual(['Tank', 'New'])
    expect(removeFmu(s, 'a').fmus!.map((f) => f.id)).toEqual(['b'])
    expect(removeFmu(removeFmu(s, 'a'), 'b')).not.toHaveProperty('fmus')
  })
})
