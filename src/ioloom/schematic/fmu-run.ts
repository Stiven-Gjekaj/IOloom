// The run of the FMUs while a debug session runs. Each tick gives the PLC outputs to the linked
// FMU inputs, steps each FMU, and forces the PLC inputs that the linked FMU outputs drive. The
// models stay in this module: they are part of a run, not of the project files.
// This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import { type FmuInstance, type FmuValue, instantiateFmu } from '../exchange/fmu-runner'
import type { FmuSetup } from '../model/fmu'
import type { Schematic, Signal } from '../model/schematic'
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
  /** The last message of the debugger, or null. */
  message: string | null
}

const idle = (): FmuViewState => ({
  running: false,
  times: new Map(),
  values: new Map(),
  forced: new Map(),
  problems: new Map(),
  message: null,
})

export const fmuView = createStore<FmuViewState>()(idle)

/** The models that run, by FMU ID. A model starts again when its FMU changes. */
const models = new Map<string, { key: string; instance: FmuInstance }>()
const modelKey = (f: FmuSetup) => `${f.modelIdentifier}|${f.token}|${f.fileName}`

/** Starts each FMU again at its start values. */
export function resetFmus(): void {
  models.clear()
  fmuView.setState({ times: new Map(), values: new Map() })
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
export async function fmuTick(s: Schematic, live: LiveViewState, host: LiveHost, dt: number): Promise<void> {
  const now = fmuView.getState()
  const fmus = s.fmus ?? []
  if (!live.online) {
    if (now.running || now.forced.size > 0) {
      models.clear()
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
    for (const id of [...models.keys()]) if (!fmus.some((f) => f.id === id)) models.delete(id)
    for (const f of fmus) {
      let model = models.get(f.id)
      if (!model || model.key !== modelKey(f)) {
        const instance = instantiateFmu(f)
        if (typeof instance === 'string') {
          problems.set(f.id, instance)
          continue
        }
        model = { key: modelKey(f), instance }
        models.set(f.id, model)
      }
      const variables = new Map(f.variables.map((v) => [v.name, v]))
      for (const link of f.links) {
        const v = variables.get(link.variable)
        const g = signals.get(link.signalId)
        if (v?.causality !== 'input' || !g) continue
        const live1 = live.values.get(liveKey(g.name))
        if (live1) model.instance.set(v.name, inputValue(v.kind, live1.value))
      }
      model.instance.doStep(dt)
      for (const link of f.links) {
        const v = variables.get(link.variable)
        const g = signals.get(link.signalId)
        const value = v ? model.instance.get(v.name) : undefined
        if (v?.causality !== 'output' || !g || value === undefined) continue
        wanted.set(g.name, forceText(g, value))
      }
      times.set(f.id, model.instance.time)
      values.set(
        f.id,
        new Map(
          f.variables.flatMap((v) => {
            const value = model.instance.get(v.name)
            return value === undefined ? [] : [[v.name, value] as const]
          }),
        ),
      )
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
    fmuView.setState({ running: true, times, values, forced, problems, message })
  } finally {
    busy = false
  }
}
