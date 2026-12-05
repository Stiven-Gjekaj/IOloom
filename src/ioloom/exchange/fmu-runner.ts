// The runner of the FMUs: built-in models of the Reference FMUs of the Modelica Association
// (github.com/modelica/Reference-FMUs). IOloom does not load the binary of an FMU into the app:
// native code from a file can stop the app or harm the computer. The runner knows the equations
// of the Reference FMUs and steps them as their Co-Simulation does: a forward Euler step of a fixed
// size, then the state events and the time events. An FMU that the runner does not know links to
// signals, but does not run. This file has no dependency on Node, Electron, or React.
import type { FmuSetup } from '../model/fmu'

export type FmuValue = number | boolean | string

/** A model that runs. */
export interface FmuInstance {
  /** The time of the model, in seconds. */
  readonly time: number
  /** The value of a variable, or undefined for a name that the model does not have. */
  get(name: string): FmuValue | undefined
  /** Sets an input or a parameter. */
  set(name: string, value: FmuValue): void
  /** Steps the model to time + h. Gives false when the model stops, for example at its end. */
  doStep(h: number): boolean
}

type Values = Record<string, FmuValue>

/** A built-in model: its equations, as in the `model.c` of the Reference FMU. */
interface Model {
  /** The fixed step of the solver (FIXED_SOLVER_STEP), in seconds. */
  step: number
  start(): { values: Values; nextEventTime?: number }
  /** The names of the continuous states. */
  states?: string[]
  derivatives?(m: Values): number[]
  indicators?(m: Values): number[]
  /** The event update. Gives the next time event, and true in terminate when the model ends. */
  eventUpdate?(
    m: Values,
    time: number,
    nextEventTime: number | undefined,
  ): { nextEventTime?: number; terminate?: boolean }
  /** Calculates the outputs from the inputs. */
  calculate?(m: Values): void
}

const num = (v: FmuValue | undefined): number => (typeof v === 'number' ? v : Number(v ?? 0))

/** The EPSILON of the Reference FMUs: two times are the same time when they are this close. */
const EPSILON = 1e-13
const isClose = (a: number, b: number): boolean =>
  Math.abs(a - b) <= EPSILON || Math.abs(a - b) <= EPSILON * Math.max(Math.abs(a), Math.abs(b))

const DBL_MIN = 2.2250738585072014e-308

const MODELS: Record<string, { token: string; model: Model }> = {
  BouncingBall: {
    token: '{1AE5E10D-9521-4DE3-80B9-D0EAAA7D5AF1}',
    model: {
      step: 1e-3,
      start: () => ({ values: { h: 1, v: 0, g: -9.81, e: 0.7, v_min: 0.1 } }),
      states: ['h', 'v'],
      derivatives: (m) => [num(m.v), num(m.g)],
      indicators: (m) => [num(m.h) > -1e-10 && num(m.h) <= 0 && num(m.v) > 0 ? -1e-10 : num(m.h)],
      eventUpdate: (m) => {
        if (num(m.h) <= 0 && num(m.v) < 0) {
          m.h = DBL_MIN
          m.v = -num(m.v) * num(m.e)
          if (num(m.v) < 0.1) {
            m.v = 0
            m.g = 0
          }
        }
        return {}
      },
    },
  },
  Dahlquist: {
    token: '{221063D2-EF4A-45FE-B954-B5BFEEA9A59B}',
    model: {
      step: 0.1,
      start: () => ({ values: { x: 1, k: 1 } }),
      states: ['x'],
      derivatives: (m) => [-num(m.k) * num(m.x)],
      calculate: (m) => {
        m['der(x)'] = -num(m.k) * num(m.x)
      },
    },
  },
  VanDerPol: {
    token: '{BD403596-3166-4232-ABC2-132BDF73E644}',
    model: {
      step: 1e-2,
      start: () => ({ values: { x0: 2, x1: 0, mu: 1 } }),
      states: ['x0', 'x1'],
      derivatives: (m) => {
        const x0 = num(m.x0)
        const x1 = num(m.x1)
        return [x1, num(m.mu) * ((1 - x0 * x0) * x1) - x0]
      },
    },
  },
  Stair: {
    token: '{BD403596-3166-4232-ABC2-132BDF73E644}',
    model: {
      step: 0.2,
      start: () => ({ values: { counter: 1 }, nextEventTime: 1 }),
      eventUpdate: (m, time, next) => {
        let nextEventTime = next
        if (next !== undefined && isClose(time, next)) {
          m.counter = num(m.counter) + 1
          nextEventTime = next + 1
        }
        return { nextEventTime, terminate: num(m.counter) >= 10 }
      },
    },
  },
  Feedthrough: {
    token: '{37B954F1-CC86-4D8F-B97F-C7C36F6670D2}',
    model: {
      step: 0.1,
      start: () => ({ values: {} }),
      // Each output gives the value of the input of the same name: Float64_continuous_input to
      // Float64_continuous_output, and so on.
      calculate: (m) => {
        for (const name of Object.keys(m)) {
          if (name.endsWith('_input')) m[`${name.slice(0, -'_input'.length)}_output`] = m[name]
        }
      },
    },
  },
}

