/**
 * The names that the ST and IL editor shows a debug value beside, with the pattern that finds each one in a line.
 */

import { GLOBAL_CONFIG_NAME } from './debug-variable-finder'

export interface DebugInlineName {
  /** The text in the body, for example `Start`, `T1.Q` or `%IX0.0`. */
  expr: string
  /** The debug key of the value. */
  key: string
  pattern: RegExp
}

/** The key of a direct address starts so (roadmap P12): see `debug-direct-addresses`. */
const ADDRESS_KEY_PREFIX = `${GLOBAL_CONFIG_NAME}:%`

/**
 * One name for each polled key of the POU (`prefix` is `<pou>:` or the prefix of the selected FB instance), and one
 * for each direct address. The longest name comes first, so `T1.Q` wins over `T1`.
 */
export function debugInlineNames(keys: Iterable<string>, prefix: string): DebugInlineName[] {
  const out: DebugInlineName[] = []
  for (const key of keys) {
    let expr: string
    if (key.startsWith(prefix)) expr = key.slice(prefix.length)
    else if (key.startsWith(ADDRESS_KEY_PREFIX)) expr = key.slice(GLOBAL_CONFIG_NAME.length + 1)
    else continue
    const escaped = expr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // "\b" does not agree before "%", so an address needs its own start.
    const start = expr.startsWith('%') ? '(?<![\\w%])' : '\\b'
    out.push({ expr, key, pattern: new RegExp(`${start}${escaped}(?![\\w.\\[])`, 'gi') })
  }
  return out.sort((a, b) => b.expr.length - a.expr.length)
}

/** Each direct address that the polled keys hold (roadmap P12), as the body spells it, with its debug key. */
export function directAddressExpressions(keys: Iterable<string>): Map<string, string> {
  const expressions = new Map<string, string>()
  for (const key of keys)
    if (key.startsWith(ADDRESS_KEY_PREFIX)) expressions.set(key.slice(GLOBAL_CONFIG_NAME.length + 1), key)
  return expressions
}
