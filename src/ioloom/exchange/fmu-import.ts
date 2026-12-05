// Reads a Functional Mock-up Unit (`.fmu`, FMI 2.0 or 3.0): the `modelDescription.xml` in the zip
// file, and the names of the binaries and the sources. The import does not load a binary. This
// file has no dependency on Node, Electron, or React.
import { XMLParser } from 'fast-xml-parser'
import JSZip from 'jszip'

import type { FmuCausality, FmuKind, FmuSetup, FmuVariable } from '../model/fmu'
import { ids } from '../model/ops'

/** The largest `modelDescription.xml` that the import reads. A model of a course is much smaller. */
export const MODEL_DESCRIPTION_LIMIT = 16 * 1024 * 1024

type X = Record<string, unknown>

/** The type elements of FMI 3.0, and of the ScalarVariable of FMI 2.0. */
const FMI3_TYPES = [
  'Float32',
  'Float64',
  'Int8',
  'UInt8',
  'Int16',
  'UInt16',
  'Int32',
  'UInt32',
  'Int64',
  'UInt64',
  'Boolean',
  'String',
  'Binary',
  'Enumeration',
  'Clock',
]
const FMI2_TYPES = ['Real', 'Integer', 'Boolean', 'String', 'Enumeration']

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name, _path, _leaf, isAttribute) =>
    !isAttribute && (name === 'ScalarVariable' || FMI3_TYPES.includes(name) || name.endsWith('Type')),
})

const rec = (v: unknown): X => (v && typeof v === 'object' && !Array.isArray(v) ? (v as X) : {})
const list = (v: unknown): X[] => (Array.isArray(v) ? v.map(rec) : v === undefined ? [] : [rec(v)])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const opt = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

function kindOf(type: string): FmuKind {
  if (type === 'Real' || type === 'Float32' || type === 'Float64') return 'real'
  if (type === 'Integer' || type === 'Enumeration' || /^U?Int(8|16|32|64)$/.test(type)) return 'integer'
  if (type === 'Boolean') return 'boolean'
  if (type === 'String') return 'string'
  return 'other'
}

const CAUSALITY: Record<string, FmuCausality> = {
  input: 'input',
  output: 'output',
  parameter: 'parameter',
  structuralParameter: 'parameter',
}

/** What the model description gives. The caller adds the ID, the file name, and the zip contents. */
export type ModelDescription = Omit<FmuSetup, 'id' | 'fileName' | 'platforms' | 'hasSources' | 'links'>

/** Reads the text of a `modelDescription.xml` of FMI 2.0 or 3.0. */
export function readModelDescription(xml: string): ModelDescription {
  const root = rec(rec(parser.parse(xml)).fmiModelDescription)
  if (Object.keys(root).length === 0) throw new Error('The file has no <fmiModelDescription>.')
  const version = str(root['@fmiVersion'])
  const fmiVersion = version.startsWith('2.') ? '2.0' : version.startsWith('3.') ? '3.0' : null
  if (!fmiVersion) throw new Error(`The FMU has FMI version "${version}". IOloom reads FMI 2.0 and 3.0.`)

  const interfaces: ModelDescription['interfaces'] = []
  let modelIdentifier = ''
  for (const kind of ['ModelExchange', 'CoSimulation'] as const) {
    const e = root[kind]
    if (e === undefined) continue
    interfaces.push(kind)
    modelIdentifier ||= str(rec(e)['@modelIdentifier'])
  }
  if (interfaces.length === 0) {
    const scheduled = root.ScheduledExecution !== undefined ? ' It is only for Scheduled Execution.' : ''
    throw new Error(`The FMU is not for Model Exchange or Co-Simulation.${scheduled}`)
  }

  // The unit of each declared type.
  const units = new Map<string, string>()
  const types = rec(root.TypeDefinitions)
  for (const t of list(types.SimpleType)) {
    const inner = rec(rec(t).Real)
    if (opt(inner['@unit'])) units.set(str(t['@name']), str(inner['@unit']))
  }
  for (const [tag, value] of Object.entries(types)) {
    if (!tag.endsWith('Type') || tag === 'SimpleType') continue
    for (const t of list(value)) if (opt(t['@unit'])) units.set(str(t['@name']), str(t['@unit']))
  }

  const variables: FmuVariable[] = []
  const add = (attrs: X, type: string, detail: X, isArray: boolean) => {
    const causality = CAUSALITY[str(attrs['@causality'])]
    if (!causality) return
    const declared = str(detail['@declaredType'] ?? attrs['@declaredType'])
    const v: FmuVariable = {
      name: str(attrs['@name']),
      valueReference: Number(str(attrs['@valueReference'])),
      causality,
      type,
      kind: isArray ? 'other' : kindOf(type),
    }
    // A String or a Binary of FMI 3.0 gives its start value in a <Start> element.
    const start = opt(detail['@start']) ?? opt(list(detail.Start)[0]?.['@value'])
    const unit = opt(detail['@unit']) ?? units.get(declared)
    const description = opt(attrs['@description'])
    if (start !== undefined) v.start = start
    if (unit !== undefined) v.unit = unit
    if (description !== undefined) v.description = description
    if (v.name && Number.isInteger(v.valueReference) && v.valueReference >= 0) variables.push(v)
  }
  const modelVariables = rec(root.ModelVariables)
  if (fmiVersion === '2.0') {
    for (const sv of list(modelVariables.ScalarVariable)) {
      const type = FMI2_TYPES.find((t) => sv[t] !== undefined) ?? 'other'
      // The parser gives Boolean and Enumeration as a list, because FMI 3.0 has elements of that name.
      add(sv, type, list(sv[type])[0] ?? {}, false)
    }
  } else {
    // The parser groups the elements by type, so the order is the order of the value references.
    const all = FMI3_TYPES.flatMap((type) => list(modelVariables[type]).map((e) => ({ type, e })))
    for (const { type, e } of all) add(e, type, e, e.Dimension !== undefined)
    variables.sort((a, b) => a.valueReference - b.valueReference)
  }

  const stepSize = Number(str(rec(root.DefaultExperiment)['@stepSize']))
  return {
    modelName: str(root['@modelName']),
    fmiVersion,
    modelIdentifier,
    token: str(fmiVersion === '2.0' ? root['@guid'] : root['@instantiationToken']),
    interfaces,
    ...(Number.isFinite(stepSize) && stepSize > 0 ? { stepSize } : {}),
    variables,
  }
}

/** Reads the bytes of an `.fmu` file. The FMU gets a new ID and no links. */
export async function readFmu(data: Uint8Array, fileName: string): Promise<FmuSetup> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(data)
  } catch {
    throw new Error(`${fileName} is not an FMU: it is not a zip file.`)
  }
  const entry = zip.file('modelDescription.xml')
  if (!entry) throw new Error(`${fileName} is not an FMU: it has no modelDescription.xml.`)
  // JSZip knows the size before it expands the file, so a very large file does not fill the memory.
  const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
  if (size !== undefined && size > MODEL_DESCRIPTION_LIMIT)
    throw new Error(`The modelDescription.xml of ${fileName} is larger than 16 MB.`)
  const description = readModelDescription(await entry.async('string'))
  const names = Object.keys(zip.files)
  const platforms = [...new Set(names.flatMap((n) => /^binaries\/([^/]+)\/[^/]+$/.exec(n)?.slice(1) ?? []))].sort()
  const hasSources = names.some((n) => /^sources\/[^/]+\.c$/.test(n))
  return { id: ids.next(), fileName, ...description, platforms, hasSources, links: [] }
}
