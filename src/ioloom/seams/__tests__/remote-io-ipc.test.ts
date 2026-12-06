/**
 * @jest-environment node
 */
import { parseBits, readRequest } from '../../remote/modbus-pdu'
import { startTestModbusServer } from '../../remote/test-server'
import { registerRemoteIoIpc, REMOTE_IO_CHANNELS } from '../remote-io-main'
import { createRemoteIoBridge } from '../remote-io-preload'

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>

// A fake ipcMain and ipcRenderer that connect the bridge of the preload to the handlers.
function fakeIpc() {
  const handlers = new Map<string, Handler>()
  return {
    handlers,
    ipcMain: {
      handle: (channel: string, h: Handler) => {
        if (handlers.has(channel)) throw new Error(`second handler for ${channel}`)
        handlers.set(channel, h)
      },
      removeHandler: (channel: string) => handlers.delete(channel),
    },
    ipcRenderer: { invoke: (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) },
  }
}

describe('the remote I/O seams', () => {
  it('registers each channel once, also on a second call', () => {
    const ipc = fakeIpc()
    registerRemoteIoIpc({ ipcMain: ipc.ipcMain as never })
    registerRemoteIoIpc({ ipcMain: ipc.ipcMain as never })
    expect([...ipc.handlers.keys()].sort()).toEqual(Object.values(REMOTE_IO_CHANNELS).sort())
  })

  it('reads a coil of a Modbus TCP server through the bridge, on one connection for each device', async () => {
    const server = await startTestModbusServer({ coils: [false, true] })
    const ipc = fakeIpc()
    registerRemoteIoIpc({ ipcMain: ipc.ipcMain as never })
    const bridge = createRemoteIoBridge(ipc.ipcRenderer as never)
    try {
      const endpoint = { host: '127.0.0.1', port: server.port, timeoutMs: 500 }
      expect(parseBits(1, 2, await bridge.transact(endpoint, 1, readRequest(1, 0, 2)))).toEqual([false, true])
      server.tables.coils[0] = true
      expect(parseBits(1, 2, await bridge.transact(endpoint, 1, readRequest(1, 0, 2)))).toEqual([true, true])
      expect(server.requests).toEqual([1, 1])
    } finally {
      await bridge.closeAll()
      await server.close()
    }
  })

  it('refuses a request that is not valid', async () => {
    const ipc = fakeIpc()
    const transact = jest.fn()
    registerRemoteIoIpc({ ipcMain: ipc.ipcMain as never, client: () => ({ transact, close: () => undefined }) })
    const bridge = createRemoteIoBridge(ipc.ipcRenderer as never)
    const ok = { host: 'plc', port: 502, timeoutMs: 500 }
    const pdu = readRequest(1, 0, 1)
    await expect(bridge.transact({ ...ok, host: ' ' }, 1, pdu)).rejects.toThrow(/not valid/)
    await expect(bridge.transact({ ...ok, port: 70000 }, 1, pdu)).rejects.toThrow(/not valid/)
    await expect(bridge.transact(ok, 256, pdu)).rejects.toThrow(/not valid/)
    await expect(bridge.transact(ok, 1, new Uint8Array(0))).rejects.toThrow(/not valid/)
    await expect(bridge.transact(ok, 1, [1, 0, 0, 0, 1] as unknown as Uint8Array)).rejects.toThrow(/not valid/)
    expect(transact).not.toHaveBeenCalled()
  })
})
