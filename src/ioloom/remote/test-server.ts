// A simulated Modbus TCP server for the tests of the remote I/O. It has the four tables of a
// Modbus device: coils, discrete inputs, holding registers and input registers. A course device
// such as the Schneider M251 answers the same function codes.
// This file runs in Node, in a test or in the end-to-end tests.
import { createServer, type Server, type Socket } from 'node:net'

import { mbapFrame, parseMbap } from './modbus-pdu'

export interface ModbusTables {
  coils: boolean[]
  discreteInputs: boolean[]
  holdingRegisters: number[]
  inputRegisters: number[]
}

export interface TestModbusServer {
  tables: ModbusTables
  port: number
  /** The function codes of the requests, in the order they came. */
  requests: number[]
  close(): Promise<void>
}

const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff]

function answer(t: ModbusTables, pdu: Uint8Array): number[] {
  const fc = pdu[0]
  const a = (pdu[1] << 8) | pdu[2]
  const b = (pdu[3] << 8) | pdu[4]
  const fail = (code: number) => [fc | 0x80, code]
  const bits = (table: boolean[]) => {
    if (b < 1 || a + b > table.length) return fail(2)
    const out = new Array<number>(Math.ceil(b / 8)).fill(0)
    for (let i = 0; i < b; i++) if (table[a + i]) out[i >> 3] |= 1 << (i & 7)
    return [fc, out.length, ...out]
  }
  const words = (table: number[]) => {
    if (b < 1 || a + b > table.length) return fail(2)
    return [fc, b * 2, ...table.slice(a, a + b).flatMap(u16)]
  }
  switch (fc) {
    case 1:
      return bits(t.coils)
    case 2:
      return bits(t.discreteInputs)
    case 3:
      return words(t.holdingRegisters)
    case 4:
      return words(t.inputRegisters)
    case 5:
      if (a >= t.coils.length) return fail(2)
      if (b !== 0xff00 && b !== 0) return fail(3)
      t.coils[a] = b === 0xff00
      return [...pdu.slice(0, 5)]
    case 6:
      if (a >= t.holdingRegisters.length) return fail(2)
      t.holdingRegisters[a] = b
      return [...pdu.slice(0, 5)]
    case 15:
      if (a + b > t.coils.length) return fail(2)
      for (let i = 0; i < b; i++) t.coils[a + i] = ((pdu[6 + (i >> 3)] >> (i & 7)) & 1) === 1
      return [...pdu.slice(0, 5)]
    case 16:
      if (a + b > t.holdingRegisters.length) return fail(2)
      for (let i = 0; i < b; i++) t.holdingRegisters[a + i] = (pdu[6 + 2 * i] << 8) | pdu[7 + 2 * i]
      return [...pdu.slice(0, 5)]
    default:
      return fail(1)
  }
}

/** Starts a server on a free port of 127.0.0.1, or on the port that the caller gives. */
export function startTestModbusServer(tables: Partial<ModbusTables> = {}, port = 0): Promise<TestModbusServer> {
  const t: ModbusTables = {
    coils: tables.coils ?? new Array<boolean>(16).fill(false),
    discreteInputs: tables.discreteInputs ?? new Array<boolean>(16).fill(false),
    holdingRegisters: tables.holdingRegisters ?? new Array<number>(16).fill(0),
    inputRegisters: tables.inputRegisters ?? new Array<number>(16).fill(0),
  }
  const requests: number[] = []
  const sockets = new Set<Socket>()
  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    let buffer = new Uint8Array(0)
    socket.on('data', (chunk) => {
      const next = new Uint8Array(buffer.length + chunk.length)
      next.set(buffer)
      next.set(chunk, buffer.length)
      buffer = next
      try {
        for (let m = parseMbap(buffer); m; m = parseMbap(buffer)) {
          buffer = buffer.slice(m.size)
          requests.push(m.pdu[0])
          socket.write(mbapFrame(m.transactionId, m.unitId, new Uint8Array(answer(t, m.pdu))))
        }
      } catch {
        socket.destroy()
      }
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        tables: t,
        port: typeof address === 'object' && address ? address.port : port,
        requests,
        close: () =>
          new Promise<void>((done) => {
            for (const s of sockets) s.destroy()
            server.close(() => done())
          }),
      })
    })
  })
}
