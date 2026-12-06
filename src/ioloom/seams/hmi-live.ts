// Seam: the live HMI preview. While a debug session runs on the simulator, the screens of the HMI designer's preview
// read and write the PLC's variables through the debug session (src/ioloom/seams/hmi-live-loop.ts).
import { useEffect, useRef, useState } from 'react'

import { useOpenPLCStore, useOpenPLCStoreApi } from '../../frontend/store'
import { useDebugger } from '../../middleware/shared/providers'
import { type HmiLiveContext, HmiLiveLoop, type HmiLiveSource, type HmiLiveStatus } from './hmi-live-loop'

/** The refusal of a debug session that has no plain write. */
const NO_PLAIN_WRITE = 'This debug session cannot write a variable without a force.'

/**
 * Runs the live loop while `enabled`: the debug session runs on the simulator. `generation` changes when the preview
 * starts another module, whose tags the loop then plans again. Returns the loop's status, or null while it is off.
 */
export function useHmiLivePreview(source: HmiLiveSource, generation: unknown, enabled: boolean): HmiLiveStatus | null {
  const store = useOpenPLCStoreApi()
  const debuggerPort = useDebugger()
  const debugMap = useOpenPLCStore((s) => s.workspace.debugCContent)
  const [status, setStatus] = useState<HmiLiveStatus | null>(null)
  const loopRef = useRef<HmiLiveLoop | null>(null)

  useEffect(() => {
    if (!enabled) {
      setStatus(null)
      return
    }
    const context = (): HmiLiveContext => {
      const { workspace, project } = store.getState()
      return {
        debug: {
          getVariablesList: (indexes) => debuggerPort.getVariablesList(indexes),
          writeVariable: (index, bytes) =>
            debuggerPort.writeVariable
              ? debuggerPort.writeVariable(index, bytes)
              : Promise.resolve({ success: false, error: NO_PLAIN_WRITE }),
        },
        debugMapJson: workspace.debugCContent ?? '',
        instances: workspace.debugHarness?.instances ?? project.data.configurations.resource.instances,
        endian: workspace.debugTargetEndian,
      }
    }
    const loop = new HmiLiveLoop(source, context, setStatus)
    loopRef.current = loop
    loop.start()
    return () => {
      loop.stop()
      if (loopRef.current === loop) loopRef.current = null
    }
  }, [enabled, source, store, debuggerPort])

  useEffect(() => {
    loopRef.current?.replan()
  }, [generation, debugMap])

  return status
}
