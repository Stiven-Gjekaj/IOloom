// The IPC channels of the remote I/O. The preload script imports this file, so it imports nothing
// of Node: a preload in a sandbox has no Node modules.
export const REMOTE_IO_CHANNELS = {
  transact: 'ioloom:remote-io:transact',
  closeAll: 'ioloom:remote-io:close-all',
} as const
