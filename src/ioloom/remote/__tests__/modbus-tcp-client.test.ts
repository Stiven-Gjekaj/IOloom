/**
 * @jest-environment node
 */
import { createServer, type Server } from 'node:net'

import { parseBits, parseRegisters, readRequest, writeCoilsRequest, writeRegistersRequest } from '../modbus-pdu'
import { ModbusTcpClient } from '../modbus-tcp-client'
import { startTestModbusServer, type TestModbusServer } from '../test-server'

let server: TestModbusServer
let client: ModbusTcpClient

beforeEach(async () => {
  server = await startTestModbusServer()
  client = new ModbusTcpClient({ host: '127.0.0.1', port: server.port, timeoutMs: 1000 })
})

afterEach(async () => {
  client.close()
  await server.close()
})

describe('the Modbus TCP client', () => {
  it('reads and writes the four tables of a server', async () => {
    server.tables.discreteInputs[3] = true
    server.tables.inputRegisters[1] = 1234
    expect(parseBits(2, 4, await client.transact(1, readRequest(2, 0, 4)))).toEqual([false, false, false, true])
    expect(parseRegisters(4, 2, await client.transact(1, readRequest(4, 0, 2)))).toEqual([0, 1234])

    await client.transact(1, writeCoilsRequest(2, [true, false, true]))
    expect(server.tables.coils.slice(0, 5)).toEqual([false, false, true, false, true])
    await client.transact(1, writeCoilsRequest(0, [true], true))
    expect(parseBits(1, 3, await client.transact(1, readRequest(1, 0, 3)))).toEqual([true, false, true])

    await client.transact(1, writeRegistersRequest(4, [7, 65535]))
    await client.transact(1, writeRegistersRequest(0, [9], true))
    expect(parseRegisters(3, 6, await client.transact(1, readRequest(3, 0, 6)))).toEqual([9, 0, 0, 0, 7, 65535])
    expect(server.requests).toEqual([2, 4, 15, 5, 1, 16, 6, 3])
  })

  it('sends the requests one at a time and gives each response to its request', async () => {
    server.tables.holdingRegisters[0] = 1
    server.tables.holdingRegisters[1] = 2
    const [a, b] = await Promise.all([
      client.transact(1, readRequest(3, 0, 1)),
      client.transact(1, readRequest(3, 1, 1)),
    ])
    expect(parseRegisters(3, 1, a)).toEqual([1])
    expect(parseRegisters(3, 1, b)).toEqual([2])
  })

  it('gives the exception of the server', async () => {
    const pdu = await client.transact(1, readRequest(3, 15, 2))
    expect(() => parseRegisters(3, 2, pdu)).toThrow(/illegal data address/)
  })

  it('connects again after the server closes the connection', async () => {
    await client.transact(1, readRequest(1, 0, 1))
    const port = server.port
    await server.close()
    await expect(client.transact(1, readRequest(1, 0, 1))).rejects.toThrow(/Modbus server 127.0.0.1/)
    server = await startTestModbusServer({ coils: [true] }, port)
    expect(parseBits(1, 1, await client.transact(1, readRequest(1, 0, 1)))).toEqual([true])
  })

  it('stops after the timeout when the server does not answer', async () => {
    // The server reads the requests and never answers. It reads, so that it sees the end of the connection.
    const silent: Server = createServer((socket) => socket.resume())
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', () => r()))
    const address = silent.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const slow = new ModbusTcpClient({ host: '127.0.0.1', port, timeoutMs: 200 })
    try {
      await expect(slow.transact(1, readRequest(1, 0, 1))).rejects.toThrow(/No response .* after 200 ms/)
    } finally {
      slow.close()
      await new Promise<void>((r) => silent.close(() => r()))
    }
  })

  it('gives a message when no server listens', async () => {
    const port = server.port
    await server.close()
    const none = new ModbusTcpClient({ host: '127.0.0.1', port, timeoutMs: 500 })
    await expect(none.transact(1, readRequest(1, 0, 1))).rejects.toThrow(/No connection to the Modbus server/)
    none.close()
    server = await startTestModbusServer()
  })
})
