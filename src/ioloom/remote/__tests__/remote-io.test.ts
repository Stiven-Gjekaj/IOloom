/**
 * @jest-environment node
 */
import type { ModbusIOGroup, PLCRemoteDevice } from '../../../middleware/shared/ports/types'
import { ModbusTcpClient } from '../modbus-tcp-client'
import {
  idleRemoteIo,
  type ModbusTransact,
  outputAddresses,
  type RemoteIoPort,
  remoteIoPlan,
  remoteIoTick,
} from '../remote-io'
import { startTestModbusServer, type TestModbusServer } from '../test-server'

const group = (
  id: string,
  functionCode: ModbusIOGroup['functionCode'],
  offset: string,
  points: [string, string][],
  extra: Partial<ModbusIOGroup> = {},
): ModbusIOGroup => ({
  id,
  name: id,
  functionCode,
  cycleTime: 100,
  offset,
  length: points.length,
  errorHandling: 'keep-last-value',
  ioPoints: points.map(([iecLocation, type], i) => ({ id: `${id}-${i}`, name: `${id}${i}`, type, iecLocation })),
  ...extra,
})

const device = (port: number, ioGroups: ModbusIOGroup[], host = '127.0.0.1'): PLCRemoteDevice => ({
  name: 'M251',
  protocol: 'modbus-tcp',
  modbusTcpConfig: { transport: 'tcp', host, port, slaveId: 1, timeout: 500, ioGroups },
})

/** A PLC with variables by address. A force sets the variable, as the debugger does. */
function plc(values: Record<string, string> = {}): RemoteIoPort & { values: Map<string, string>; forces: string[] } {
  const map = new Map(Object.entries(values))
  const forces: string[] = []
  return {
    values: map,
    forces,
    read: (address) => map.get(address),
    force: (address, value) => {
      forces.push(`${address}=${value}`)
      map.set(address, value)
      return Promise.resolve(null)
    },
  }
}

describe('the remote I/O plan', () => {
  it('takes the Modbus TCP devices, and gives the reason for each group that cannot run', () => {
    const plan = remoteIoPlan([
      device(1502, [group('in', '2', '0', [['%IX0.0', 'BOOL']]), group('bad', '1', 'x1', [['%IX0.1', 'BOOL']])]),
      device(502, [group('g', '1', '0', [['%IX0.2', 'BOOL']])], ' '),
      { name: 'Rtu', protocol: 'modbus-tcp', modbusTcpConfig: { transport: 'rtu', timeout: 100, ioGroups: [] } },
      { name: 'Drive', protocol: 'ethercat' },
    ])
    expect(plan.groups.map((g) => [g.key, g.endpoint, g.functionCode, g.offset, g.length])).toEqual([
      ['M251/in', { host: '127.0.0.1', port: 1502, timeoutMs: 500 }, 2, 0, 1],
    ])
    expect(plan.problems).toEqual([
      'M251, bad: the start address "x1" is not a number from 0 to 65535.',
      'M251: the device has no IP address.',
      'Rtu: the simulator has no serial port, so it does not run Modbus RTU.',
    ])
  })

  it('reads a start address in hexadecimal, and gives the addresses of the write groups', () => {
    const plan = remoteIoPlan([
      device(502, [group('in', '3', '0x10', [['%IW0', 'INT']]), group('out', '15', '0', [['%qx0.0', 'BOOL']])]),
    ])
    expect(plan.groups[0].offset).toBe(16)
    expect(outputAddresses(plan)).toEqual(['%QX0.0'])
  })
})

