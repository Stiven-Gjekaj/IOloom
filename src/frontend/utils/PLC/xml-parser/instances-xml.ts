import type {
  PLCGlobalVariableList,
  PLCInstance,
  PLCTask,
  PLCVariable,
} from '../../../../middleware/shared/ports/types'
import { instanceProgram, taskInterval } from './codesys-extras'
import { parseVariableXml } from './variable-xml'
import { asArray, asRecord, asString } from './xml-node'

export interface ParsedConfiguration {
  resource: {
    tasks: PLCTask[]
    instances: PLCInstance[]
    globalVariables: PLCVariable[]
  }
}

/** What the configuration gives besides the resource: lists for qualified globals, and warnings. */
export interface ConfigurationExtras {
  globalVariableLists: PLCGlobalVariableList[]
  warnings: string[]
}

const QUALIFIERS: [attribute: string, word: string][] = [
  ['@constant', 'CONSTANT'],
  ['@retain', 'RETAIN'],
  ['@nonretain', 'NON_RETAIN'],
  ['@persistent', 'PERSISTENT'],
]

// Reverse of `oldEditorInstanceToXml` (xml-generator/old-editor/instances-xml.ts).
// An Interrupt task has no `@interval` in the XML (only Cyclic tasks do), so
// its original interval value can't be recovered here: it comes back as ''.
//
// OpenPLC Editor v3 and Beremiz write more than one resource, and global variables both in the
// configuration and in each resource, sometimes in several blocks with a qualifier such as
// `constant="true"`. The tasks of all resources and all plain global variables come into the one
// resource of IOloom. A qualified block becomes a global variable list, because a plain global
// variable has no qualifier.
export function parseConfigurationXml(
  instancesXml: unknown,
  extras: ConfigurationExtras = { globalVariableLists: [], warnings: [] },
): ParsedConfiguration {
  const configurations = asArray(asRecord(asRecord(instancesXml).configurations).configuration).map(asRecord)
  const configuration = configurations[0] ?? {}
  if (configurations.length > 1) {
    extras.warnings.push(
      `Only the configuration "${asString(configuration['@name'])}" was imported; ${configurations.length - 1} other configuration(s) were skipped`,
    )
  }
  const resources = asArray(configuration.resource).map(asRecord)

  const tasks: PLCTask[] = []
  const instances: PLCInstance[] = []

  for (const resource of resources) {
    for (const taskXmlRaw of asArray(resource.task)) {
      const taskXml = asRecord(taskXmlRaw)
      const name = asString(taskXml['@name'])
      // CODESYS writes the interval as an XML duration (roadmap P14).
      const interval = taskInterval(taskXml)
      const triggering: 'Cyclic' | 'Interrupt' = interval !== null ? 'Cyclic' : 'Interrupt'

      tasks.push({
        name,
        triggering,
        interval: interval ?? '',
        priority: Number(asString(taskXml['@priority'])),
      })

      for (const poRaw of asArray(taskXml.pouInstance)) {
        const po = asRecord(poRaw)
        instances.push({ name: asString(po['@name']), task: name, program: instanceProgram(po) })
      }
    }
  }

  const globalVariables: PLCVariable[] = []
  const blocks = [...asArray(configuration.globalVars), ...resources.flatMap((r) => asArray(r.globalVars))].map(
    asRecord,
  )
  const taken = new Set<string>()
  for (const block of blocks) {
    const qualifier = QUALIFIERS.filter(([attribute]) => asString(block[attribute]) === 'true')
      .map(([, word]) => word)
      .join(' ')
    const variables = asArray(block.variable)
      .map((v) => parseVariableXml(v, 'global'))
      .filter((v) => {
        const key = v.name.toUpperCase()
        if (!taken.has(key)) {
          taken.add(key)
          return true
        }
        extras.warnings.push(`Global variable "${v.name}" is declared more than once; only the first was imported`)
        return false
      })
    if (!qualifier) {
      globalVariables.push(...variables)
      continue
    }
    const name = `GVL_${qualifier.replace(/ /g, '_')}`
    const list = extras.globalVariableLists.find((l) => l.name === name)
    if (list) list.variables.push(...variables)
    else extras.globalVariableLists.push({ name, qualifier, variables })
  }

  return { resource: { tasks, instances, globalVariables } }
}
