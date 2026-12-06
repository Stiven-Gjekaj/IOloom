/**
 * SFC POUs: the compiler does not read the IEC text form of SFC, so the
 * transpiler turns each chart into ST before it emits the POU. The chart
 * becomes an ST body and some local variables (see `generateSfcSt`).
 *
 * The adapters (`from-schema.ts`, `../transpile-from-port.ts`) call these
 * helpers, so the rest of the transpiler sees an ordinary ST POU.
 */

import { generateSfcSt, SFC_STEP_TYPE, SFC_STEP_TYPE_FIELDS } from '../../../../middleware/shared/utils/sfc/generate-st'
import type { SfcChart } from '../../../../middleware/shared/utils/sfc/schema'
import type { TranspileDataType, TranspilePou } from './types'

/** Give the POU the ST body and the variables of its chart. */
export function lowerSfcPou(pou: TranspilePou, chart: SfcChart): TranspilePou {
  const result = generateSfcSt(chart)
  const issues = result.issues.map((issue) => issue.message)
  if (pou.pouType === 'function') {
    issues.push('A function cannot hold an SFC chart, because a function has no state between calls.')
  }
  const generated = result.variables.map((variable) => ({
    name: variable.name,
    class: 'local' as const,
    type: variable.type,
    ...(variable.initialValue !== undefined ? { initialValue: variable.initialValue } : {}),
  }))
  return {
    ...pou,
    interface: { ...pou.interface, variables: [...pou.interface.variables, ...generated] },
    body: { language: 'st', value: result.body },
    ...(issues.length > 0 ? { sfcIssues: issues } : {}),
  }
}

/** The structure type of the steps, `<step>.X` and `<step>.T`. */
export function sfcStepDataType(): TranspileDataType {
  return {
    name: SFC_STEP_TYPE,
    derivation: 'structure',
    variable: SFC_STEP_TYPE_FIELDS.map((field) => ({
      name: field.name,
      type: { definition: 'base-type', value: field.type },
    })),
  }
}

/** Add the step type when a POU holds a chart and no data type has the same name. */
export function withSfcStepType(dataTypes: TranspileDataType[], hasChart: boolean): TranspileDataType[] {
  if (!hasChart) return dataTypes
  if (dataTypes.some((dataType) => dataType.name.toUpperCase() === SFC_STEP_TYPE)) return dataTypes
  return [...dataTypes, sfcStepDataType()]
}
