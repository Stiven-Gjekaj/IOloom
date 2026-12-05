// The variables behind the direct addresses of a program, for example %IX0.0 in `%QX0.0 := %IX0.0;`.
//
// IEC 61131-3 permits a direct address in the code, and CODESYS and Machine Expert accept it. The compiler STruC++
// reads a direct address only in a declaration (`AT %IX0.0`). So the compile path declares one hidden global variable
// at each address that the code uses, and writes the name of that variable in place of the address. The debugger
// uses the same rules to find the value of an address. This file has no dependency on Node, Electron, or React.

import { directAddresses } from './st-lexer'

/** A complete direct address, for example %IX0.0, %QW4 or %MD10. The case of the letters is free. */
const DIRECT_ADDRESS = /^%([IQM])([XBWDL]?)([0-9]+(?:\.[0-9]+)*)$/i

/** True when `text` is one complete direct address, with no other text. Spaces at the two ends are permitted. */
export function isDirectAddress(text: string): boolean {
  return DIRECT_ADDRESS.test(text.trim())
}

/** The address in capital letters, with no spaces. Two spellings of one address give the same text. */
export function normalizeDirectAddress(address: string): string {
  return address.trim().toUpperCase()
}

/**
 * The name of the hidden variable at an address: "%" and each "." become "_", so %IX0.0 gives _IX0_0.
 *
 * The name has the same length as the address. So the rewrite of a body does not move a word on its line, and the
 * line and the column of a compile error stay correct.
 */
export function directAddressVariableName(address: string): string {
  return normalizeDirectAddress(address).replace(/[%.]/g, '_')
}

const TYPE_OF_SIZE: Record<string, string> = { '': 'BOOL', X: 'BOOL', B: 'BYTE', W: 'WORD', D: 'DWORD', L: 'LWORD' }

/** The IEC type of an address: BOOL for a bit (X or no size), BYTE, WORD, DWORD or LWORD for B, W, D or L. */
export function directAddressType(address: string): string {
  const match = DIRECT_ADDRESS.exec(normalizeDirectAddress(address))
  if (!match) throw new Error(`"${address}" is not a direct address`)
  return TYPE_OF_SIZE[match[2]]
}

/** A declared variable, as the project model and the transpiler both give it. */
export interface DeclaredVariable {
  name: string
  location?: string
  class?: string
}

/** Where the code finds the value of an address. */
export type DirectAddressTarget =
  /** A variable of the POU itself is at the address. */
  | { kind: 'local'; name: string }
  /** A global variable of the project is at the address. The POU reaches it through a VAR_EXTERNAL. */
  | { kind: 'global'; name: string }
  /** No declared variable is at the address. The compile path declares the hidden global variable. */
  | { kind: 'hidden'; name: string }

/**
 * Finds the variable that holds the value of an address in one POU.
 *
 * STruC++ refuses two variables at one address. So a variable that the user declares at the address wins: first a
 * variable of the POU, then a global variable of the project. Only when no variable is at the address does the
 * compile path declare a hidden one.
 */
export function directAddressTarget(
  address: string,
  pouVariables: readonly DeclaredVariable[],
  globalVariables: readonly DeclaredVariable[],
): DirectAddressTarget {
  const wanted = normalizeDirectAddress(address)
  const at = (v: DeclaredVariable): boolean => v.location !== undefined && normalizeDirectAddress(v.location) === wanted
  const local = pouVariables.find((v) => v.class !== 'external' && at(v))
  if (local) return { kind: 'local', name: local.name }
  const global = globalVariables.find(at)
  if (global) return { kind: 'global', name: global.name }
  return { kind: 'hidden', name: directAddressVariableName(wanted) }
}

/** Writes the name that `nameFor` gives in place of each direct address of an ST or IL text. */
export function rewriteDirectAddressesInText(text: string, nameFor: (address: string) => string): string {
  const found = directAddresses(text)
  if (found.length === 0) return text
  let out = ''
  let at = 0
  for (const { address, offset } of found) {
    out += text.slice(at, offset) + nameFor(address)
    at = offset + address.length
  }
  return out + text.slice(at)
}
