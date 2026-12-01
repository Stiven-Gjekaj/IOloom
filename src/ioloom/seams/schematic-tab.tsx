// Seam: the schematic editor in its workspace tab, with the host of the window.
import { type ReactElement, useEffect, useMemo } from 'react'

import { useOpenPLCStore } from '../../frontend/store'
import { SchematicEditor } from '../schematic/editor'
import type { SchematicHost } from '../schematic/host'
import { schematicStore } from '../schematic/store'
import type {} from './symbol-library-preload'

/** The schematic editor in its tab, with the host of the window. */
export function SchematicEditorTab(): ReactElement | null {
  const projectName = useOpenPLCStore((s) => s.project.meta.name)
  const bridge = window.ioloom?.schematic
  const host = useMemo<SchematicHost | null>(
    () =>
      bridge
        ? {
            saveExport: (n, k, d) => bridge.saveExport(n, k, d),
            pdfFont: () => bridge.pdfFont(),
            openImport: (kinds) => bridge.openImport(kinds),
          }
        : null,
    [bridge],
  )
  // The Undo and Redo of the Edit menu go to the schematic while its tab is on screen.
  useEffect(() => {
    if (!bridge) return
    const stopUndo = bridge.onUndo(() => schematicStore.getState().undo())
    const stopRedo = bridge.onRedo(() => schematicStore.getState().redo())
    return () => {
      stopUndo()
      stopRedo()
    }
  }, [bridge])
  if (!host) return null
  return <SchematicEditor host={host} projectName={projectName} />
}
