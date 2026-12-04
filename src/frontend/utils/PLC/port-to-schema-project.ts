/**
 * The conversion of the store's flat port-shape `PLCProjectData` into the nested schema shape
 * that `PlcopenXmlGenerator` consumes. The export of a project and the export of single elements
 * both use it.
 */
import type { PLCProjectData as SchemaPLCProjectData } from '../../../middleware/shared/ports/open-plc-types'
import type { PLCProjectData, PouLanguage } from '../../../middleware/shared/ports/types'

/**
 * Convert the store's flat port-shape project data into the nested
 * schema shape `PlcopenXmlGenerator` expects. See file header for context.
 *
 * The port-shape `PLCBody.language` field carries a broader union
 * (upper- and lower-case variants, see `types.ts`) than the schema
 * shape expects — at runtime it's always the lowercase `PouLanguage`
 * form every other consumer (save/serialize) already assumes, so the
 * narrowing cast below is the same invariant the rest of the codebase
 * relies on, not a new assumption.
 */
export function portToSchemaProjectData(input: PLCProjectData): SchemaPLCProjectData {
  const pous = input.pous.map((pou) => {
    const variables = pou.interface?.variables ?? []
    const language = pou.body.language as PouLanguage
    if (pou.pouType === 'function') {
      return {
        type: 'function' as const,
        data: {
          language,
          name: pou.name,
          returnType: pou.interface?.returnType ?? 'BOOL',
          variables,
          body: pou.body,
          documentation: pou.documentation ?? '',
        },
      }
    }
    if (pou.pouType === 'function-block') {
      return {
        type: 'function-block' as const,
        data: {
          language,
          name: pou.name,
          variables,
          body: pou.body,
          documentation: pou.documentation ?? '',
        },
      }
    }
    return {
      type: 'program' as const,
      data: {
        language,
        name: pou.name,
        variables,
        body: pou.body,
        documentation: pou.documentation ?? '',
      },
    }
  })

  return {
    pous,
    dataTypes: input.dataTypes,
    // `globalVariableLists` is absent here: PLCopen XML has no element for a list, so the
    // generator takes the lists as an option and writes them in the form of CODESYS.
    configuration: {
      resource: {
        tasks: input.configurations.resource.tasks,
        instances: input.configurations.resource.instances,
        globalVariables: input.configurations.resource.globalVariables,
      },
    },
    servers: input.servers ?? [],
    remoteDevices: input.remoteDevices ?? [],
  } as SchemaPLCProjectData
}
