// Seam: the run of the FMUs. While a debug session runs, a timer steps the FMUs and forces the
// PLC inputs that their outputs drive, through the debugger.
import { useEffect } from 'react'

import { useOpenPLCStoreApi } from '../../frontend/store'
import { useDebugger } from '../../middleware/shared/providers'
import { fmuTick } from '../schematic/fmu-run'
import { liveView } from '../schematic/live'
import { schematicStore } from '../schematic/store'
import { createLiveHost } from './schematic-live'

/** The time between two steps of the FMUs, in milliseconds. */
export const FMU_TICK_MS = 200

/** Steps the FMUs of the project on a timer. */
export function useFmuRun(): void {
  const store = useOpenPLCStoreApi()
  const debuggerPort = useDebugger()
  useEffect(() => {
    const host = createLiveHost(store, debuggerPort)
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      // A long pause, for example a breakpoint, does not move the FMUs in one big step.
      const dt = Math.min(1, (now - last) / 1000)
      last = now
      void fmuTick(schematicStore.getState().history.present, liveView.getState(), host, dt)
    }, FMU_TICK_MS)
    return () => clearInterval(timer)
  }, [store, debuggerPort])
}
