import type { PLCProjectData } from '@root/middleware/shared/ports/open-plc-types'
import type { PLCGlobalVariableList } from '@root/middleware/shared/ports/types'
import { create } from 'xmlbuilder2'

import {
  getBaseOldEditorXmlStructure,
  globalVariableToXml,
  oldEditorInstanceToXml,
  oldEditorParseDataTypesToXML,
  oldEditorParsePousToXML,
} from '../../../../frontend/utils/PLC/xml-generator/old-editor'
import { collectLibraryBlocks } from './collect-library-blocks'

/** The names that the headers of the file carry. */
export interface PlcopenXmlOptions {
  /** The name of the project. A tool that imports the file, for example CODESYS, shows it. */
  projectName?: string
  /**
   * The global variable lists. PLCopen XML has no element for them, so they go in the form that
   * CODESYS writes and reads: `globalVars` elements in an `addData` entry.
   */
  globalVariableLists?: PLCGlobalVariableList[]
}

/** The name of the `addData` entry in which CODESYS keeps its global variable lists. */
export const GLOBAL_VARS_DATA_NAME = 'http://www.3s-software.com/plcopenxml/globalvars'

const QUALIFIER_ATTRIBUTES: Record<string, string> = {
  CONSTANT: '@constant',
  RETAIN: '@retain',
  NON_RETAIN: '@nonretain',
  PERSISTENT: '@persistent',
}

const globalVariableListsToXml = (lists: PLCGlobalVariableList[]) => ({
  '@name': GLOBAL_VARS_DATA_NAME,
  '@handleUnknown': 'implementation',
  globalVars: lists.map((list) => ({
    '@name': list.name,
    ...Object.fromEntries(
      (list.qualifier ?? '')
        .split(/\s+/)
        .filter((word) => QUALIFIER_ATTRIBUTES[word])
        .map((word) => [QUALIFIER_ATTRIBUTES[word], 'true']),
    ),
    variable: list.variables.map(globalVariableToXml),
    ...(list.documentation ? { documentation: { 'xhtml:p': { $: list.documentation } } } : {}),
  })),
})

const PlcopenXmlGenerator = (projectToGenerateXML: PLCProjectData, options: PlcopenXmlOptions = {}) => {
  let xmlResult = getBaseOldEditorXmlStructure()
  xmlResult.project.fileHeader['@companyName'] = 'IOloom'
  xmlResult.project.fileHeader['@productName'] = 'IOloom'
  if (options.projectName) xmlResult.project.contentHeader['@name'] = options.projectName

  /**
   * Parse POUs
   *
   * No hardcoded "main" POU requirement here.  The compiler accepts
   * any program POU name and uses the configuration's `instances[]`
   * to pick the entry program; the editor template happens to seed a
   * POU called "main" + an instance referencing it, but the user is
   * free to rename either side (rename cascades from `updatePouName`
   * into matching instances).  A project with zero program POUs is
   * still serialisable — the resulting XML will fail downstream at
   * the IEC compile step with a clearer error than a vague editor
   * gate would produce.
   */
  xmlResult = oldEditorParsePousToXML(xmlResult, projectToGenerateXML.pous)

  /**
   * Parse data types
   */
  xmlResult = oldEditorParseDataTypesToXML(xmlResult, projectToGenerateXML.dataTypes)

  /**
   * Parse instances
   */
  xmlResult = oldEditorInstanceToXml(xmlResult, projectToGenerateXML.configuration)

  /**
   * Embed the signatures of every library block the project uses, so an ST generator
   * can type the temporaries it generates for FUNCTION outputs without
   * carrying a block library of its own.  Added last so it serialises after
   * <instances>, as the PLCopen schema requires for <addData>.
   */
  const libraryBlocks = collectLibraryBlocks(projectToGenerateXML)
  const lists = options.globalVariableLists ?? []
  const addData = [
    ...(libraryBlocks ? [libraryBlocks.data] : []),
    ...(lists.length > 0 ? [globalVariableListsToXml(lists)] : []),
  ]
  if (addData.length > 0) {
    ;(xmlResult as unknown as { project: Record<string, unknown> }).project.addData = { data: addData }
  }

  const doc = create(xmlResult)
  doc.dec({ version: '1.0', encoding: 'utf-8' })

  return { ok: true, message: 'XML generated', data: doc.end({ prettyPrint: true }) }
}

export { PlcopenXmlGenerator }
