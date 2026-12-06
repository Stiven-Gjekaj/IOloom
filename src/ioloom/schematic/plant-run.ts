// The run of the plant model while a debug session runs. Each tick reads the outputs of the PLC
// from the live view, steps the tanks, and forces the input signals that the plant and the faults
// give. The faults stay in this store: they are part of an exercise, not of the project files.
// This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import {
  addFault as add,
  demandFlow,
  type Fault,
  plantInputs,
  removeFault as remove,
  runningDevices,
  stepTank,
} from '../model/plant'
import type { Schematic } from '../model/schematic'
import { isTrue, type LiveHost, liveKey, type LiveViewState } from './live'

export interface PlantViewState {
  faults: Fault[]
  /** The level of each tank, in litres, by tank ID. A tank with no level is at its initial level. */
  levels: ReadonlyMap<string, number>
  /** The time from the start of the plant, in seconds. The demands of the tanks follow it. */
  time: number
  /** True while the plant runs. */
  running: boolean
  /** The input signals that the plant forces now, by name, with their values. */
  forced: ReadonlyMap<string, string>
  /** The last message of the debugger, or null. */
  message: string | null
}

const idle = (): Omit<PlantViewState, 'faults'> => ({
  levels: new Map(),
  time: 0,
  running: false,
  forced: new Map(),
  message: null,
})

export const plantView = createStore<PlantViewState>()(() => ({ faults: [], ...idle() }))

export const addFault = (f: Fault): void => plantView.setState((s) => ({ faults: add(s.faults, f) }))
export const removeFault = (f: Fault): void => plantView.setState((s) => ({ faults: remove(s.faults, f) }))
export const clearFaults = (): void => plantView.setState({ faults: [] })

/** Puts each tank back to its initial level, and starts the demands again. */
export const resetLevels = (): void => plantView.setState({ levels: new Map(), time: 0 })

/**
 * Forgets the plant of a project when another project opens or the project closes: the faults,
 * the levels, and the demands. The faults are part of an exercise on one project, so they do not
 * go to the next project. Gives the function that stops the watch.
 */
export function forgetPlantOnProjectChange(project: {
  getState(): { projectPath: string | null }
  subscribe(listener: (state: { projectPath: string | null }, prev: { projectPath: string | null }) => void): () => void
}): () => void {
  return project.subscribe((state, prev) => {
    if (state.projectPath !== prev.projectPath) plantView.setState({ faults: [], ...idle() })
  })
}

let busy = false
/**
 * The time of the ticks that came while the last tick still forced its values, in seconds. The
 * next tick adds it, so a slow debugger does not make the plant slower than the real time.
 */
let missed = 0
/** The longest step of the plant, in seconds. A long pause, for example a breakpoint, does not make one big step. */
const MAX_STEP = 1
/** The number of power cycles of the simulator. A tick that sees a new power cycle forgets its forces. */
let cycles = 0

/**
 * A power cycle of the simulated PLC. The firmware starts again with no forces, so the plant
 * forgets what it forced, and forces its values again on the next tick. The tanks keep their
 * levels: the plant has no power cycle.
 */
export async function powerCycle(run: () => Promise<boolean>): Promise<void> {
  if (!(await run())) {
    plantView.setState({
      message: 'The simulator did no power cycle. It does not run, or the program has Python blocks.',
    })
    return
  }
  cycles++
  plantView.setState({ forced: new Map(), message: null })
}

/**
 * One step of the plant: dt seconds. With no debug session, the plant stops and forgets what it
 * forced, because the debug session that held the forces is gone.
 */
export async function plantTick(s: Schematic, live: LiveViewState, host: LiveHost, dt: number): Promise<void> {
  const now = plantView.getState()
  if (!live.online) {
    missed = 0
    if (now.running || now.forced.size > 0 || now.levels.size > 0 || now.time > 0) plantView.setState(idle())
    return
  }
  // With no tank, no fault, and no force, the plant has nothing to do.
  if (s.tanks.length === 0 && now.faults.length === 0 && now.forced.size === 0) return
  if (busy) {
    missed += dt
    return
  }
  busy = true
  const cycle = cycles
  const step = Math.min(MAX_STEP, dt + missed)
  missed = 0
  try {
    const isOn = (name: string) => {
      const v = live.values.get(liveKey(name))
      return v !== undefined && isTrue(v.value)
    }
    const levels = new Map<string, number>()
    for (const t of s.tanks) {
      const { fills, drains } = runningDevices(s, t, isOn, now.faults)
      const demand = demandFlow(t.demand, now.time)
      levels.set(t.id, stepTank(t, now.levels.get(t.id) ?? t.initial, fills, drains, step, demand))
    }
    const wanted = plantInputs(s, levels, now.faults, isOn)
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
    // After a power cycle during this tick, the forces of the tick can be gone.
    plantView.setState({
      levels,
      time: now.time + step,
      running: true,
      forced: cycle === cycles ? forced : new Map(),
      message,
    })
  } finally {
    busy = false
  }
}

/** The description of a fault, with the designations and names of the schematic. */
export function faultText(s: Schematic, f: Fault): string {
  const designation = (id: string) => s.devices.find((d) => d.id === id)?.designation ?? '?'
  switch (f.kind) {
    case 'broken-wire': {
      const w = s.sheets.flatMap((sh) => sh.wires).find((x) => x.id === f.wireId)
      const ends = s.sheets.flatMap((sh) => sh.placements)
      const end = (placementId: string | undefined) => {
        const p = ends.find((x) => x.id === placementId)
        return p ? designation(p.deviceId) : '?'
      }
      return `Broken wire from ${end(w?.from.placementId)} to ${end(w?.to.placementId)}`
    }
    case 'stuck': {
      const value = typeof f.value === 'number' ? String(f.value) : f.value ? 'TRUE' : 'FALSE'
      return `${s.signals.find((g) => g.id === f.signalId)?.name ?? '?'} is stuck at ${value}`
    }
    case 'range':
      return `${s.signals.find((g) => g.id === f.signalId)?.name ?? '?'} is ${f.high ? 'above' : 'below'} its range`
    case 'tripped':
      return `${designation(f.deviceId)} is tripped`
  }
}