describe('the remote I/O tick against a simulated Modbus TCP server', () => {
  let server: TestModbusServer
  let client: ModbusTcpClient
  let transact: ModbusTransact

  beforeEach(async () => {
    server = await startTestModbusServer()
    client = new ModbusTcpClient({ host: '127.0.0.1', port: server.port, timeoutMs: 500 })
    transact = (_endpoint, unitId, pdu) => client.transact(unitId, pdu)
  })

  afterEach(async () => {
    client.close()
    await server.close()
  })

  it('reads a coil and a register into the PLC, and writes the outputs of the PLC to the device', async () => {
    const plan = remoteIoPlan([
      device(server.port, [
        group('start', '1', '0', [['%IX0.0', 'BOOL']]),
        group('level', '4', '2', [
          ['%IW0', 'INT'],
          ['%IW1', 'UINT'],
        ]),
        group('lamps', '15', '8', [
          ['%QX0.0', 'BOOL'],
          ['%QX0.1', 'BOOL'],
        ]),
        group('speed', '6', '5', [['%QW0', 'INT']]),
      ]),
    ])
    server.tables.coils[0] = true
    server.tables.inputRegisters[2] = 0xfffe
    server.tables.inputRegisters[3] = 0xfffe
    const p = plc({ '%QX0.0': 'TRUE', '%QX0.1': '0', '%QW0': '-2' })
    const state = await remoteIoTick(plan, idleRemoteIo(), p, transact, 0)
    expect(state.errors).toEqual(new Map())
    expect(p.forces).toEqual(['%IX0.0=TRUE', '%IW0=-2', '%IW1=65534'])
    expect(server.tables.coils.slice(8, 10)).toEqual([true, false])
    expect(server.tables.holdingRegisters[5]).toBe(0xfffe)

    // The next tick inside the cycle time does nothing. After it, a changed input is forced again.
    server.tables.coils[0] = false
    const same = await remoteIoTick(plan, state, p, transact, 50)
    expect(p.forces).toHaveLength(3)
    await remoteIoTick(plan, same, p, transact, 150)
    expect(p.forces).toEqual(['%IX0.0=TRUE', '%IW0=-2', '%IW1=65534', '%IX0.0=FALSE'])
  })

  it('waits for the values of the outputs before it writes', async () => {
    const plan = remoteIoPlan([device(server.port, [group('lamp', '5', '3', [['%QX0.0', 'BOOL']])])])
    const p = plc()
    const state = await remoteIoTick(plan, idleRemoteIo(), p, transact, 0)
    expect(state.errors).toEqual(new Map())
    expect(server.requests).toEqual([])
    // The value comes 10 ms later. The group runs at the next tick, before its cycle time is over.
    p.values.set('%QX0.0', 'TRUE')
    await remoteIoTick(plan, state, p, transact, 10)
    expect(server.requests).toEqual([5])
    expect(server.tables.coils[3]).toBe(true)
  })

  it('reports the exception of the device', async () => {
    const plan = remoteIoPlan([device(server.port, [group('far', '3', '100', [['%IW0', 'INT']])])])
    const state = await remoteIoTick(plan, idleRemoteIo(), plc(), transact, 0)
    expect([...state.errors.values()][0]).toMatch(/^M251, far: .*illegal data address/)
  })

  it('sets the inputs to zero, or keeps them, when the device does not answer', async () => {
    const plan = remoteIoPlan([
      device(server.port, [
        group('zero', '2', '0', [['%IX0.0', 'BOOL']], { errorHandling: 'set-to-zero' }),
        group('keep', '4', '0', [['%IW0', 'INT']]),
      ]),
    ])
    server.tables.discreteInputs[0] = true
    server.tables.inputRegisters[0] = 7
    const p = plc()
    const state = await remoteIoTick(plan, idleRemoteIo(), p, transact, 0)
    expect(p.values.get('%IX0.0')).toBe('TRUE')
    await server.close()
    const down = await remoteIoTick(plan, state, p, transact, 1000)
    expect(p.values.get('%IX0.0')).toBe('FALSE')
    expect(p.values.get('%IW0')).toBe('7')
    expect([...down.errors.keys()]).toEqual(['M251/zero', 'M251/keep'])
    server = await startTestModbusServer()
  })
})
