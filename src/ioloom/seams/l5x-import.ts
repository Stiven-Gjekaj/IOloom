// Reads a Rockwell L5X file (a Studio 5000 or RSLogix 5000 export, root element
// `RSLogix5000Content`) and makes IOloom elements from it.
//
// The mapping:
// - A `DataType` (UDT) becomes a STRUCT data type. A BIT member on a hidden SINT host becomes a
//   BOOL member. The import does not keep the host.
// - An `AddOnInstructionDefinition` becomes a FUNCTION_BLOCK. Input, Output, and InOut parameters
//   become VAR_INPUT, VAR_OUTPUT, and VAR_IN_OUT. Local tags become VAR. The implicit EnableIn and
//   EnableOut parameters are not imported. The Logic routine becomes the ST body.
// - An RLL routine becomes ST: each rung becomes a set of statements, and its comment an ST
//   comment. An instruction that the import does not know becomes an ST comment and a warning.
//   FBD and SFC routines are not converted.
// - A `Program` becomes one PROGRAM, not one POU for each routine: Logix runs only the main
//   routine, and a JSR runs another routine at that point. The main routine is the body, and the
//   code of a routine goes in at each JSR without parameters. Program tags become VAR, and
//   constant tags VAR CONSTANT.
// - Controller tags and tasks are not imported. A warning tells about them.
//
// The file has no dependency on Node, Electron, or React. It does not throw on a feature that it
// does not know: it writes a warning, and an ST comment where code is lost.
import { XMLParser } from 'fast-xml-parser'

import { parseTextualPouFromString } from '../../frontend/utils/PLC/pou-text-parser'
import { classifyType, ELEMENTARY_TYPE_CONTEXT } from '../../frontend/utils/PLC/variable-declarations'
import type { PLCDataType, PLCPou, PLCStructureVariable } from '../../middleware/shared/ports/types'

/** The elements that an L5X file gives, and the warnings about what the import changed or lost. */
export interface L5xElements {
  pous: PLCPou[]
  dataTypes: PLCDataType[]
  warnings: string[]
}

type X = Record<string, unknown>

const LIST_TAGS = new Set([
  'DataType',
  'Member',
  'AddOnInstructionDefinition',
  'Parameter',
  'LocalTag',
  'Routine',
  'Line',
  'Program',
  'Tag',
  'Rung',
  'Comment',
  'LocalizedDescription',
  'LocalizedComment',
])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseAttributeValue: false,
  parseTagValue: false,
  cdataPropName: '#cdata',
  isArray: (name, _path, _leaf, isAttribute) => !isAttribute && LIST_TAGS.has(name),
})

const rec = (v: unknown): X => (v && typeof v === 'object' && !Array.isArray(v) ? (v as X) : {})
const list = (v: unknown): X[] => (Array.isArray(v) ? v.map(rec) : v === undefined ? [] : [rec(v)])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const attr = (e: X, name: string): string => str(e[`@${name}`])

/** The text of an element: plain text, CDATA, or the first localized variant. */
function textOf(v: unknown): string {
  if (Array.isArray(v)) return textOf(v[0])
  if (typeof v === 'string') return v
  const e = rec(v)
  if (e['#cdata'] !== undefined)
    return list(e['#cdata']).length > 1 ? (e['#cdata'] as string[]).join('') : str(e['#cdata'])
  if (typeof e['#text'] === 'string') return e['#text']
  const localized = list(e.LocalizedDescription ?? e.LocalizedComment)
  return localized.length > 0 ? textOf(localized[0]) : ''
}

/** Text that is safe inside an ST block comment. */
export const commentSafe = (text: string): string => text.replace(/\(\*/g, '( *').replace(/\*\)/g, '* )')

/** One line of documentation, safe in a trailing comment of a declaration. */
const oneLine = (text: string): string => commentSafe(text.replace(/\s+/g, ' ').trim())

/** The Logix types that have the same name and meaning in IEC 61131-3. BIT is a BOOL member. */
const ATOMIC: Record<string, string> = {
  BOOL: 'BOOL',
  BIT: 'BOOL',
  SINT: 'SINT',
  INT: 'INT',
  DINT: 'DINT',
  LINT: 'LINT',
  USINT: 'USINT',
  UINT: 'UINT',
  UDINT: 'UDINT',
  ULINT: 'ULINT',
  REAL: 'REAL',
  LREAL: 'LREAL',
  STRING: 'STRING',
}

/** The Logix-only types that have a close IEC function block. The members are not the same. */
const NEAREST: Record<string, string> = { TIMER: 'TON', COUNTER: 'CTU' }

/** The IEC keywords that a Logix name can use. Such a name does not compile in IEC. */
const IEC_KEYWORDS = new Set(
  (
    'ACTION AND ARRAY AT BY CASE CLASS CONSTANT DO ELSE ELSIF END_CASE END_FOR END_IF END_REPEAT END_STRUCT ' +
    'END_TYPE END_VAR END_WHILE EXIT EXTENDS FALSE FOR FROM FUNCTION FUNCTION_BLOCK IF IMPLEMENTS INTERFACE ' +
    'METHOD MOD NOT OF ON OR PROGRAM PROPERTY REF REPEAT RETAIN RETURN STEP STRUCT SUPER TASK THEN THIS TO ' +
    'TRANSITION TRUE TYPE UNTIL VAR VAR_INPUT VAR_OUTPUT VAR_IN_OUT VAR_TEMP VAR_GLOBAL WHILE WITH XOR'
  ).split(' '),
)

