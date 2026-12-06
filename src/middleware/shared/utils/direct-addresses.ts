// The variables behind the direct addresses of a program, for example %IX0.0 in `%QX0.0 := %IX0.0;` (roadmap P12).
//
// IEC 61131-3 permits a direct address in the code, and CODESYS and Machine Expert accept it. The compiler STruC++
// reads a direct address only in a declaration (`AT %IX0.0`). So the compile path declares one hidden global variable
// at each address that the code uses, and writes the name of that variable in place of the address. The debugger and
// the language server use the same rules. This file has no dependency on Node, Electron, or React.

/** A complete direct address, for example %IX0.0, %QW4 or %MD10. The case of the letters is free. */
const DIRECT_ADDRESS = /^%([IQM])([XBWDL]?)([0-9]+(?:\.[0-9]+)*)$/i

/** One direct address in a text. The line and the column start at 1. */
export interface AddressAt {
  /** The address as the text writes it. */
  address: string
  /** The offset of the "%" in the text. */
  offset: number
  line: number
  column: number
}

/** The token of STruC++ for a direct address. "%IX*" (an address that is not complete) does not agree. */
const ADDRESS_TOKEN = /^%[IQM][XBWDL]?[0-9]+(?:\.[0-9]+)*/i

/**
 * Gives each complete direct address of an ST or IL text, in order. An address in a comment, a string or a pragma
 * is not one. The scan skips the same parts of the text as the lexer of STruC++.
 */
export function directAddresses(text: string): AddressAt[] {
  const out: AddressAt[] = []
  const n = text.length
  let i = 0
  const skipTo = (end: number): void => {
    i = Math.min(Math.max(end, i + 1), n)
  }
  while (i < n) {
    const c = text[i]
    const next = text[i + 1] ?? ''
    if (c === '(' && next === '*') {
      // A comment (* ... *). IEC 61131-3 permits a comment inside a comment.
      let depth = 0
      let k = i
      while (k < n) {
        if (text[k] === '(' && text[k + 1] === '*') {
          depth++
          k += 2
        } else if (text[k] === '*' && text[k + 1] === ')') {
          depth--
          k += 2
          if (depth === 0) break
        } else k++
      }
      skipTo(k)
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      skipTo(end < 0 ? n : end + 2)
    } else if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      skipTo(end < 0 ? n : end)
    } else if (c === '{') {
      // A pragma.
      const end = text.indexOf('}', i)
      skipTo(end < 0 ? n : end + 1)
    } else if (c === "'" || c === '"') {
      // A string. "$" is the escape character.
      let k = i + 1
      while (k < n && text[k] !== c && text[k] !== '\n') k += text[k] === '$' ? 2 : 1
      skipTo(k + 1)
    } else if (c === '%') {
      const token = ADDRESS_TOKEN.exec(text.slice(i, i + 64))
      if (token) {
        const lineStart = text.lastIndexOf('\n', i - 1) + 1
        const line = text.slice(0, i).split('\n').length
        out.push({ address: token[0], offset: i, line, column: i - lineStart + 1 })
        skipTo(i + token[0].length)
      } else skipTo(i + 1)
    } else if (/[A-Za-z_0-9]/.test(c)) {
      // A name, a number, or a typed literal such as T#1s or 16#FF. None of them holds a "%".
      let k = i
      while (k < n && /[A-Za-z0-9_]/.test(text[k])) k++
      if (text[k] === '#') {
        k++
        while (k < n && /[A-Za-z0-9_.:+\-#]/.test(text[k])) k++
      }
      skipTo(k)
    } else i++
  }
  return out
}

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
