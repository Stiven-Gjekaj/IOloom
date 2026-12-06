// The run of the FMUs while a debug session runs. Each tick gives the PLC outputs to the linked
// FMU inputs, steps each FMU, and forces the PLC inputs that the linked FMU outputs drive.
// An FMU runs in the FMU helper of the app when the helper can run its binary: each FMU then has
// its own process, and a crash or a hang stops only that FMU. With no binary for this computer,
// a Reference FMU runs with its built-in model. The runs stay in this module: they are part of a
// debug session, not of the project files. This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import { type FmuInstance, type FmuValue, instantiateFmu } from '../exchange/fmu-runner'
import type { FmuSetup, FmuVariable } from '../model/fmu'
import type { Schematic, Signal } from '../model/schematic'
import type { FmuNativeHost } from './host'
import { isTrue, type LiveHost, liveKey, type LiveViewState } from './live'

export interface FmuViewState {
  /** True while the FMUs run. */
  running: boolean
  /** The time of each FMU, in seconds, by FMU ID. */
  times: ReadonlyMap<string, number>
  /** The values of the variables of each FMU, by FMU ID, then by variable name. */
  values: ReadonlyMap<string, ReadonlyMap<string, FmuValue>>
  /** The input signals that the FMUs force now, by name, with their values. */
  forced: ReadonlyMap<string, string>
  /** Why an FMU does not run, by FMU ID. */
  problems: ReadonlyMap<string, string>
  /** How each FMU runs: its binary in the helper, or a built-in model. */
  modes: ReadonlyMap<string, 'native' | 'builtin'>
  /** Why an FMU runs with a built-in model and not with its binary, by FMU ID. */
  notes: ReadonlyMap<string, string>
  /** The last message of the debugger, or null. */
  message: string | null
}

const idle = (): FmuViewState => ({
  running: false,
  times: new Map(),
  values: new Map(),
  forced: new Map(),
  problems: new Map(),
  modes: new Map(),
  notes: new Map(),
  message: null,
})

export const fmuView = createStore<FmuViewState>()(idle)

/** An FMU that runs: its binary in the helper, or a built-in model. */
interface Runner {
  mode: 'native' | 'builtin'
  /** Sets the inputs, steps dt seconds, and gives the time and the values of the variables. */
  step(inputs: Map<string, FmuValue>, dt: number): Promise<{ time: number; values: Map<string, FmuValue> }>
  stop(): void
}

/** The runs, by FMU ID. A run that failed keeps its message until a reset or a change of the FMU. */
const runs = new Map<string, { key: string; runner?: Runner; failed?: string; note?: string }>()
const runKey = (f: FmuSetup) => `${f.modelIdentifier}|${f.token}|${f.fileName}`

const stopRun = (id: string) => {
  runs.get(id)?.runner?.stop()
  runs.delete(id)
}

/** Starts each FMU again at its start values. */
export function resetFmus(): void {
  for (const id of [...runs.keys()]) stopRun(id)
  fmuView.setState({ times: new Map(), values: new Map(), problems: new Map(), modes: new Map(), notes: new Map() })
}

/** The variables that the helper can get: the numbers and the Booleans. */
const readable = (f: FmuSetup) =>
  f.variables.filter((v) => v.kind === 'real' || v.kind === 'integer' || v.kind === 'boolean')

/** The text of a value for the helper. */
function helperText(v: FmuVariable, value: FmuValue): string {
  if (v.kind === 'boolean') return value === true || value === 1 ? '1' : '0'
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '0'
  return v.kind === 'integer' ? String(Math.round(n)) : String(n)
}

function nativeRunner(f: FmuSetup, native: FmuNativeHost): Runner {
  const variables = readable(f)
  const byName = new Map(f.variables.map((v) => [v.name, v]))
  return {
    mode: 'native',
    step: async (inputs, dt) => {
      const sets = [...inputs].flatMap(([name, value]) => {
        const v = byName.get(name)
        return v ? [{ type: v.type, vr: v.valueReference, value: helperText(v, value) }] : []
      })
      const r = await native.tick(
        f.id,
        sets,
        dt,
        variables.map((v) => ({ type: v.type, vr: v.valueReference })),
      )
      const values = new Map<string, FmuValue>(
        variables.map((v, i) => [v.name, v.kind === 'boolean' ? r.values[i] === '1' : Number(r.values[i])]),
      )
      return { time: r.time, values }
    },
    stop: () => void native.stop(f.id).catch(() => undefined),
  }
}

function builtinRunner(f: FmuSetup, instance: FmuInstance): Runner {
  return {
    mode: 'builtin',
    step: (inputs, dt) => {
      for (const [name, value] of inputs) instance.set(name, value)
      instance.doStep(dt)
      const values = new Map(
        f.variables.flatMap((v) => {
          const value = instance.get(v.name)
          return value === undefined ? [] : [[v.name, value] as const]
        }),
      )
      return Promise.resolve({ time: instance.time, values })
    },
    stop: () => undefined,
  }
}