/** The state of one import: the names that the file declares, and the warnings. */
export interface ImportContext {
  /** The user data types and AOIs of the file, by upper-case name. The value is the name as declared. */
  userTypes: Map<string, string>
  /** The AOIs of the file, by upper-case name. */
  aois: Map<string, X>
  /** The UDT members with the name of an IEC keyword, by upper-case name. The value is the new name. */
  memberRenames: Map<string, string>
  warnings: string[]
  warned: Set<string>
}

/** The prefix of the BOOL variables that hold a rung condition. */
const COND_PREFIX = 'L5xCond'

/** The state of one POU while the import writes it. */
export interface Scope {
  /** The Logix data type of each tag of the POU, by upper-case name. */
  tagTypes: Map<string, string>
  /** The tags that a TOF uses: their TIMER becomes a TOF, not a TON. By upper-case name. */
  blockKinds: Map<string, string>
  /** The names of the alias tags, for one warning. */
  aliases: string[]
  /** The number of rung condition variables that the body uses. */
  temps: number
  /** The ST that a JSR runs, or null when the import does not convert the JSR. */
  jsr?: (operands: string[]) => string | null
}

export const newScope = (): Scope => ({ tagTypes: new Map(), blockKinds: new Map(), aliases: [], temps: 0 })

/** Adds a warning one time for each key. */
export function warn(ctx: ImportContext, key: string, message: string): void {
  if (ctx.warned.has(key)) return
  ctx.warned.add(key)
  ctx.warnings.push(message)
}

function checkName(ctx: ImportContext, where: string, name: string): void {
  if (IEC_KEYWORDS.has(name.toUpperCase()))
    warn(
      ctx,
      `keyword:${where}:${name}`,
      `${where}: the name "${name}" is an IEC keyword. Rename it before you compile.`,
    )
}

/**
 * The IEC name of a UDT member. A member with the name of an IEC keyword gets a "_" at the end, and
 * each member access `.Name` in the code changes with it.
 */
function memberIecName(ctx: ImportContext, where: string, name: string): string {
  if (!IEC_KEYWORDS.has(name.toUpperCase())) return name
  const renamed = `${name}_`
  ctx.memberRenames.set(name.toUpperCase(), renamed)
  warn(
    ctx,
    `rename:${where}:${name}`,
    `${where}: the member "${name}" has the name of an IEC keyword. It becomes "${renamed}", and so does each access to it.`,
  )
  return renamed
}

/** Code with each access to a renamed UDT member changed to the new name. */
export function renameMembers(ctx: ImportContext, code: string): string {
  if (ctx.memberRenames.size === 0) return code
  return code.replace(/\.(\s*)([A-Za-z_]\w*)/g, (all, space: string, name: string) => {
    const renamed = ctx.memberRenames.get(name.toUpperCase())
    return renamed ? `.${space}${renamed}` : all
  })
}

/** `ARRAY[0..a-1, 0..b-1] OF T` for a Logix dimension text such as "12" or "2 3", or T for no dimension. */
function withDimensions(type: string, dimensions: string): string {
  const sizes = dimensions
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
  if (sizes.length === 0) return type
  return `ARRAY[${sizes.map((n) => `0..${n - 1}`).join(', ')}] OF ${type}`
}

/**
 * The IEC type text for a Logix data type, or null when the import skips the variable. A warning
 * tells what the import did.
 */
export function iecType(ctx: ImportContext, where: string, dataType: string, dimensions = ''): string | null {
  const upper = dataType.toUpperCase()
  let type = ATOMIC[upper] ?? ctx.userTypes.get(upper)
  if (!type && NEAREST[upper]) {
    type = NEAREST[upper]
    warn(
      ctx,
      `nearest:${where}:${upper}`,
      `${where}: the Logix type ${upper} becomes the IEC function block ${type}. Its members are not the same (for example DN becomes Q).`,
    )
  }
  if (!type) {
    if (!dataType) {
      warn(ctx, `notype:${where}`, `${where}: the variable has no data type. The import skips it.`)
      return null
    }
    warn(
      ctx,
      `unknown-type:${where}:${upper}`,
      `${where}: the type ${dataType} is not in the file and is not an IEC type. The import skips the variable.`,
    )
    return null
  }
  return withDimensions(type, dimensions)
}

/** The initial value of an atomic tag or parameter as IEC text, or undefined for the default value. */
function initialValue(e: X, type: string): string | undefined {
  const decorated = [...list(e.DefaultData), ...list(e.Data)].find((d) => attr(d, 'Format') === 'Decorated')
  const value = attr(rec(rec(decorated).DataValue), 'Value').trim()
  if (!value) return undefined
  if (type === 'BOOL') return value === '1' ? 'TRUE' : undefined
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(value) || Number(value) === 0) return undefined
  if (type === 'REAL' || type === 'LREAL') return /[.eE]/.test(value) ? value : `${value}.0`
  return /^[+-]?\d+$/.test(value) ? value : undefined
}

