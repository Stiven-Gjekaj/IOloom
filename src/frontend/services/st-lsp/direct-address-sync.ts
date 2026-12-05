/**
 * The language server view of the direct addresses in ST code (roadmap P12).
 *
 * STruC++ refuses a direct address in a body. The compile path writes a hidden variable in place of each address
 * (see `src/backend/shared/transpilers/direct-addresses.ts`), so the language server gets the same view: the POU
 * document names the hidden variable, and `DIRECT_ADDRESSES_URI` declares it.
 */

import {
  directAddressType,
  directAddressVariableName,
  rewriteDirectAddressesInText,
} from '../../../ioloom/program/direct-addresses'
import { directAddresses } from '../../../ioloom/program/st-lexer'
import type { PLCPou } from '../../../middleware/shared/ports/types'

/**
 * The POU document with the hidden name in place of each direct address of the body. The declarations before
 * `bodyLineOffset` stay as they are: an `AT %IX0.0` there is legal.
 */
export function withHiddenAddressNames(text: string, bodyLineOffset: number): string {
  const lines = text.split('\n')
  const head = lines.slice(0, bodyLineOffset).join('\n')
  const body = lines.slice(bodyLineOffset).join('\n')
  const rewritten = rewriteDirectAddressesInText(body, directAddressVariableName)
  if (rewritten === body) return text
  return bodyLineOffset === 0 ? rewritten : `${head}\n${rewritten}`
}

/** A `VAR_GLOBAL` block that declares the hidden variable of each address of the ST bodies, or '' with none. */
export function serializeDirectAddressGlobals(pous: readonly PLCPou[]): string {
  const declarations = new Map<string, string>()
  for (const pou of pous) {
    if (pou.body.language !== 'st' || typeof pou.body.value !== 'string') continue
    for (const { address } of directAddresses(pou.body.value)) {
      const name = directAddressVariableName(address)
      declarations.set(name, `  ${name} : ${directAddressType(address)};`)
    }
  }
  if (declarations.size === 0) return ''
  const lines = [...declarations.keys()].sort().map((name) => declarations.get(name))
  return `VAR_GLOBAL\n${lines.join('\n')}\nEND_VAR\n`
}
