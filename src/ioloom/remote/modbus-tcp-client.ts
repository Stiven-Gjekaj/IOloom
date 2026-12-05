// A Modbus TCP client (the master) for the remote I/O of a course. It sends one request at a
// time on one connection, and it connects again after an error or a timeout.
// This file runs in Node: the Electron main process, or a test.
import { createConnection, type Socket } from 'node:net'

import { mbapFrame, parseMbap } from './modbus-pdu'

export interface ModbusTcpEndpoint {
  host: string
  port: number
  /** The time to wait for a connection or a response, in milliseconds. */
  timeoutMs: number
}

type Connect = (port: number, host: string) => Socket

export class ModbusTcpClient {
  private socket: Socket | null = null
  private ready: Promise<Socket> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private transactionId = 0

  constructor(
    readonly endpoint: ModbusTcpEndpoint,
    private readonly connect: Connect = (port, host) => createConnection({ port, host }),
  ) {}

  /** Sends a PDU to a unit and gives the PDU of the response. */
  transact(unitId: number, pdu: Uint8Array): Promise<Uint8Array> {
    const run = this.queue.then(() => this.send(unitId, pdu))
    this.queue = run.catch(() => undefined)
    return run
  }

  /** Closes the connection. The next request connects again. */
  close(): void {
    this.socket?.destroy()
    this.socket = null
    this.ready = null
  }

  private open(): Promise<Socket> {
    if (this.ready) return this.ready
    const { host, port, timeoutMs } = this.endpoint
    this.ready = new Promise<Socket>((resolve, reject) => {
      const socket = this.connect(port, host)
      socket.setNoDelay(true)
      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error(`No connection to the Modbus server ${host}:${port} after ${timeoutMs} ms.`))
      }, timeoutMs)
      socket.once('connect', () => {
        clearTimeout(timer)
        this.socket = socket
        resolve(socket)
      })
      socket.once('error', (e) => {
        clearTimeout(timer)
        reject(new Error(`No connection to the Modbus server ${host}:${port}: ${e.message}`))
      })
      socket.once('close', () => {
        if (this.socket === socket) this.socket = null
        this.ready = null
      })
    })
    this.ready.catch(() => {
      this.ready = null
    })
    return this.ready
  }

  private async send(unitId: number, pdu: Uint8Array): Promise<Uint8Array> {
    const socket = await this.open()
    const { host, port, timeoutMs } = this.endpoint
    this.transactionId = (this.transactionId + 1) & 0xffff
    const id = this.transactionId
    return new Promise<Uint8Array>((resolve, reject) => {
      let buffer = new Uint8Array(0)
      const done = (error: Error | null, response?: Uint8Array) => {
        clearTimeout(timer)
        socket.off('data', onData)
        socket.off('close', onClose)
        if (error) {
          // A late response must not come back as the response of the next request.
          this.close()
          reject(error)
        } else resolve(response!)
      }
      const onData = (chunk: Buffer) => {
        const next = new Uint8Array(buffer.length + chunk.length)
        next.set(buffer)
        next.set(chunk, buffer.length)
        buffer = next
        try {
          for (let m = parseMbap(buffer); m; m = parseMbap(buffer)) {
            buffer = buffer.slice(m.size)
            if (m.transactionId === id) {
              done(null, m.pdu)
              return
            }
          }
        } catch (e) {
          done(e instanceof Error ? e : new Error(String(e)))
        }
      }
      const onClose = () => done(new Error(`The Modbus server ${host}:${port} closed the connection.`))
      const timer = setTimeout(
        () => done(new Error(`No response from the Modbus server ${host}:${port} after ${timeoutMs} ms.`)),
        timeoutMs,
      )
      socket.on('data', onData)
      socket.once('close', onClose)
      socket.write(mbapFrame(id, unitId, pdu))
    })
  }
}