/** One declaration line: `name : TYPE := value; (* doc *)`. */
export function declaration(name: string, type: string, init?: string, doc?: string): string {
  const value = init !== undefined ? ` := ${init}` : ''
  const comment = doc ? ` (* ${oneLine(doc)} *)` : ''
  return `${name} : ${type}${value};${comment}`
}

// ---------------------------------------------------------------- data types

/** A Logix UDT as a STRUCT data type, or null when it has no member to keep. */
function dataTypeOf(ctx: ImportContext, dt: X): PLCDataType | null {
  const name = attr(dt, 'Name')
  const where = `Data type ${name}`
  checkName(ctx, where, name)
  const members = list(rec(dt.Members).Member)
  const hosts = new Set(members.map((m) => attr(m, 'Target')).filter(Boolean))
  const variable: PLCStructureVariable[] = []
  for (const m of members) {
    const memberName = attr(m, 'Name')
    // A hidden SINT holds the BIT members. The BIT members become BOOL, so the host goes.
    if (attr(m, 'Hidden') === 'true' && hosts.has(memberName)) continue
    const type = iecType(ctx, `${where}, member ${memberName}`, attr(m, 'DataType'), attr(m, 'Dimension'))
    if (!type) continue
    const doc = textOf(m.Description).trim()
    variable.push({
      name: memberIecName(ctx, where, memberName),
      type: classifyType(type, ELEMENTARY_TYPE_CONTEXT),
      ...(doc ? { documentation: doc } : {}),
    })
  }
  if (attr(dt, 'Family') === 'StringFamily')
    warn(
      ctx,
      `string-family:${name}`,
      `${where}: a Logix string type becomes a STRUCT with LEN and DATA. The IEC string functions do not apply to it.`,
    )
  if (variable.length === 0) {
    warn(ctx, `empty:${name}`, `${where}: the data type has no member that IEC can keep. The import skips it.`)
    return null
  }
  return { name, derivation: 'structure', variable }
}

// ---------------------------------------------------------------- Structured Text

/**
 * Logix ST as IEC ST: a `/* ... *\/` comment becomes `(* ... *)`. The text in strings, in `//`
 * comments, and in `(* ... *)` comments does not change.
 */
export function logixStToIec(text: string, code: (part: string) => string = (part) => part): string {
  let out = ''
  let pending = ''
  const flush = () => {
    out += code(pending)
    pending = ''
  }
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const isCode = !(c === "'" || c === '"' || ['//', '(*', '/*'].includes(text.slice(i, i + 2)))
    if (isCode) {
      pending += c
      i++
      continue
    }
    flush()
    const two = text.slice(i, i + 2)
    if (text[i] === "'" || text[i] === '"') {
      const quote = text[i]
      let j = i + 1
      while (j < text.length && text[j] !== quote && text[j] !== '\n') j += text[j] === '$' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (two === '//') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      out += text.slice(i, stop)
      i = stop
    } else if (two === '(*') {
      const end = text.indexOf('*)', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop)
      i = stop
    } else if (two === '/*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end
      out += `(*${commentSafe(text.slice(i + 2, stop))}*)`
      i = end === -1 ? text.length : end + 2
    }
  }
  flush()
  return out
}

/** Splits an argument list at the commas that are not in brackets, parentheses, or strings. */
export function splitArgs(text: string): string[] {
  const args: string[] = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === "'" || c === '"') quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && depth === 0) {
      args.push(text.slice(start, i).trim())
      start = i + 1
    }
  }
  const last = text.slice(start).trim()
  if (last || args.length > 0) args.push(last)
  return args
}

const IMPLICIT = new Set(['ENABLEIN', 'ENABLEOUT'])

/**
 * An IEC call of an AOI from the Logix operands: the first operand is the instance, and the
 * other operands go to the required parameters in their order. Null when the count is wrong.
 */
export function aoiCall(aoi: X, operands: string[], enable?: string): string | null {
  const required = list(rec(aoi.Parameters).Parameter).filter(
    (p) => attr(p, 'Required') === 'true' && !IMPLICIT.has(attr(p, 'Name').toUpperCase()),
  )
  if (operands.length !== required.length + 1 || !operands[0]) return null
  const bindings = required.map(
    (p, i) => `${attr(p, 'Name')} ${attr(p, 'Usage') === 'Output' ? '=>' : ':='} ${operands[i + 1]}`,
  )
  const call = `${operands[0]}(${bindings.join(', ')});`
  return enable && enable !== 'TRUE' ? `IF ${enable} THEN ${call} END_IF;` : call
}

/** The Logix instructions in ST that have no IEC equivalent. The import makes them into comments. */
const LOGIX_ONLY_ST = new Set(
  'GSV SSV COP CPS FLL MSG IOT SFR SFP EVENT UID UIE ABL ACB ACL AHL ARD ARL AWA AWT SIZE TND'.split(' '),
)

/**
 * Logix ST lines with a positional AOI call, rewritten as IEC calls with named parameters. A line
 * with a Logix-only instruction becomes a comment.
 */