/** Starts an FMU: its binary in the helper, or else its built-in model. Gives a message when neither runs. */
async function startRun(
  f: FmuSetup,
  native: FmuNativeHost | undefined,
): Promise<{ runner?: Runner; failed?: string; note?: string }> {
  let note: string | undefined
  if (native) {
    try {
      const r = await native.start(f)
      if (r.status === 'ready') return { runner: nativeRunner(f, native) }
      note = r.reason
    } catch (e) {
      note = `The binary of the FMU did not start. ${e instanceof Error ? e.message : String(e)}`
    }
  }
  const instance = instantiateFmu(f)
  if (typeof instance === 'string') return { failed: note ? `${note} ${instance}` : instance }
  return { runner: builtinRunner(f, instance), note }
}

/** The value of a PLC output for an FMU input of a kind. */
function inputValue(kind: FmuSetup['variables'][number]['kind'], value: string): FmuValue {
  if (kind === 'boolean') return isTrue(value)
  const n = Number(value)
  return Number.isFinite(n) ? n : isTrue(value) ? 1 : 0
}

/** The text of an FMU output for the force of a PLC input. */
function forceText(g: Signal, value: FmuValue): string {
  if (g.dataType === 'BOOL') return value === true || value === 1 || value === 'true' ? 'TRUE' : 'FALSE'
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '0'
  return g.dataType === 'INT'
    ? String(Math.max(-32768, Math.min(32767, Math.round(n))))
    : String(Math.round(n * 1e6) / 1e6)
}

let busy = false

/**
 * One step of the FMUs: dt seconds. With no debug session, the FMUs stop and forget what they
 * forced, because the debug session that held the forces is gone.
 */
export async function fmuTick(
  s: Schematic,
  live: LiveViewState,
  host: LiveHost,
  dt: number,
  native?: FmuNativeHost,
): Promise<void> {
  const now = fmuView.getState()
  const fmus = s.fmus ?? []
  if (!live.online) {
    if (now.running || now.forced.size > 0 || runs.size > 0) {
      for (const id of [...runs.keys()]) stopRun(id)
      fmuView.setState(idle())
    }
    return
  }
  if (fmus.length === 0 && now.forced.size === 0) return
  if (busy) return
  busy = true
  try {
    const signals = new Map(s.signals.map((g) => [g.id, g]))
    const wanted = new Map<string, string>()
    const times = new Map<string, number>()
    const values = new Map<string, Map<string, FmuValue>>()
    const problems = new Map<string, string>()
    const modes = new Map<string, 'native' | 'builtin'>()
    const notes = new Map<string, string>()
    for (const id of [...runs.keys()])
      if (!fmus.some((f) => f.id === id && runs.get(id)?.key === runKey(f))) stopRun(id)
    for (const f of fmus) {
      let run = runs.get(f.id)
      if (!run) {
        run = { key: runKey(f), ...(await startRun(f, native)) }
        runs.set(f.id, run)
      }
      if (run.note) notes.set(f.id, run.note)
      if (!run.runner) {
        problems.set(f.id, run.failed ?? 'The FMU does not run.')
        continue
      }
      const variables = new Map(f.variables.map((v) => [v.name, v]))
      const inputs = new Map<string, FmuValue>()
      for (const link of f.links) {
        const v = variables.get(link.variable)
        const g = signals.get(link.signalId)
        if (v?.causality !== 'input' || !g) continue
        const live1 = live.values.get(liveKey(g.name))
        if (live1) inputs.set(v.name, inputValue(v.kind, live1.value))
      }
      let result: Awaited<ReturnType<Runner['step']>>
      try {
        result = await run.runner.step(inputs, dt)
      } catch (e) {
        // A crash or a hang of the helper stops only this FMU. Its forces go, and it stays
        // stopped until a restart of the FMUs or a new debug session.
        run.runner.stop()
        const failed = `The FMU stopped. ${e instanceof Error ? e.message : String(e)}`
        runs.set(f.id, { key: run.key, failed })
        problems.set(f.id, failed)
        continue
      }
      modes.set(f.id, run.runner.mode)
      for (const link of f.links) {
        const v = variables.get(link.variable)
        const g = signals.get(link.signalId)
        const value = v ? result.values.get(v.name) : undefined
        if (v?.causality !== 'output' || !g || value === undefined) continue
        wanted.set(g.name, forceText(g, value))
      }
      times.set(f.id, result.time)
      values.set(f.id, result.values)
    }
    const forced = new Map(now.forced)
    let message: string | null = null
    for (const [name, value] of wanted) {
      if (forced.get(name) === value) continue
      const error = await host.force(name, value)
      if (error) message = error
      else forced.set(name, value)
    }
    for (const name of [...forced.keys()]) {
      if (wanted.has(name)) continue
      const error = await host.release(name)
      if (error) message = error
      else forced.delete(name)
    }
    fmuView.setState({ running: true, times, values, forced, problems, modes, notes, message })
  } finally {
    busy = false
  }
}
