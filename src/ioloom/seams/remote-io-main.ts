// Seam: the IPC handlers of the remote I/O, in the Electron main process. The main process holds
// one Modbus TCP connection for each remote device.
import type { IpcMain } from 'electron'

import { ModbusTcpClient } from '../remote/modbus-tcp-client'
import type { RemoteEndpoint } from '../remote/remote-io'
import { REMOTE_IO_CHANNELS } from './remote-io-channels'

export { REMOTE_IO_CHANNELS }

export interface RemoteIoMainDeps {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  /** Makes a client. A test gives its own. */
  client?: (endpoint: RemoteEndpoint) => Pick<ModbusTcpClient, 'transact' | 'close'>
}

function validEndpoint(e: unknown): e is RemoteEndpoint {
  if (typeof e !== 'object' || e === null) return false
  const { host, port, timeoutMs } = e as RemoteEndpoint
  return (
    typeof host === 'string' &&
    host.trim() !== '' &&
    Number.isInteger(port) &&
    port > 0 &&
    port <= 0xffff &&
    typeof timeoutMs === 'number' &&
    timeoutMs > 0 &&
    timeoutMs <= 60000
  )
}

/** Registers the handlers. A second call replaces them, and closes the connections of the first. */
let closePrevious: (() => void) | null = null
export function registerRemoteIoIpc(deps: RemoteIoMainDeps): void {
  closePrevious?.()
  const make = deps.client ?? ((endpoint) => new ModbusTcpClient(endpoint))
  const clients = new Map<string, Pick<ModbusTcpClient, 'transact' | 'close'>>()
  const closeAll = () => {
    for (const c of clients.values()) c.close()
    clients.clear()
  }
  closePrevious = closeAll
  const handlers: Record<string, (event: unknown, ...args: unknown[]) => Promise<unknown>> = {
    [REMOTE_IO_CHANNELS.transact]: (_e, endpoint, unitId, pdu) => {
      if (
        !validEndpoint(endpoint) ||
        !Number.isInteger(unitId) ||
        (unitId as number) < 0 ||
        (unitId as number) > 255 ||
        !(pdu instanceof Uint8Array) ||
        pdu.length < 1 ||
        pdu.length > 253
      ) {
        return Promise.reject(new Error('The remote I/O request is not valid.'))
      }
      const key = `${endpoint.host.trim()}:${endpoint.port}:${endpoint.timeoutMs}`
      let client = clients.get(key)
      if (!client) {
        client = make({ ...endpoint, host: endpoint.host.trim() })
        clients.set(key, client)
      }
      return client.transact(unitId as number, pdu)
    },
    [REMOTE_IO_CHANNELS.closeAll]: () => {
      closeAll()
      return Promise.resolve()
    },
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    deps.ipcMain.removeHandler(channel)
    deps.ipcMain.handle(channel, handler)
  }
}
