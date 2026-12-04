// Seam: the signals and the PLCopen export. A global variable with the name of a signal goes out
// with the comment of the signal and its place in the schematic (work item I4).
import type { PLCGlobalVariableList, PLCVariable } from '../../middleware/shared/ports/types'
import type { Schematic } from '../model/schematic'
import { exportedSignalComment } from '../model/signals'
import { schematicStore } from '../schematic/store'

/** The variables, each with the comment of its signal. A variable with no signal does not change. */
export function withSignalComments(
  variables: PLCVariable[],
  s: Schematic = schematicStore.getState().history.present,
): PLCVariable[] {
  if (s.signals.length === 0) return variables
  const byName = new Map(s.signals.map((g) => [g.name.toUpperCase(), g]))
  return variables.map((v) => {
    const g = byName.get(v.name.toUpperCase())
    return g ? { ...v, documentation: exportedSignalComment(s, g, v.documentation ?? '') } : v
  })
}

/** The global variable lists, each variable with the comment of its signal. */
export const listsWithSignalComments = (
  lists: PLCGlobalVariableList[],
  s: Schematic = schematicStore.getState().history.present,
): PLCGlobalVariableList[] => lists.map((l) => ({ ...l, variables: withSignalComments(l.variables, s) }))