/** The name of the built-in model of an FMU, or null when the runner does not know the FMU. */
export function builtinModelName(fmu: Pick<FmuSetup, 'modelIdentifier' | 'token'>): string | null {
  const known = MODELS[fmu.modelIdentifier]
  return known && known.token === fmu.token ? fmu.modelIdentifier : null
}

/** The start value of a variable of the model description, as a value of its kind. */
function startOf(v: FmuSetup['variables'][number]): FmuValue | undefined {
  if (v.start === undefined) return v.kind === 'boolean' ? false : v.kind === 'string' ? '' : 0
  if (v.kind === 'boolean') return v.start === 'true' || v.start === '1'
  if (v.kind === 'real' || v.kind === 'integer') {
    const n = Number(v.start)
    return Number.isFinite(n) ? n : 0
  }
  return v.start
}

/**
 * Makes a model that runs, or gives a message when the runner does not know the FMU. The inputs
 * start at the start values of the model description.
 */
export function instantiateFmu(fmu: FmuSetup): FmuInstance | string {
  const name = builtinModelName(fmu)
  if (!name) {
    return (
      `IOloom cannot run ${fmu.fileName}. IOloom does not load the binary of an FMU, and runs only ` +
      `the Reference FMUs (${Object.keys(MODELS).join(', ')}).`
    )
  }
  const model = MODELS[name].model
  const started = model.start()
  const m: Values = { ...started.values }
  for (const v of fmu.variables) {
    if (v.causality === 'input' && m[v.name] === undefined) {
      const start = startOf(v)
      if (start !== undefined) m[v.name] = start
    }
  }
  model.calculate?.(m)
  let nextEventTime = started.nextEventTime
  let steps = 0
  let time = 0
  let communication = 0
  let terminated = false
  let prez = model.indicators?.(m) ?? []
  const states = model.states ?? []

  // One step of the solver, as doFixedStep and the event update of the Reference FMUs.
  const fixedStep = () => {
    if (states.length > 0 && model.derivatives) {
      const dx = model.derivatives(m)
      states.forEach((s, i) => {
        m[s] = num(m[s]) + model.step * dx[i]
      })
    }
    steps++
    time = steps * model.step
    let stateEvent = false
    if (model.indicators) {
      const z = model.indicators(m)
      stateEvent = z.some((zi, i) => (prez[i] <= 0 && zi > 0) || (prez[i] > 0 && zi <= 0))
      prez = z
    }
    const timeEvent = nextEventTime !== undefined && time >= nextEventTime
    if ((stateEvent || timeEvent) && model.eventUpdate) {
      const r = model.eventUpdate(m, time, nextEventTime)
      nextEventTime = r.nextEventTime
      if (r.terminate) terminated = true
    }
    model.calculate?.(m)
  }

  return {
    get time() {
      return time
    },
    get: (n) => m[n],
    set: (n, value) => {
      m[n] = value
      model.calculate?.(m)
    },
    doStep: (h) => {
      if (terminated) return false
      const target = communication + h
      while (!terminated) {
        const next = time + model.step
        if (next > target && !isClose(next, target)) break
        fixedStep()
      }
      communication = target
      return !terminated
    },
  }
}
