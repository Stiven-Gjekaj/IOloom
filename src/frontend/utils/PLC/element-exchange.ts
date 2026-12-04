/**
 * The exchange of single project elements (upstream issue 648): a POU or a data type goes out as a
 * PLCopen XML file or as a Structured Text file, and comes into another project again.
 *
 * An exported element takes the user POUs and the data types that it uses with it, so that it is
 * complete in the other project. The module is pure: the services write the XML, do the dialogs,
 * and change the store.
 */
import type { SystemLibrary } from '../../../middleware/shared/ports/library-types'
import type { PLCDataType, PLCPou, PLCProjectData, PLCVariableType } from '../../../middleware/shared/ports/types'
import { parseDataTypeFromText } from './data-type-declarations'
import { serializeDataTypeToText } from './data-type-serializer'
import { parseTextualPouFromString } from './pou-text-parser'
import { serializeTextualPouToString } from './pou-text-serializer'
import { parsePlcopenXml } from './xml-parser'

/** The elements that an exchange file holds. */
export interface ExchangeElements {
  pous: PLCPou[]
  dataTypes: PLCDataType[]
}

const sameName = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()

/** The names of the types that a variable type uses. A base type is not a name of the project. */
const typeNames = (type: PLCVariableType): string[] => {
  if (type.definition === 'array')
    return type.data?.baseType.definition === 'base-type' ? [] : [type.data?.baseType.value ?? '']
  return type.definition === 'base-type' ? [] : [type.value]
}

/** The type names of the blocks in a graphical body: each node of type "block" names its block. */
function blockNames(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(blockNames)
  if (!value || typeof value !== 'object') return []
  const node = value as { type?: unknown; data?: { variant?: { name?: unknown } } }
  const own = node.type === 'block' && typeof node.data?.variant?.name === 'string' ? [node.data.variant.name] : []
  return [...own, ...Object.values(value).flatMap(blockNames)]
}

/** The names of the types and the POUs that one element uses directly. */
function usedNames(element: PLCPou | PLCDataType): string[] {
  if ('pouType' in element) {
    const names = (element.interface?.variables ?? []).flatMap((v) => typeNames(v.type))
    if (element.interface?.returnType) names.push(element.interface.returnType)
    // A graphical body places blocks: the user function blocks and functions that it calls.
    return [...names, ...blockNames(element.body.value)]
  }
  if (element.derivation === 'structure') return element.variable.flatMap((v) => typeNames(v.type))
  if (element.derivation === 'array') return typeNames(element.baseType)
  return []
}

/**
 * The elements with these names, and each user POU and data type that they use, directly or
 * through another element. The order is the order of the project.
 */
export function elementsWithDependencies(project: PLCProjectData, names: string[]): ExchangeElements {
  const wanted = new Set<string>()
  const queue = [...names]
  while (queue.length > 0) {
    const name = queue.shift()!
    const element =
      project.pous.find((p) => sameName(p.name, name)) ?? project.dataTypes.find((d) => sameName(d.name, name))
    if (!element || wanted.has(element.name)) continue
    wanted.add(element.name)
    queue.push(...usedNames(element))
  }
  return {
    pous: project.pous.filter((p) => wanted.has(p.name)),
    dataTypes: project.dataTypes.filter((d) => wanted.has(d.name)),
  }
}

/** A project that holds only the elements with these names and their dependencies. */
export function elementsProject(project: PLCProjectData, names: string[]): PLCProjectData {
  const { pous, dataTypes } = elementsWithDependencies(project, names)
  return { pous, dataTypes, configurations: { resource: { tasks: [], instances: [], globalVariables: [] } } }
}

/**
 * The element as Structured Text: a POU in ST or IL as it is saved in the project, or a data type
 * as a `TYPE ... END_TYPE` block. Null for a graphical POU, which has no text form.
 */
export function elementToStructuredText(project: PLCProjectData, name: string): string | null {
  const pou = project.pous.find((p) => sameName(p.name, name))
  if (pou) {
    if (pou.body.language !== 'st' && pou.body.language !== 'il') return null
    return `${serializeTextualPouToString(pou)}\n`
  }
  const dataType = project.dataTypes.find((d) => sameName(d.name, name))
  return dataType ? serializeDataTypeToText(dataType) || null : null
}

/** True when the element has a Structured Text form. */
export const hasStructuredText = (project: PLCProjectData, name: string): boolean =>
  elementToStructuredText(project, name) !== null

const POU_HEADERS: [RegExp, string][] = [
  [/^\s*FUNCTION_BLOCK\b/im, 'function-block'],
  [/^\s*FUNCTION\b/im, 'function'],
  [/^\s*PROGRAM\b/im, 'program'],
]

/** Reads the elements of an exchange file: PLCopen XML, or one POU or data types in Structured Text. */
export function elementsFromFile(
  fileName: string,
  content: string,
  systemLibraries: SystemLibrary[] = [],
): ExchangeElements & { warnings: string[] } {
  if (!/\.st$/i.test(fileName)) {
    const { projectData, warnings } = parsePlcopenXml(content, { systemLibraries })
    return { pous: projectData.pous, dataTypes: projectData.dataTypes, warnings }
  }
  // The comments are blanked first, so that a word in a comment is not taken as a header.
  const code = content.replace(/\(\*[\s\S]*?\*\)/g, (c) => c.replace(/[^\n]/g, ' '))
  if (/^\s*TYPE\b/im.test(code)) {
    const result = parseDataTypeFromText(content)
    if (result.error) throw new Error(`The data type could not be read: ${result.error}`)
    return { pous: [], dataTypes: result.dataType ? [result.dataType] : [], warnings: [] }
  }
  const pouType = POU_HEADERS.find(([header]) => header.test(code))?.[1]
  if (!pouType) throw new Error('The file has no PROGRAM, FUNCTION_BLOCK, FUNCTION, or TYPE declaration.')
  const pou = parseTextualPouFromString(content, 'st', pouType)
  const { variablesText: _text, ...rest } = pou as PLCPou & { variablesText?: string }
  return { pous: [rest], dataTypes: [], warnings: [] }
}
