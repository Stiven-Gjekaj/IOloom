// Seam: the FMU helper for the schematic editor. It gives the bridge of the main process the
// folder of the open project.
import type { FmuNativeHost } from '../schematic/host'
import { schematicStore } from '../schematic/store'
import type { FmuBridge } from './schematic-preload'

export function createFmuNativeHost(bridge: FmuBridge): FmuNativeHost {
  const project = () => schematicStore.getState().projectPath ?? ''
  return {
    store: async (fmuId, data) => {
      if (project()) await bridge.store(project(), fmuId, data)
    },
    start: async (fmu) =>
      project()
        ? bridge.start(project(), fmu)
        : { status: 'unavailable', reason: 'The project has no folder for a copy of the FMU.' },
    tick: (fmuId, sets, h, gets) => bridge.tick(fmuId, sets, h, gets),
    stop: (fmuId) => bridge.stop(fmuId),
  }
}
