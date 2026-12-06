// Seam: the run of the plant model. While a debug session runs, a timer steps the plant and
// forces its input signals through the debugger, on each tab of the workspace.
import { useEffect } from 'react'

import { useOpenPLCStoreApi } from '../../frontend/store'
import { useDebugger } from '../../middleware/shared/providers'
import { liveView } from '../schematic/live'
import { forgetPlantOnProjectChange, plantTick } from '../schematic/plant-run'
import { schematicStore } from '../schematic/store'
import { createLiveHost } from './schematic-live'

/** The time between two steps of the plant, in milliseconds. */
export const PLANT_TICK_MS = 200

/** Steps the plant model on a timer. */
export function usePlantRun(): void {
  const store = useOpenPLCStoreApi()
  const debuggerPort = useDebugger()
  useEffect(() => {
    const host = createLiveHost(store, debuggerPort)
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      // A long pause, for example a breakpoint, does not move the plant in one big step.
      const dt = Math.min(1, (now - last) / 1000)
      last = now
      void plantTick(schematicStore.getState().history.present, liveView.getState(), host, dt)
    }, PLANT_TICK_MS)
    const stopForget = forgetPlantOnProjectChange(schematicStore)
    return () => {
      clearInterval(timer)
      stopForget()
    }
  }, [store, debuggerPort])
}
