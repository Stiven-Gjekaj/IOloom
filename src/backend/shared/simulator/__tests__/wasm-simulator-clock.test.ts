/**
 * The clock a simulator program reads through WASI (`clock_time_get`): CURRENT_DT of the PLC program reads the real-time
 * clock, which HMI_ALARM stamps each alarm with. Real time starts at the wall clock of the start and moves with
 * simulated time; the monotonic clock is simulated time.
 * @jest-environment node
 * @vitest-environment node
 */
import { describe, expect, it } from '@jest/globals'

import { type SimulatorTimers, WasmSimulatorModule } from '../wasm-simulator-module'
import { I32, I64, i32, OP, tinyModule, uleb } from './fixtures/tiny-wasm'

const IMPORTS = [
  { module: 'env', name: 'host_clock_us', params: [], results: [I64] },
  { module: 'env', name: 'host_uart_write', params: [I32, I32], results: [] },
  { module: 'wasi_snapshot_preview1', name: 'clock_time_get', params: [I32, I64, I32], results: [I32] },
]
const [, UART_WRITE, CLOCK_TIME_GET] = IMPORTS.map((_, index) => index)
const call = (index: number): number[] => [OP.call, ...uleb(index)]
const store8 = (address: number, value: number[]): number[] => [...i32(address), ...value, OP.i32Store8, 0x00, 0x00]

/** Each scan reads `clock` into 300..307 and sends its errno and the 8 bytes on the serial line. */
function clockModule(clock: number): Uint8Array {
  return tinyModule({
    imports: IMPORTS,
    functions: [
      { export: '_initialize', params: [], results: [], body: [] },
      { export: 'sim_setup', params: [], results: [], body: [] },
      {
        export: 'sim_loop',
        params: [],
        results: [],
        body: [
          ...store8(299, [...i32(clock), OP.i64Const, 0x00, ...i32(300), ...call(CLOCK_TIME_GET)]),
          ...i32(299),
          ...i32(9),
          ...call(UART_WRITE),
        ],
      },
      { export: 'sim_uart_receive', params: [I32], results: [], body: [] },
      { export: 'sim_scan_period_us', params: [], results: [I32], body: i32(10000) },
    ],
    data: [],
  })
}

const EPOCH_MS = 1_765_000_000_000

/** Timers whose callbacks run when the test calls `next`; the wall clock starts at EPOCH_MS. */
function timers() {
  let now = 0
  let pending: (() => void) | null = null
  const t: SimulatorTimers = {
    now: () => now,
    epochMs: () => EPOCH_MS,
    schedule: (callback, delayMs) => {
      pending = () => {
        now += delayMs
        callback()
      }
      return () => {
        pending = null
      }
    },
  }
  return { timers: t, next: () => pending?.() }
}

async function readClock(clock: number): Promise<{ errno: number; ns: bigint; simulatedUs: number }> {
  const t = timers()
  const simulator = new WasmSimulatorModule(t.timers)
  const bytes: number[] = []
  simulator.onUartByte = (byte) => bytes.push(byte)
  await simulator.loadAndRun(clockModule(clock))
  t.next()
  t.next()
  simulator.stop()
  const view = new DataView(Uint8Array.from(bytes.slice(-9)).buffer)
  return { errno: view.getUint8(0), ns: view.getBigUint64(1, true), simulatedUs: simulator.simulatedTimeUs }
}

describe('WasmSimulatorModule clock', () => {
  it('gives real time as the wall clock of the start plus simulated time', async () => {
    const { errno, ns, simulatedUs } = await readClock(0)

    expect(errno).toBe(0)
    expect(simulatedUs).toBe(20000)
    expect(ns).toBe(BigInt(EPOCH_MS) * 1_000_000n + 20_000_000n)
  })

  it('gives simulated time as the monotonic clock', async () => {
    const { errno, ns } = await readClock(1)

    expect(errno).toBe(0)
    expect(ns).toBe(20_000_000n)
  })

  it('refuses a clock it does not keep', async () => {
    const { errno } = await readClock(2)

    expect(errno).toBe(28)
  })
})
