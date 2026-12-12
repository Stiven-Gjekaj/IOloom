/**
 * Export of one POU or data type, and import of POUs and data types into the open project
 * (upstream issue 648). Unlike "Import PLCopen XML", an import adds to the project and replaces
 * nothing: an element with a name that the project has is skipped and named in the message.
 */
import { vendorElementsFromFile } from '../../ioloom/seams/vendor-import'
import type { ProjectPort } from '../../middleware/shared/ports/project-port'
import type { OpenPLCStore } from '../store'
import { elementsFromFile, elementToStructuredText } from '../utils/PLC/element-exchange'
import { toast } from '../utils/toast'
import { elementsToPlcopenXml } from './export-actions'

export type ExchangeFormat = 'xml' | 'st'

/** Exports the element with this name as a PLCopen XML file or as a Structured Text file. */
export async function executeExportElement(
  store: OpenPLCStore,
  projectPort: ProjectPort,
  name: string,
  format: ExchangeFormat,
): Promise<{ success: boolean }> {
  const { project } = store.getState()
  const content =
    format === 'xml' ? elementsToPlcopenXml(project.data, [name], name) : elementToStructuredText(project.data, name)
  if (content === null) {
    toast({ title: 'Export failed', description: `"${name}" has no Structured Text form.`, variant: 'fail' })
    return { success: false }
  }
  const fileName = `${name}.${format}`
  const result = await projectPort.exportPlcopenFile(fileName, content)
  if (result.canceled) return { success: false }
  if (!result.success) {
    toast({ title: 'Export failed', description: result.error ?? `"${fileName}" was not written.`, variant: 'fail' })
    return { success: false }
  }
  toast({ title: 'Element exported', description: `"${fileName}" was exported.`, variant: 'default' })
  return { success: true }
}

/**
 * Picks a PLCopen XML, Structured Text, L5X or SimaticML file and adds its POUs and data types.
 * The vendor seam reads an L5X or a SimaticML file. The upstream reader reads the other files.
 */
export async function executeImportElements(
  store: OpenPLCStore,
  projectPort: ProjectPort,
): Promise<{ success: boolean; added: string[]; skipped: string[] }> {
  const none = { success: false, added: [], skipped: [] }
  const picked = await projectPort.pickElementImportFile()
  if (!picked.success || picked.content === undefined) return none

  let elements: ReturnType<typeof elementsFromFile>
  try {
    const fileName = picked.fileName ?? ''
    elements =
      vendorElementsFromFile(fileName, picked.content) ??
      elementsFromFile(fileName, picked.content, store.getState().libraries.system)
  } catch (err) {
    toast({
      title: 'Import failed',
      description: err instanceof Error ? err.message : 'The file could not be read.',
      variant: 'fail',
    })
    return none
  }

  const added: string[] = []
  const skipped: string[] = []
  // The data types come first, because a POU can use them.
  for (const dataType of elements.dataTypes) {
    const result = store.getState().datatypeActions.add(dataType)
    ;(result.ok ? added : skipped).push(dataType.name)
  }
  for (const pou of elements.pous) {
    const result = store.getState().pouActions.add(pou)
    ;(result.ok ? added : skipped).push(pou.name)
  }
  for (const warning of elements.warnings) console.warn(`[Element import] ${warning}`)

  const parts = [
    added.length > 0 ? `Added: ${added.join(', ')}.` : 'Nothing was added.',
    skipped.length > 0 ? `Skipped, because the name is in use: ${skipped.join(', ')}.` : '',
    elements.warnings.length > 0 ? `${elements.warnings.length} warning(s), see console.` : '',
  ]
  toast({
    title: 'Elements imported',
    description: parts.filter(Boolean).join(' '),
    variant: skipped.length > 0 || elements.warnings.length > 0 ? 'warn' : 'default',
  })
  return { success: added.length > 0, added, skipped }
}