function rewriteCalls(ctx: ImportContext, scope: Scope, where: string, text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const m = /^(\s*)([A-Za-z_]\w*)\s*\((.*)\)\s*;(.*)$/.exec(line)
      if (m && m[2].toUpperCase() === 'JSR') {
        const inline = scope.jsr?.(splitArgs(m[3]))
        if (inline !== undefined && inline !== null) return indentBy(m[1], inline)
        const target = splitArgs(m[3])[0] ?? ''
        warn(ctx, `JSR:${target}:${where}`, `${where}: the JSR to ${target} is not converted. It is a comment.`)
        return `${m[1]}(* L5X: ${commentSafe(line.trim())} *)`
      }
      if (m && LOGIX_ONLY_ST.has(m[2].toUpperCase())) {
        warn(
          ctx,
          `st-only:${where}:${m[2].toUpperCase()}`,
          `${where}: the Logix instruction ${m[2].toUpperCase()} has no IEC equivalent. The import makes it into a comment.`,
        )
        return `${m[1]}(* L5X: ${commentSafe(line.trim())} *)`
      }
      const aoi = m && ctx.aois.get(m[2].toUpperCase())
      if (!m || !aoi) return line
      const call = aoiCall(aoi, splitArgs(m[3]))
      if (call) return `${m[1]}${call}${m[4]}`
      warn(ctx, `aoi-args:${where}:${m[2]}`, `${where}: the call of ${m[2]} has the wrong number of operands.`)
      return line
    })
    .join('\n')
}

/** The ST body of a Logix ST routine. */
/** Each line of the text with the given indent before it. */
const indentBy = (prefix: string, text: string): string =>
  text
    .split('\n')
    .map((l) => (l ? `${prefix}${l}` : l))
    .join('\n')

function stBody(ctx: ImportContext, scope: Scope, where: string, routine: X): string {
  const lines = list(rec(routine.STContent).Line)
    .slice()
    .sort((a, b) => Number(attr(a, 'Number')) - Number(attr(b, 'Number')))
    .map((l) => textOf(l))
  return rewriteCalls(
    ctx,
    scope,
    where,
    logixStToIec(lines.join('\n'), (part) => renameMembers(ctx, part)),
  ).trim()
}

/** The body for a routine that IEC cannot take: a comment and a warning. */
function lostBody(ctx: ImportContext, where: string, routine: X): string {
  const type = attr(routine, 'Type') || 'unknown'
  warn(
    ctx,
    `lost:${where}`,
    `${where}: the routine is in ${type}. The import does not convert ${type}; the body is a comment.`,
  )
  return `(* L5X: ${commentSafe(where)} is a ${commentSafe(type)} routine. The import does not convert it. *)`
}

// ---------------------------------------------------------------- ladder logic (RLL)

/** One element of a rung: an instruction, or a branch with its legs. */
export type RllElement =
  | { kind: 'instruction'; name: string; args: string[]; text: string }
  | { kind: 'branch'; legs: RllElement[][] }

/** Reads the neutral text of a rung, such as `XIC(a)[XIC(b),XIO(c)]OTE(d);`. Throws on a syntax error. */
export function parseRung(text: string): RllElement[] {
  const s = text.trim().replace(/;\s*$/, '')
  let i = 0
  const space = () => {
    while (i < s.length && /\s/.test(s[i])) i++
  }
  const sequence = (): RllElement[] => {
    const out: RllElement[] = []
    for (;;) {
      space()
      if (i >= s.length || s[i] === ',' || s[i] === ']') return out
      if (s[i] === '[') {
        i++
        const legs = [sequence()]
        while (s[i] === ',') {
          i++
          legs.push(sequence())
        }
        if (s[i] !== ']') throw new Error('a branch has no end')
        i++
        out.push({ kind: 'branch', legs })
        continue
      }
      const name = /^[A-Za-z_]\w*/.exec(s.slice(i))?.[0]
      if (!name) throw new Error(`unexpected "${s[i]}"`)
      const start = i
      i += name.length
      space()
      if (s[i] !== '(') throw new Error(`${name} has no operands`)
      let depth = 0
      let quote = ''
      let j = i
      for (; j < s.length; j++) {
        const c = s[j]
        if (quote) {
          if (c === quote) quote = ''
        } else if (c === "'" || c === '"') quote = c
        else if (c === '(') depth++
        else if (c === ')' && --depth === 0) break
      }
      if (j >= s.length) throw new Error(`${name} has no ")"`)
      out.push({ kind: 'instruction', name, args: splitArgs(s.slice(i + 1, j)), text: s.slice(start, j + 1) })
      i = j + 1
    }
  }
  const result = sequence()
  space()
  if (i < s.length) throw new Error(`unexpected "${s[i]}"`)
  return result
}

