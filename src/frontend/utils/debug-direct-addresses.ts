/**
 * The debugger view of the direct addresses in the code (roadmap P12).
 *
 * The compile path declares a hidden global variable for each address that a body uses (`_IX0_0 AT %IX0.0`), or uses
 * the global variable that the user declares at the address. The debugger shows the address, not the hidden name:
 * a contact on `%IX0.0`, an address in an ST body, and a force all use the key `Config0:%IX0.0`. One key for all the
 * POUs, because the variable is global.
 */

import type { DebugTreeNode, PLCVariable } from '../../middleware/shared/ports/types'
import {
  directAddressType,
  isDirectAddress,
  normalizeDirectAddress,
} from '../../middleware/shared/utils/direct-addresses'
import type { DebugVariableEntry } from './debug-parser'
import { buildGlobalCompositeKey, buildGlobalDebugPath } from './debug-variable-finder'

/** A hidden variable name, for example _IX0_0 or _QW4. */
const HIDDEN_NAME = /^_([IQM][XBWDL]?)([0-9]+(?:_[0-9]+)*)$/i

/** The address of a hidden variable name (_IX0_0 gives %IX0.0), or null when the name is not one. */
export function directAddressOfHiddenName(name: string): string | null {
  const match = HIDDEN_NAME.exec(name)
  if (!match) return null
  return normalizeDirectAddress(`%${match[1]}${match[2].replace(/_/g, '.')}`)
}

/** The debug key of an address: `Config0:%IX0.0`. */
export function directAddressCompositeKey(address: string): string {
  return buildGlobalCompositeKey(normalizeDirectAddress(address))
}

/**
 * One debug tree node for each address that the program reads or writes. The node shows the address, and its
 * value comes from the hidden variable, or from the global variable that the user declares at the address.
 */
export function directAddressDebugNodes(
  debugVariables: readonly DebugVariableEntry[],
  globalVariables: readonly PLCVariable[],
): DebugTreeNode[] {
  const byPath = new Map(debugVariables.map((entry) => [entry.name, entry]))
  const nodes = new Map<string, DebugTreeNode>()
  const add = (address: string, variableName: string) => {
    const key = directAddressCompositeKey(address)
    const entry = byPath.get(buildGlobalDebugPath(variableName))
    if (!entry || nodes.has(key)) return
    nodes.set(key, {
      name: normalizeDirectAddress(address),
      fullPath: entry.name,
      compositeKey: key,
      type: directAddressType(address),
      isComplex: false,
      debugIndex: entry.index,
    })
  }

  for (const global of globalVariables) {
    if (global.location && isDirectAddress(global.location)) add(global.location, global.name)
  }
  for (const entry of debugVariables) {
    const address = directAddressOfHiddenName(entry.name)
    if (address !== null) add(address, entry.name)
  }
  return [...nodes.values()]
}
