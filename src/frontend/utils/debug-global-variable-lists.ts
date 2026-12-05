/**
 * The debug view of the Global Variable Lists (upstream issue 1340).
 *
 * The compiler emits a list as a STRUCT type, one configuration global of that type
 * named after the list, and a `VAR_EXTERNAL` of it in each POU that uses it (see
 * `fromSchemaShape`). The editor model holds none of these three. So the debugger
 * describes each list here in the same shape, and a member such as
 * `Equipment.Motor2.Running` resolves like a member of any other global struct:
 * the composite key is `Config0:Equipment.Motor2.Running`, and the debug path is
 * `EQUIPMENT.MOTOR2.RUNNING`.
 */

import type { PLCDataType, PLCGlobalVariableList, PLCVariable } from '../../middleware/shared/ports/types'
import { globalVariableListTypeName } from './PLC/global-variable-list-serializer'

/** The compiler drops a list with no members, because an empty STRUCT is not legal. */
function usableLists(lists: ReadonlyArray<PLCGlobalVariableList>): PLCGlobalVariableList[] {
  return lists.filter((list) => list.variables.length > 0)
}

/** One `VAR_EXTERNAL` for each list, as the compiler declares it in a POU that uses the list. */
export function globalVariableListExternals(lists: ReadonlyArray<PLCGlobalVariableList>): PLCVariable[] {
  return usableLists(lists).map((list) => ({
    name: list.name,
    class: 'external',
    type: { definition: 'user-data-type', value: globalVariableListTypeName(list.name) },
    location: '',
    documentation: '',
  }))
}

/** The STRUCT type that backs each list. */
export function globalVariableListDataTypes(lists: ReadonlyArray<PLCGlobalVariableList>): PLCDataType[] {
  return usableLists(lists).map((list) => ({
    name: globalVariableListTypeName(list.name),
    derivation: 'structure',
    variable: list.variables.map((variable) => ({ name: variable.name, type: variable.type })),
  }))
}
