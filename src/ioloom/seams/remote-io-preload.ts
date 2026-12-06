// Seam: the renderer side of the remote I/O IPC. The preload script exposes it as `window.ioloom.remoteIo`.
import type { IpcRenderer } from 'electron'

import type { RemoteEndpoint } from '../remote/remote-io'
import { REMOTE_IO_CHANNELS } from './remote-io-channels'

export interface RemoteIoBridge {
  /** Sends a Modbus PDU to a unit of a Modbus TCP device, and gives the PDU of the response. */
  transact(endpoint: RemoteEndpoint, unitId: number, pdu: Uint8Array): Promise<Uint8Array>
  /** Closes each connection to a remote device. */
  closeAll(): Promise<void>
}

export function createRemoteIoBridge(ipc: Pick<IpcRenderer, 'invoke'>): RemoteIoBridge {
  return {
    transact: (endpoint, unitId, pdu) =>
      ipc.invoke(REMOTE_IO_CHANNELS.transact, endpoint, unitId, pdu) as Promise<Uint8Array>,
    closeAll: () => ipc.invoke(REMOTE_IO_CHANNELS.closeAll) as Promise<void>,
  }
}