/** The instructions that only read: they change the rung condition and write nothing. */
const READS = new Set(['XIC', 'XIO', 'EQU', 'NEQ', 'GRT', 'GEQ', 'LES', 'LEQ', 'LIM', 'AFI', 'NOP'])
const COMPARE: Record<string, string> = { EQU: '=', NEQ: '<>', GRT: '>', GEQ: '>=', LES: '<', LEQ: '<=' }
const MATH: Record<string, string> = { ADD: '+', SUB: '-', MUL: '*', DIV: '/' }
/** The members of a Logix TIMER and COUNTER that have an IEC member with the same meaning. */
const TIMER_MEMBERS: Record<string, string> = { DN: 'Q', PRE: 'PT', ACC: 'ET' }
const COUNTER_MEMBERS: Record<string, string> = { DN: 'Q', PRE: 'PV', ACC: 'CV' }

const writes = (e: RllElement): boolean =>
  e.kind === 'branch' ? e.legs.some((leg) => leg.some(writes)) : !READS.has(e.name.toUpperCase())

const and = (c: string, e: string): string => (c === 'TRUE' ? e : c === 'FALSE' ? 'FALSE' : `${c} AND ${e}`)

function or(parts: string[]): string {
  if (parts.includes('TRUE')) return 'TRUE'
  const kept = [...new Set(parts.filter((p) => p !== 'FALSE'))]
  if (kept.length === 0) return 'FALSE'
  return kept.length === 1 ? kept[0] : `(${kept.join(' OR ')})`
}

const indent = (text: string): string =>
  text
    .split('\n')
    .map((l) => (l ? `  ${l}` : l))
    .join('\n')

/** A statement that runs only when the condition is true. */
const guard = (condition: string, statement: string): string =>
  condition === 'TRUE'
    ? statement
    : statement.includes('\n')
      ? `IF ${condition} THEN\n${indent(statement)}\nEND_IF;`
      : `IF ${condition} THEN ${statement} END_IF;`

/**
 * Writes the ST of the rungs of one routine. The rung condition flows from left to right. Before
 * an instruction writes, the condition goes into a BOOL variable (L5xCond0, L5xCond1, ...), so
 * that a later read of the same rung sees the value at that point, as in Logix.
 */
class RungWriter {
  lines: string[] = []

  constructor(
    private ctx: ImportContext,
    private scope: Scope,
    private where: string,
  ) {}

  private temp(): string {
    return `${COND_PREFIX}${this.scope.temps++}`
  }

  /** The condition in a variable, unless it is a constant or a variable already. */
  private hold(c: string): string {
    if (c === 'TRUE' || c === 'FALSE' || (c.startsWith(COND_PREFIX) && /^\w+$/.test(c))) return c
    const t = this.temp()
    this.lines.push(`${t} := ${c};`)
    return t
  }

  /** A Logix operand as IEC: renamed UDT members, and the TIMER and COUNTER members as IEC members. */
  private operand(text: string | undefined): string {
    const op = renameMembers(this.ctx, (text ?? '').trim())
    const m = /^([A-Za-z_]\w*)\.(DN|PRE|ACC)$/i.exec(op)
    const kind = m && this.scope.tagTypes.get(m[1].toUpperCase())
    if (m && (kind === 'TIMER' || kind === 'COUNTER')) {
      const member = (kind === 'TIMER' ? TIMER_MEMBERS : COUNTER_MEMBERS)[m[2].toUpperCase()]
      return `${m[1]}.${member}`
    }
    return op
  }

  private note(key: string, message: string): void {
    warn(this.ctx, `${key}:${this.where}`, `${this.where}: ${message}`)
  }

  /** Converts a sequence and gives the condition at its end. `tail` is true when nothing reads it later. */
  sequence(elements: RllElement[], c: string, tail: boolean): string {
    elements.forEach((e, i) => {
      const last = tail && i === elements.length - 1
      if (e.kind === 'instruction') {
        c = this.instruction(e, c, last)
      } else if (!writes(e)) {
        c = and(c, or(e.legs.map((leg) => this.sequence(leg, 'TRUE', false))))
      } else {
        const input = this.hold(c)
        c = or(
          e.legs.map((leg) => {
            const out = this.sequence(leg, input, last)
            return last ? out : this.hold(out)
          }),
        )
      }
    })
    return c
  }

  private instruction(e: Extract<RllElement, { kind: 'instruction' }>, c: string, last: boolean): string {
    const name = e.name.toUpperCase()
    const a = e.args.map((x) => this.operand(x))
    if (name === 'XIC') return and(c, a[0])
    if (name === 'XIO') return and(c, `NOT ${a[0]}`)
    if (COMPARE[name]) return and(c, `(${a[0]} ${COMPARE[name]} ${a[1]})`)
    if (name === 'LIM') {
      this.note('LIM', 'LIM becomes a plain range test. The circular range of Logix (low > high) is not kept.')
      return and(c, `(${a[0]} <= ${a[1]} AND ${a[1]} <= ${a[2]})`)
    }
    if (name === 'AFI') return 'FALSE'
    if (name === 'NOP') return c
    if (name === 'ONS') {
      this.note('ONS', `ONS becomes an edge test on its storage bit ${a[0]}. Do not use that bit for other things.`)
      const input = this.hold(c)
      const out = this.temp()
      this.lines.push(`${out} := ${input} AND NOT ${a[0]};`, `${a[0]} := ${input};`)
      return out
    }
    const g = last ? c : this.hold(c)
    this.lines.push(this.output(e, name, a, g))
    return g
  }

