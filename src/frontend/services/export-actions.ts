/**
 * Export the live project as PLCopen XML.
 *
 * Converts the store's flat port-shape `PLCProjectData`
 * (`middleware/shared/ports/types.ts`) into the discriminated-union schema
 * shape `PlcopenXmlGenerator` consumes (`middleware/shared/ports/open-plc-types.ts`
 * — nested `{type,data:{...}}` POUs, singular `configuration`), generates the
 * XML, and hands it to the platform port for persistence (native save dialog
 * on desktop, browser download on web).
 *
 * The conversion mirrors the web compiler adapter's `portToSchemaProjectData`
 * (`middleware/adapters/web/compiler-adapter.ts`) but is kept local and
 * stripped of compile-only concerns (`originalCppPous` and other preprocessor
 * sidecars) since this is a plain export, not a compile.
 */

import { PlcopenXmlGenerator } from '../../backend/shared/utils/PLC/plcopen-xml-generator'
import { listsWithSignalComments, withSignalComments } from '../../ioloom/seams/signal-export'
import type { ProjectPort } from '../../middleware/shared/ports/project-port'
import type { PLCProjectData } from '../../middleware/shared/ports/types'
import type { OpenPLCStore } from '../store'
import { elementsProject } from '../utils/PLC/element-exchange'
import { portToSchemaProjectData } from '../utils/PLC/port-to-schema-project'
import { toast } from '../utils/toast'

/** The elements with these names, with the POUs and data types that they use, as a PLCopen XML file. */
export const elementsToPlcopenXml = (project: PLCProjectData, names: string[], projectName: string): string =>
  PlcopenXmlGenerator(portToSchemaProjectData(elementsProject(project, names)), { projectName }).data

/**
 * Export the currently open project as a PLCopen XML file.
 * Equivalent to File → "Export to PLCOpen XML".
 */
export async function executeExportPlcopen(
  store: OpenPLCStore,
  projectPort: ProjectPort,
): Promise<{ success: boolean }> {
  const state = store.getState()

  try {
    const schemaData = portToSchemaProjectData(state.project.data)
    // The globals of the signals go out with the comments and the places from the schematic.
    schemaData.configuration.resource.globalVariables = withSignalComments(
      schemaData.configuration.resource.globalVariables,
    )
    const xmlResult = PlcopenXmlGenerator(schemaData, {
      projectName: state.project.meta.name,
      globalVariableLists: listsWithSignalComments(state.project.data.globalVariableLists ?? []),
    })

    if (!xmlResult.ok || !xmlResult.data) {
      toast({
        title: 'Error exporting PLCopen XML',
        description: xmlResult.message || 'Failed to generate the PLCopen XML.',
        variant: 'fail',
      })
      return { success: false }
    }

    const fileName = `${state.project.meta.name}.xml`
    const exportResult = await projectPort.exportPlcopenFile(fileName, xmlResult.data)

    // Dismissing the save dialog is an ordinary outcome and says nothing to the user.
    if (exportResult.canceled) return { success: false }

    if (!exportResult.success) {
      toast({
        title: 'Error exporting PLCopen XML',
        description: exportResult.error ?? 'Failed to save the exported file.',
        variant: 'fail',
      })
      return { success: false }
    }

    toast({
      title: 'Project exported',
      description: `"${fileName}" was exported successfully.`,
      variant: 'default',
    })
    return { success: true }
  } catch (err) {
    toast({
      title: 'Error exporting PLCopen XML',
      description: err instanceof Error ? err.message : 'An unexpected error occurred while exporting.',
      variant: 'fail',
    })
    return { success: false }
  }
}
