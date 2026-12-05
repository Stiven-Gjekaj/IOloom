// A lexer for the text of Structured Text (ST) and Instruction List (IL). It finds the
// identifiers that name a variable, so a rename does not change a comment, a string, a literal,
// a pragma, or the member of a structure. This file has no dependency on Node, Electron, or React.

/** One identifier in a text. The line and the column start at 1. */
export interface IdentifierAt {
  name: string
  /** The offset of the first character in the text. */
  offset: number
  line: number
  column: number
  /** True when a "." comes before the identifier: it is the member of a structure or an instance. */
  member: boolean
}

const isStart = (c: string): boolean => /[A-Za-z_]/.test(c)
const isPart = (c: string): boolean => /[A-Za-z0-9_]/.test(c)

/** One direct address in a text, for example %IX0.0. The line and the column start at 1. */
export interface AddressAt {
  /** The address as the text writes it. */
  address: string
  /** The offset of the "%" in the text. */
  offset: number
  line: number
  column: number
}

/**
 * A complete direct address of IEC 61131-3: the area I, Q or M, an optional size X, B, W, D or L, and the numbers.
 * This is the token that the compiler STruC++ reads. "%IX*" (an address that is not complete) does not agree.
 */
const DIRECT_ADDRESS = /^%[IQM][XBWDL]?[0-9]+(?:\.[0-9]+)*/i

/** Gives each identifier of an ST or IL text, in order. */
export function identifiers(text: string): IdentifierAt[] {
  return scan(text).identifiers
}

/** Gives each complete direct address of an ST or IL text, in order. An address in a comment or a string is not one. */
export function directAddresses(text: string): AddressAt[] {
  return scan(text).addresses
}

function scan(text: string): { identifiers: IdentifierAt[]; addresses: AddressAt[] } {
  const out: IdentifierAt[] = []
  const addresses: AddressAt[] = []
  let i = 0
  let line = 1
  let lineStart = 0
  // The last character that is not a space, a comment, or a pragma. It tells if a "." comes before.
  let last = ''
  const n = text.length
  const skipTo = (end: number): void => {
    for (let k = i; k < end && k < n; k++) {
      if (text[k] === '\n') {
        line++
        lineStart = k + 1
      }
    }
    i = Math.min(end, n)
  }
  while (i < n) {
    const c = text[i]
    const next = text[i + 1] ?? ''
    if (c === '\n') {
      line++
      lineStart = i + 1
      i++
    } else if (c === ' ' || c === '\t' || c === '\r') {
      i++
    } else if (c === '(' && next === '*') {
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
      last = c
    } else if (c === '%') {
      // A direct address, for example %IX0.0.
      const complete = DIRECT_ADDRESS.exec(text.slice(i, i + 64))
      let k = i + 1
      if (complete) {
        addresses.push({ address: complete[0], offset: i, line, column: i - lineStart + 1 })
        k = i + complete[0].length
      } else {
        while (k < n && /[A-Za-z0-9.*]/.test(text[k])) k++
      }
      skipTo(k)
      last = 'x'
    } else if (/[0-9]/.test(c)) {
      // A number, for example 16#FF, 1.5E3, or 1_000.
      let k = i
      while (k < n && /[A-Za-z0-9_#.]/.test(text[k])) {
        if (text[k] === '.' && !/[0-9]/.test(text[k + 1] ?? '')) break
        k++
      }
      skipTo(k)
      last = '0'
    } else if (isStart(c)) {
      let k = i
      while (k < n && isPart(text[k])) k++
      if (text[k] === '#') {
        // A typed literal, for example T#1s, INT#5, or Colour#Red. All of it is the literal.
        k++
        while (k < n && /[A-Za-z0-9_.:+\-#]/.test(text[k])) k++
        skipTo(k)
        last = '0'
      } else {
        out.push({ name: text.slice(i, k), offset: i, line, column: i - lineStart + 1, member: last === '.' })
        i = k
        last = 'a'
      }
    } else {
      last = c
      i++
    }
  }
  return { identifiers: out, addresses }
}

/** The places where a text uses a variable. IEC names ignore the case. A member of a structure is not a use. */
export const usesOf = (text: string, name: string): IdentifierAt[] =>
  identifiers(text).filter((t) => !t.member && t.name.toLowerCase() === name.toLowerCase())

/** Renames a variable in an ST or IL text. Gives the new text and the number of changes. */
export function renameInText(text: string, oldName: string, newName: string): { text: string; count: number } {
  const uses = usesOf(text, oldName)
  if (uses.length === 0) return { text, count: 0 }
  let out = ''
  let at = 0
  for (const u of uses) {
    out += text.slice(at, u.offset) + newName
    at = u.offset + u.name.length
  }
  return { text: out + text.slice(at), count: uses.length }
}
