import type { FmuSetup, FmuVariable } from '../../model/fmu'
import { builtinModelName, type FmuInstance, instantiateFmu } from '../fmu-runner'

const setup = (modelIdentifier: string, token: string, variables: FmuVariable[] = []): FmuSetup => ({
  id: 'f',
  fileName: `${modelIdentifier}.fmu`,
  modelName: modelIdentifier,
  fmiVersion: '3.0',
  modelIdentifier,
  token,
  interfaces: ['CoSimulation'],
  platforms: [],
  hasSources: true,
  variables,
  links: [],
})
const run = (f: FmuSetup): FmuInstance => {
  const i = instantiateFmu(f)
  if (typeof i === 'string') throw new Error(i)
  return i
}

describe('the runner of the Reference FMUs', () => {
  it('knows a Reference FMU by its model identifier and its token', () => {
    expect(builtinModelName(setup('Dahlquist', '{221063D2-EF4A-45FE-B954-B5BFEEA9A59B}'))).toBe('Dahlquist')
    expect(builtinModelName(setup('Dahlquist', '{other}'))).toBeNull()
    expect(instantiateFmu(setup('Tank', '{1}'))).toMatch('IOloom cannot run Tank.fmu')
  })

  it('steps Dahlquist with the forward Euler step of the FMU', () => {
    const i = run(setup('Dahlquist', '{221063D2-EF4A-45FE-B954-B5BFEEA9A59B}'))
    expect(i.get('x')).toBe(1)
    i.doStep(0.1)
    i.doStep(0.1)
    i.doStep(0.1)
    expect(i.time).toBeCloseTo(0.3, 12)
    expect(i.get('x')).toBeCloseTo(0.729, 12)
    // A step that is shorter than the step of the solver waits for the next step.
    i.doStep(0.05)
    expect(i.get('x')).toBeCloseTo(0.729, 12)
    i.doStep(0.05)
    expect(i.get('x')).toBeCloseTo(0.6561, 12)
  })

  it('steps BouncingBall and lets it bounce at the floor', () => {
    const i = run(setup('BouncingBall', '{1AE5E10D-9521-4DE3-80B9-D0EAAA7D5AF1}'))
    i.doStep(0.01)
    expect(i.get('h')).toBeCloseTo(0.99955855, 10)
    expect(i.get('v')).toBeCloseTo(-0.0981, 10)
    for (let n = 0; n < 45; n++) i.doStep(0.01)
    // After the first bounce at 0.45 s the ball goes up.
    expect(num(i.get('v'))).toBeGreaterThan(0)
  })

  it('counts the steps of Stair and stops it at 10', () => {
    const i = run(setup('Stair', '{BD403596-3166-4232-ABC2-132BDF73E644}'))
    expect(i.doStep(1)).toBe(true)
    expect(i.get('counter')).toBe(2)
    let running = true
    for (let n = 0; n < 20 && running; n++) running = i.doStep(1)
    expect(running).toBe(false)
    expect(i.get('counter')).toBe(10)
  })

  it('gives each input of Feedthrough to its output', () => {
    const vars: FmuVariable[] = [
      { name: 'Float64_continuous_input', valueReference: 7, causality: 'input', type: 'Float64', kind: 'real' },
      {
        name: 'Boolean_input',
        valueReference: 27,
        causality: 'input',
        type: 'Boolean',
        kind: 'boolean',
        start: 'true',
      },
    ]
    const i = run(setup('Feedthrough', '{37B954F1-CC86-4D8F-B97F-C7C36F6670D2}', vars))
    expect(i.get('Boolean_output')).toBe(true)
    i.set('Float64_continuous_input', 2.5)
    i.doStep(0.1)
    expect(i.get('Float64_continuous_output')).toBe(2.5)
  })
})

const num = (v: unknown) => Number(v)
