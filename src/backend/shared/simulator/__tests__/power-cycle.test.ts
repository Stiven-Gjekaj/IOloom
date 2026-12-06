/**
 * IOloom: the power cycle of the WebAssembly simulator. A hand-made module stands in for the simulator HAL: it
 * exports its RETAIN block (`sim_retain_area`), and its setup counts the starts in the block and in a plain
 * variable. A power cycle starts the module again in a new instance with the RETAIN block of the old one.
 * @jest-environment node
 * @vitest-environment node
 */
import { describe, expect, it } from '@jest/globals'

import type {
  SimulatorThreadChannel,
  SimulatorThreadMechanism,
} from '../../../../middleware/shared/ports/simulator-mechanisms'
import { serveSimulatorThread, ThreadedSimulator } from '../simulator-thread'
import { WasmSimulatorModule } from '../wasm-simulator-module'
import { virtualTimers } from './fixtures/simulator-fixture'
import { I32, i32, OP, type TinyFunction, tinyModule } from './fixtures/tiny-wasm'

/** The plain variable: 7 at the start of each instance. */
const PLAIN = 0
/** The RETAIN block of four bytes. Its first byte counts the starts. */
const RETAIN = 300

const increment = (address: number): number[] => [
  ...i32(address),
  ...i32(address),
  OP.i32Load8U,
  0x00,
  0x00,
  ...i32(1),
  OP.i32Add,
  OP.i32Store8,
  0x00,
  0x00,
]

function retainModule(withArea = true): Uint8Array {
  const functions: TinyFunction[] = [
    { export: '_initialize', params: [], results: [], body: [] },
    { export: 'sim_setup', params: [], results: [], body: [...increment(RETAIN), ...increment(PLAIN)] },
    { export: 'sim_loop', params: [], results: [], body: [] },
    { export: 'sim_uart_receive', params: [I32], results: [], body: [] },
    { export: 'sim_scan_period_us', params: [], results: [I32], body: i32(10000) },
  ]
  if (withArea) {
    functions.push(
      { export: 'sim_retain_area', params: [], results: [I32], body: i32(RETAIN) },
      { export: 'sim_retain_area_size', params: [], results: [I32], body: i32(4) },
    )
  }
  return tinyModule({ functions, data: [{ offset: PLAIN, bytes: [7] }] })
}

const plainOf = (simulator: WasmSimulatorModule): number =>
  new Uint8Array((simulator as unknown as { exports: { memory: WebAssembly.Memory } }).exports.memory.buffer)[PLAIN]

describe('the power cycle of the WebAssembly simulator', () => {
  it('gives the RETAIN block of a run to a new run, and starts the other variables again', async () => {
    const first = new WasmSimulatorModule(virtualTimers())
    await first.loadAndRun(retainModule())
    expect(first.retainArea()).toEqual(new Uint8Array([1, 0, 0, 0]))
    expect(plainOf(first)).toBe(8)

    const retain = first.retainArea()
    first.stop()
    const second = new WasmSimulatorModule(virtualTimers())
    await second.loadAndRun(retainModule(), retain)
    expect(second.retainArea()).toEqual(new Uint8Array([2, 0, 0, 0]))
    expect(plainOf(second)).toBe(8)
    second.stop()
    expect(second.retainArea()).toBeNull()
  })

  it('starts with no RETAIN values when there is no earlier run, or the module has no RETAIN block', async () => {
    const fresh = new WasmSimulatorModule(virtualTimers())
    await fresh.loadAndRun(retainModule(), null)
    expect(fresh.retainArea()).toEqual(new Uint8Array([1, 0, 0, 0]))
    fresh.stop()

    const none = new WasmSimulatorModule(virtualTimers())
    await none.loadAndRun(retainModule(false), new Uint8Array([9, 9, 9, 9]))
    expect(none.retainArea()).toBeNull()
    expect(plainOf(none)).toBe(8)
    none.stop()
  })
})

/** Threads that serve the simulator in this process, and the instances they start. */
function inMemoryThreads(): SimulatorThreadMechanism & { instances: WasmSimulatorModule[] } {
  const instances: WasmSimulatorModule[] = []
  return {
    instances,
    spawn: () => {
      const toMain: Array<(message: unknown) => void> = []
      const toThread: Array<(message: unknown) => void> = []
      let terminated = false
      const deliver = (listeners: Array<(message: unknown) => void>, message: unknown): void => {
        setImmediate(() => {
          if (!terminated) for (const listener of listeners) listener(message)
        })
      }
      const channel: SimulatorThreadChannel = {
        post: (message) => deliver(toMain, message),
        onMessage: (listener) => toThread.push(listener),
      }
      serveSimulatorThread(channel, () => {
        const instance = new WasmSimulatorModule(virtualTimers())
        instances.push(instance)
        return instance
      })
      return {
        post: (message) => deliver(toThread, message),
        onMessage: (listener) => toMain.push(listener),
        onFailure: () => undefined,
        terminate: () => {
          terminated = true
        },
      }
    },
  }
}

describe('the power cycle across the simulator thread', () => {
  it('starts a new instance in the same thread with the RETAIN values, and the run goes on', async () => {
    const mechanism = inMemoryThreads()
    const simulator = new ThreadedSimulator(mechanism)
    await simulator.loadAndRun(retainModule())
    await expect(simulator.powerCycle()).resolves.toBe(true)
    await expect(simulator.powerCycle()).resolves.toBe(true)
    expect(simulator.isRunning()).toBe(true)
    expect(mechanism.instances).toHaveLength(3)
    expect(mechanism.instances[0].isRunning()).toBe(false)
    expect(mechanism.instances[2].retainArea()).toEqual(new Uint8Array([3, 0, 0, 0]))
    expect(plainOf(mechanism.instances[2])).toBe(8)
    simulator.stop()
  })

  it('does no power cycle when the simulator does not run', async () => {
    const simulator = new ThreadedSimulator(inMemoryThreads())
    await expect(simulator.powerCycle()).resolves.toBe(false)
    await simulator.loadAndRun(retainModule())
    simulator.stop()
    await expect(simulator.powerCycle()).resolves.toBe(false)
  })
})
