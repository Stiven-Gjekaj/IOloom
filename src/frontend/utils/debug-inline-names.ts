/**
 * The direct addresses that the ST and IL editor shows a debug value beside (roadmap P12).
 */

import { GLOBAL_CONFIG_NAME } from './debug-variable-finder'

/** The key of a direct address starts so (roadmap P12): see `debug-direct-addresses`. */
const ADDRESS_KEY_PREFIX = `${GLOBAL_CONFIG_NAME}:%`

/** Each direct address that the polled keys hold (roadmap P12), as the body spells it, with its debug key. */
export function directAddressExpressions(keys: Iterable<string>): Map<string, string> {
  const expressions = new Map<string, string>()
  for (const key of keys)
    if (key.startsWith(ADDRESS_KEY_PREFIX)) expressions.set(key.slice(GLOBAL_CONFIG_NAME.length + 1), key)
  return expressions
}