  /** The ST statement of an instruction that writes. */
  private output(e: Extract<RllElement, { kind: 'instruction' }>, name: string, a: string[], g: string): string {
    if (name === 'OTE') return `${a[0]} := ${g};`
    if (name === 'OTL') return guard(g, `${a[0]} := TRUE;`)
    if (name === 'OTU') return guard(g, `${a[0]} := FALSE;`)
    if (name === 'MOV') return guard(g, `${a[1]} := ${a[0]};`)
    if (name === 'CLR') return guard(g, `${a[0]} := 0;`)
    if (MATH[name]) return guard(g, `${a[2]} := ${a[0]} ${MATH[name]} ${a[1]};`)
    if (name === 'CPT') return guard(g, `${a[0]} := ${a[1]};`)
    if (name === 'TON' || name === 'TOF') {
      const timer = e.args[0].trim()
      if (name === 'TOF' && /^\w+$/.test(timer)) this.scope.blockKinds.set(timer.toUpperCase(), 'TOF')
      this.note(
        name,
        `${name} becomes the IEC ${name}. Logix gives the preset and the time in milliseconds as DINT; IEC uses TIME. Check each use of the timer members.`,
      )
      const preset = /^\d+$/.test(a[1] ?? '') ? `, PT := T#${a[1]}ms` : ''
      return `${a[0]}(IN := ${g}${preset});`
    }
    if (name === 'CTU') {
      this.note('CTU', 'CTU becomes the IEC CTU. Logix resets a counter with RES; IEC uses the RESET input.')
      const preset = a[1] && a[1] !== '?' ? `, PV := ${a[1]}` : ''
      return `${a[0]}(CU := ${g}${preset});`
    }
    if (name === 'JSR') {
      const inline = this.scope.jsr?.(e.args)
      if (inline !== undefined && inline !== null) return guard(g, inline)
      this.note(`JSR:${e.args[0]}`, `the JSR to ${e.args[0]} is not converted. It is a comment.`)
      return `(* L5X: ${commentSafe(e.text)} *)`
    }
    const aoi = this.ctx.aois.get(name)
    if (aoi) {
      const call = aoiCall(aoi, a, g)
      if (call) return call
      this.note(`aoi-args:${name}`, `the call of ${e.name} has the wrong number of operands. It is a comment.`)
      return `(* L5X: ${commentSafe(e.text)} *)`
    }
    this.note(`unknown:${name}`, `the instruction ${name} is not converted. It is a comment.`)
    return `(* L5X: ${commentSafe(e.text)} *)`
  }
}

/** The ST of an RLL routine: one block for each rung, with the rung comment as an ST comment. */
function rllBody(ctx: ImportContext, scope: Scope, where: string, routine: X): string {
  const out: string[] = []
  for (const rung of list(rec(routine.RLLContent).Rung)) {
    const number = attr(rung, 'Number')
    const type = attr(rung, 'Type') || 'N'
    const rungWhere = `${where}, rung ${number}`
    if (type !== 'N') {
      warn(ctx, `rung-type:${where}`, `${where}: a rung with pending edits (type ${type}) is not imported.`)
      continue
    }
    const lines: string[] = []
    const comment = textOf(list(rung.Comment)[0]).trim()
    if (comment) lines.push(`(* ${commentSafe(comment)} *)`)
    const text = textOf(list(rung.Text)[0]).trim()
    try {
      const writer = new RungWriter(ctx, scope, where)
      writer.sequence(parseRung(text), 'TRUE', true)
      lines.push(...writer.lines)
    } catch (error) {
      warn(
        ctx,
        `rung:${rungWhere}`,
        `${rungWhere}: the rung could not be read (${(error as Error).message}). It is a comment.`,
      )
      lines.push(`(* L5X: ${commentSafe(text)} *)`)
    }
    if (lines.length > 0) out.push(lines.join('\n'))
  }
  return out.join('\n\n')
}

/** The ST text of one routine. */
export function routineBody(ctx: ImportContext, scope: Scope, where: string, routine: X): string {
  const type = attr(routine, 'Type')
  if (type === 'ST') return stBody(ctx, scope, where, routine)
  if (type === 'RLL') return rllBody(ctx, scope, where, routine)
  return lostBody(ctx, where, routine)
}

/** The declarations of the rung condition variables of a scope. */
export const conditionDeclarations = (scope: Scope): string[] =>
  Array.from({ length: scope.temps }, (_, i) => declaration(`${COND_PREFIX}${i}`, 'BOOL'))

// ---------------------------------------------------------------- POUs

/** A POU from its ST text, through the parser of the ST import, without the kept declaration text. */
export function pouFromText(text: string, type: 'program' | 'function-block', documentation: string): PLCPou {
  const pou = parseTextualPouFromString(text, 'st', type)
  const { variablesText: _text, ...rest } = pou as PLCPou & { variablesText?: string }
  return documentation ? { ...rest, documentation } : rest
}

/** A VAR block, or nothing when it has no line. */
export const block = (keyword: string, lines: string[]): string =>
  lines.length === 0 ? '' : `${keyword}\n${lines.map((l) => `  ${l}`).join('\n')}\nEND_VAR\n`

