/**
 * Debug support for SFC POUs. The compiler sees the ST of a chart, with the
 * variables that `generateSfcSt` declares (the steps, the step timers and
 * the transition flags). The project does not hold these variables, so the
 * debug tree and the poller add them here. Then `<step>.X` and the
 * transition flags have a debug address like any other variable.
 */

import type { PLCDataType, PLCPou, PLCVariable } from '../../../middleware/shared/ports/types'
import { analyzeSfcChart } from '../../../middleware/shared/utils/sfc/analyze'
import { generateSfcSt, SFC_STEP_TYPE, SFC_STEP_TYPE_FIELDS } from '../../../middleware/shared/utils/sfc/generate-st'
import { isSfcChart, type SfcChart } from '../../../middleware/shared/utils/sfc/schema'

/** The chart of the POU, or undefined when the POU is not an SFC POU with a chart. */
export function sfcChartOf(pou: Pick<PLCPou, 'body'>): SfcChart | undefined {
  return pou.body.language === 'sfc' && isSfcChart(pou.body.value) ? pou.body.value : undefined
}

/** The variables that the ST of the chart declares, in the shape of the project. */
export function sfcGeneratedVariables(chart: SfcChart): PLCVariable[] {
  return generateSfcSt(chart).variables.map((variable) => ({
    name: variable.name,
    class: 'local',
    type:
      variable.type.definition === 'base-type'
        ? { definition: 'base-type', value: variable.type.value as 'BOOL' }
        : variable.type.value === SFC_STEP_TYPE
          ? { definition: 'user-data-type', value: SFC_STEP_TYPE }
          : { definition: 'derived', value: variable.type.value },
    location: '',
    documentation: '',
    debug: false,
  }))
}

/** The POUs, where each SFC POU also declares the variables of its chart. */
export function withSfcDebugVariables(pous: PLCPou[]): PLCPou[] {
  if (!pous.some((pou) => sfcChartOf(pou))) return pous
  return pous.map((pou) => {
    const chart = sfcChartOf(pou)
    if (!chart) return pou
    const variables = pou.interface?.variables ?? []
    return { ...pou, interface: { ...pou.interface, variables: [...variables, ...sfcGeneratedVariables(chart)] } }
  })
}

/** The step structure type, in the shape of the project. */
export function sfcStepDataType(): PLCDataType {
  return {
    name: SFC_STEP_TYPE,
    derivation: 'structure',
    variable: SFC_STEP_TYPE_FIELDS.map((field) => ({
      name: field.name,
      type: { definition: 'base-type', value: field.type },
    })),
  } as PLCDataType
}

/** The data types, with the step type when a POU holds a chart. */
export function withSfcDebugDataTypes(dataTypes: PLCDataType[], pous: PLCPou[]): PLCDataType[] {
  if (!pous.some((pou) => sfcChartOf(pou))) return dataTypes
  if (dataTypes.some((dataType) => dataType.name.toUpperCase() === SFC_STEP_TYPE)) return dataTypes
  return [...dataTypes, sfcStepDataType()]
}

/** The names of the variables that the chart view shows in a debug session. */
export interface SfcWatchedName {
  elementId: string
  /** `<step>.X` for a step, the condition flag for a transition. */
  name: string
  kind: 'step' | 'transition'
}

export function sfcWatchedNames(chart: SfcChart): SfcWatchedName[] {
  const analysis = analyzeSfcChart(chart)
  return [
    ...analysis.steps.map((step) => ({ elementId: step.id, name: `${step.name}.X`, kind: 'step' as const })),
    ...analysis.transitions.map((transition) => ({
      elementId: transition.id,
      name: transition.conditionVariable,
      kind: 'transition' as const,
    })),
  ]
}
