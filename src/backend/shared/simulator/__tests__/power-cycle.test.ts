/**
 * IOloom: the power cycle of the simulator. It uses AVR8JS with no mock.
 *
 * The program is one instruction, `RJMP .-2`, which loops at address 0. The tests look at the
 * data memory of the CPU before and after the power cycle.
 */
import type { CPU } from 'avr8js'

import { SimulatorModule } from '../simulator-module'

// RJMP .-2 (0xCFFF) at address 0, then the end of the file.
const LOOP_HEX = [':02000000FFCF30', ':00000001FF'].join('\n')

const cpuOf = (sim: SimulatorModule): CPU => (sim as unknown as { cpu: CPU }).cpu

describe('the power cycle of the simulator', () => {
  let sim: SimulatorModule
  beforeEach(() => {
    jest.useFakeTimers()
    sim = new SimulatorModule()
  })
  afterEach(() => {
    sim.stop()
    jest.useRealTimers()
  })

  it('starts the CPU again from reset and keeps the bytes of the SRAM', () => {
    sim.loadAndRun(LOOP_HEX)
    const before = cpuOf(sim)
    before.writeData(0x300, 0x5a)
    before.writeData(0xfff0, 0xa5)
    before.data[0x20] = 0x77 // a register: it does not stay
    before.pc = 1

    expect(sim.powerCycle()).toBe(true)
    const after = cpuOf(sim)
    expect(after).not.toBe(before)
    expect(sim.isRunning()).toBe(true)
    expect(after.readData(0x300)).toBe(0x5a)
    expect(after.readData(0xfff0)).toBe(0xa5)
    expect(after.data[0x20]).toBe(0)
  })

  it('keeps the link to the debugger', () => {
    sim.loadAndRun(LOOP_HEX)
    const onUartByte = jest.fn()
    sim.onUartByte = onUartByte
    sim.powerCycle()
    expect(sim.onUartByte).toBe(onUartByte)
  })

  it('does nothing when the simulator does not run', () => {
    expect(sim.powerCycle()).toBe(false)
    expect(sim.isRunning()).toBe(false)
  })

  it('clears the SRAM when it loads a firmware', () => {
    sim.loadAndRun(LOOP_HEX)
    cpuOf(sim).writeData(0x300, 0x5a)
    sim.loadAndRun(LOOP_HEX)
    expect(cpuOf(sim).readData(0x300)).toBe(0)
  })
})