/**
 * The declaration of a tag, a parameter, or a local tag. An alias has no type of its own: an alias
 * of a bit becomes a BOOL, and the link to its base tag is lost.
 */
export function tagDeclaration(ctx: ImportContext, scope: Scope, where: string, tag: X): string | null {
  const name = attr(tag, 'Name')
  checkName(ctx, where, name)
  const doc = textOf(tag.Description).trim()
  if (attr(tag, 'TagType') === 'Alias') {
    const target = attr(tag, 'AliasFor')
    if (/\.\d+$/.test(target)) {
      scope.aliases.push(name)
      return declaration(name, 'BOOL', undefined, doc || `Alias for ${target}`)
    }
    warn(ctx, `alias:${where}:${name}`, `${where}: ${name} is an alias for ${target}. The import skips it.`)
    return null
  }
  const kind = scope.blockKinds.get(name.toUpperCase())
  const type = kind ?? iecType(ctx, `${where}, ${name}`, attr(tag, 'DataType'), attr(tag, 'Dimensions'))
  if (!type) return null
  return declaration(name, type, initialValue(tag, type), doc)
}

/** Writes one warning that lists the alias variables of a POU. */
export function warnAliases(ctx: ImportContext, where: string, { aliases }: Scope): void {
  if (aliases.length === 0) return
  const shown = aliases.slice(0, 5).join(', ') + (aliases.length > 5 ? ', ...' : '')
  warn(
    ctx,
    `aliases:${where}`,
    `${where}: ${aliases.length} alias tags (${shown}) become own BOOL variables. The link to their base tag is lost.`,
  )
}

const USAGE_BLOCK: Record<string, string> = { Input: 'VAR_INPUT', Output: 'VAR_OUTPUT', InOut: 'VAR_IN_OUT' }

/** Notes the Logix data type of each tag of a scope, for the RLL conversion. */
export function noteTagTypes(scope: Scope, tags: X[]): void {
  for (const t of tags) scope.tagTypes.set(attr(t, 'Name').toUpperCase(), attr(t, 'DataType').toUpperCase())
}

/** An AOI as a FUNCTION_BLOCK. */
function aoiPou(ctx: ImportContext, aoi: X): PLCPou | null {
  const name = attr(aoi, 'Name')
  const where = `AOI ${name}`
  checkName(ctx, where, name)
  const scope = newScope()
  const parameters = list(rec(aoi.Parameters).Parameter).filter((p) => !IMPLICIT.has(attr(p, 'Name').toUpperCase()))
  const locals = list(rec(aoi.LocalTags).LocalTag)
  noteTagTypes(scope, [...parameters, ...locals])

  // The body comes first: a TOF in it changes the type of its timer.
  const routines = list(rec(aoi.Routines).Routine)
  const logic = routines.find((r) => attr(r, 'Name') === 'Logic')
  for (const r of routines)
    if (r !== logic)
      warn(
        ctx,
        `aoi-routine:${name}:${attr(r, 'Name')}`,
        `${where}: the ${attr(r, 'Name')} routine has no IEC equivalent. The import skips it.`,
      )
  const body = logic
    ? routineBody(ctx, scope, `${where}, routine Logic`, logic)
    : `(* L5X: ${commentSafe(where)} has no Logic routine. *)`

  const blocks: Record<string, string[]> = { VAR_INPUT: [], VAR_OUTPUT: [], VAR_IN_OUT: [], VAR: [] }
  for (const p of parameters) {
    const keyword = USAGE_BLOCK[attr(p, 'Usage')] ?? 'VAR'
    const line = tagDeclaration(ctx, scope, where, p)
    if (line) blocks[keyword].push(keyword === 'VAR_IN_OUT' ? line.replace(/ := [^;]*;/, ';') : line)
  }
  for (const t of locals) {
    const line = tagDeclaration(ctx, scope, where, t)
    if (line) blocks.VAR.push(line)
  }
  blocks.VAR.push(...conditionDeclarations(scope))
  warnAliases(ctx, where, scope)

  const declarations = Object.entries(blocks)
    .map(([keyword, lines]) => block(keyword, lines))
    .join('')
  const text = `FUNCTION_BLOCK ${name}\n${declarations}\n${body || ';'}\nEND_FUNCTION_BLOCK\n`
  try {
    return pouFromText(text, 'function-block', textOf(aoi.Description).trim())
  } catch (error) {
    warn(ctx, `parse:${where}`, `${where}: the import could not read the result (${String(error)}). It skips the AOI.`)
    return null
  }
}

/**
 * A Logix program as a PROGRAM. Logix runs only the main routine, and a JSR runs another routine
 * of the program. So the main routine is the body, and the code of a routine goes in at each JSR
 * without parameters, in the same order of execution. A routine that no JSR calls does not run,
 * and the import skips it.
 */
