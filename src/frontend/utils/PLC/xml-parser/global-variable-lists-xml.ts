import type { PLCGlobalVariableList } from '../../../../middleware/shared/ports/types'
import { parseDocumentationXml, parseVariableXml } from './variable-xml'
import { asArray, asRecord, asString } from './xml-node'

/** The name of the `addData` entry in which CODESYS keeps its global variable lists. */
const GLOBAL_VARS_DATA_NAME = 'http://www.3s-software.com/plcopenxml/globalvars'

const QUALIFIERS: [attribute: string, word: string][] = [
  ['@constant', 'CONSTANT'],
  ['@retain', 'RETAIN'],
  ['@nonretain', 'NON_RETAIN'],
  ['@persistent', 'PERSISTENT'],
]

const listFromXml = (xml: unknown): PLCGlobalVariableList => {
  const list = asRecord(xml)
  const qualifier = QUALIFIERS.filter(([attribute]) => asString(list[attribute]) === 'true')
    .map(([, word]) => word)
    .join(' ')
  const documentation = parseDocumentationXml(list.documentation)
  return {
    name: asString(list['@name']),
    variables: asArray(list.variable).map((v) => parseVariableXml(v, 'global')),
    ...(qualifier ? { qualifier } : {}),
    ...(documentation ? { documentation } : {}),
  }
}

/**
 * The global variable lists in the `addData` entries that CODESYS writes. CODESYS puts them in
 * the `addData` of the project when it exports objects, and in the `addData` of the resource when
 * it exports a device with its application. Each place is read.
 */
export function parseGlobalVariableListsXml(...addDataXml: unknown[]): PLCGlobalVariableList[] {
  return addDataXml.flatMap((addData) =>
    asArray(asRecord(addData).data)
      .map(asRecord)
      .filter((entry) => entry['@name'] === GLOBAL_VARS_DATA_NAME)
      .flatMap((entry) => asArray(entry.globalVars).map(listFromXml)),
  )
}
