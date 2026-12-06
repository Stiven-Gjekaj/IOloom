// Seam: the remote I/O of the simulator. While a debug session runs on the simulator, a timer
// runs the Modbus TCP remote devices of the project: it forces the inputs of the read groups
// through the debugger, and writes the outputs of the write groups to the devices. A real
// runtime runs its remote devices itself, so the seam does nothing for another target.
import { useEffect } from 'react'

import { type OpenPLCStore, type RootState, useOpenPLCStoreApi } from '../../frontend/store'
import { buildGlobalCompositeKey } from '../../frontend/utils/debug-variable-finder'
import type { DebuggerPort } from '../../middleware/shared/ports/debugger-port'
import { useDebugger } from '../../middleware/shared/providers'
import { resolveTargetCapabilities } from '../../middleware/shared/utils/target-capabilities'
import {
  idleRemoteIo,
  type ModbusTransact,
  outputAddresses,
  remoteIoPlan,
  type RemoteIoPort,
  type RemoteIoState,
  remoteIoTick,
  type RemotePlan,
} from '../remote/remote-io'
import { createLiveHost } from './schematic-live'

/** The time between two ticks, in milliseconds. Each group runs at its own cycle time. */
export const REMOTE_IO_TICK_MS = 50

type Global = RootState['project']['data']['configurations']['resource']['globalVariables'][number]

/** True when the project runs on the simulator of the editor. */
export function onSimulator(state: RootState): boolean {
  const board = state.deviceAvailableOptions.availableBoards.get(state.deviceDefinitions.configuration.deviceBoard)
  return resolveTargetCapabilities(board).isInProcessSimulator
}

/** The plan of the remote I/O, or an empty plan for a target that is not the simulator. */
export function simulatorRemotePlan(state: RootState): RemotePlan {
  if (!onSimulator(state)) return { groups: [], problems: [] }
  return remoteIoPlan(state.project.data.remoteDevices)
}

const globalAt = (state: RootState, address: string): Global | undefined =>
  state.project.data.configurations.resource.globalVariables.find(
    (g) => (g.location ?? '').trim().toUpperCase() === address,
  )

/** The debug keys of the global variables at the addresses of the write groups. The debugger polls them. */
export function remoteIoDebugKeys(state: RootState): string[] {
  return outputAddresses(simulatorRemotePlan(state)).flatMap((a) => {
    const g = globalAt(state, a)
    return g ? [buildGlobalCompositeKey(g.name)] : []
  })
}

/** The problems of a plan: the groups that cannot run, and each IO point with no global variable at its address. */
export function remoteIoProblems(state: RootState, plan: RemotePlan): string[] {
  const unbound = plan.groups.flatMap((g) =>
    g.points
      .filter((p) => !globalAt(state, p.address))
      .map((p) => `${g.label}: no global variable has the address ${p.address}.`),
  )
  return [...plan.problems, ...unbound]
}

/** Reads and forces the PLC variables at the addresses of the IO points, through the debugger. */
export function createRemoteIoPort(store: OpenPLCStore, debuggerPort: DebuggerPort): RemoteIoPort {
  const live = createLiveHost(store, debuggerPort)
  return {
    read(address) {
      const state = store.getState()
      const g = globalAt(state, address)
      if (!g) return undefined
      const key = buildGlobalCompositeKey(g.name)
      return state.workspace.debugBoolValues.get(key) ?? state.workspace.debugNonBoolValues.get(key)
    },
    force(address, value) {
      const g = globalAt(store.getState(), address)
      if (!g) return Promise.resolve(`No global variable has the address ${address}.`)
      return live.force(g.name, value)
    },
  }
}

/** Runs the remote I/O of the simulator on a timer. Mount it once. */
export function useRemoteIoRun(): void {
  const store = useOpenPLCStoreApi()
  const debuggerPort = useDebugger()
  useEffect(() => {
    const bridge = window.ioloom?.remoteIo
    if (!bridge) return
    const transact: ModbusTransact = (endpoint, unitId, pdu) => bridge.transact(endpoint, unitId, pdu)
    const port = createRemoteIoPort(store, debuggerPort)
    const log = (level: 'info' | 'warning', message: string) =>
      store.getState().consoleActions.addLog({ level, message: `Remote I/O: ${message}` })
    let state: RemoteIoState | null = null
    let busy = false
    const timer = setInterval(() => {
      if (busy) return
      const root = store.getState()
      const plan = root.workspace.isDebuggerVisible ? simulatorRemotePlan(root) : { groups: [], problems: [] }
      if (plan.groups.length === 0) {
        if (state) {
          state = null
          void bridge.closeAll()
        }
        return
      }
      if (!state) {
        state = idleRemoteIo()
        log('info', `${plan.groups.length} IO groups run on the simulator.`)
        for (const p of remoteIoProblems(root, plan)) log('warning', p)
      }
      busy = true
      const before = state
      void remoteIoTick(plan, before, port, transact, Date.now())
        .then((next) => {
          // The debug session can stop while the tick runs.
          if (state !== before) return
          for (const [key, m] of next.errors) if (before.errors.get(key) !== m) log('warning', m)
          for (const key of before.errors.keys()) {
            if (!next.errors.has(key)) log('info', `${key} runs again.`)
          }
          state = next
        })
        .finally(() => {
          busy = false
        })
    }, REMOTE_IO_TICK_MS)
    return () => {
      clearInterval(timer)
      void bridge.closeAll()
    }
  }, [store, debuggerPort])
}