function programPou(ctx: ImportContext, program: X): PLCPou | null {
  const name = attr(program, 'Name')
  const where = `Program ${name}`
  checkName(ctx, where, name)
  const scope = newScope()
  const tags = list(rec(program.Tags).Tag)
  noteTagTypes(scope, tags)

  const routines = list(rec(program.Routines).Routine)
  const byName = new Map(routines.map((r) => [attr(r, 'Name').toUpperCase(), r]))
  const mainName = attr(program, 'MainRoutineName')
  let main = byName.get(mainName.toUpperCase())
  if (!main && routines.length > 0) {
    main = routines[0]
    warn(
      ctx,
      `main:${where}`,
      `${where}: the main routine "${mainName}" is not in the file. The import uses ${attr(main, 'Name')}.`,
    )
  }
  const faultName = attr(program, 'FaultRoutineName')
  if (faultName)
    warn(ctx, `fault:${where}`, `${where}: the fault routine ${faultName} has no IEC equivalent. The import skips it.`)

  const called = new Set<string>([attr(main ?? {}, 'Name').toUpperCase(), faultName.toUpperCase()])
  const stack: string[] = [attr(main ?? {}, 'Name').toUpperCase()]
  scope.jsr = (operands) => {
    const target = (operands[0] ?? '').trim()
    const parameters = operands.slice(1).map((o) => o.trim())
    const routine = byName.get(target.toUpperCase())
    if (!routine || stack.includes(target.toUpperCase())) return null
    if (parameters.length > 1 || (parameters.length === 1 && parameters[0] !== '0')) return null
    called.add(target.toUpperCase())
    stack.push(target.toUpperCase())
    const body = routineBody(ctx, scope, `${where}, routine ${attr(routine, 'Name')}`, routine)
    stack.pop()
    warn(
      ctx,
      `inline:${where}:${target}`,
      `${where}: each JSR to ${target} becomes the code of ${target} at that point.`,
    )
    return `(* L5X: routine ${commentSafe(target)} *)\n${body || ';'}`
  }
  const body = main
    ? routineBody(ctx, scope, `${where}, routine ${attr(main, 'Name')}`, main)
    : `(* L5X: ${commentSafe(where)} has no routine. *)`
  for (const r of routines)
    if (!called.has(attr(r, 'Name').toUpperCase()))
      warn(
        ctx,
        `uncalled:${where}:${attr(r, 'Name')}`,
        `${where}: no JSR calls the routine ${attr(r, 'Name')}. The import skips it.`,
      )

  const variables: string[] = []
  const constants: string[] = []
  for (const t of tags) {
    const line = tagDeclaration(ctx, scope, where, t)
    if (line) (attr(t, 'Constant') === 'true' ? constants : variables).push(line)
  }
  variables.push(...conditionDeclarations(scope))
  warnAliases(ctx, where, scope)
  const declarations = block('VAR CONSTANT', constants) + block('VAR', variables)
  const text = `PROGRAM ${name}\n${declarations}\n${body || ';'}\nEND_PROGRAM\n`
  try {
    return pouFromText(text, 'program', textOf(program.Description).trim())
  } catch (error) {
    warn(
      ctx,
      `parse:${where}`,
      `${where}: the import could not read the result (${String(error)}). It skips the program.`,
    )
    return null
  }
}

/** Warnings for the controller content that this import does not take: the tags and the tasks. */
function warnController(ctx: ImportContext, controller: X): void {
  const tags = list(rec(controller.Tags).Tag).map((t) => attr(t, 'Name'))
  if (tags.length > 0) {
    const shown = tags.slice(0, 5).join(', ') + (tags.length > 5 ? ', ...' : '')
    warn(
      ctx,
      'controller-tags',
      `Controller: ${tags.length} controller tags (${shown}) are not imported. Declare a global variable for each tag that a POU uses.`,
    )
  }
  if (list(rec(controller.Tasks).Task).length > 0)
    warn(ctx, 'tasks', 'Controller: the tasks are not imported. Put each program in a task of IOloom.')
}

// ---------------------------------------------------------------- entry

/** Reads the text of an L5X file. Throws only when the file is not an L5X file. */
export function l5xToElements(content: string): L5xElements {
  const root = rec(rec(parser.parse(content.replace(/^\uFEFF/, ''))).RSLogix5000Content)
  if (Object.keys(root).length === 0) throw new Error('The file has no <RSLogix5000Content>.')
  const controller = rec(root.Controller)
  const udts = list(rec(controller.DataTypes).DataType)
  const aois = list(rec(controller.AddOnInstructionDefinitions).AddOnInstructionDefinition)
  const ctx: ImportContext = {
    userTypes: new Map(),
    aois: new Map(),
    memberRenames: new Map(),
    warnings: [],
    warned: new Set(),
  }
  for (const e of [...udts, ...aois]) ctx.userTypes.set(attr(e, 'Name').toUpperCase(), attr(e, 'Name'))
  for (const a of aois) ctx.aois.set(attr(a, 'Name').toUpperCase(), a)

  const dataTypes = udts.map((dt) => dataTypeOf(ctx, dt)).filter((d): d is PLCDataType => d !== null)
  const programs = list(rec(controller.Programs).Program)
  const pous = [...aois.map((a) => aoiPou(ctx, a)), ...programs.map((p) => programPou(ctx, p))].filter(
    (p): p is PLCPou => p !== null,
  )
  warnController(ctx, controller)
  return { pous, dataTypes, warnings: ctx.warnings }
}
