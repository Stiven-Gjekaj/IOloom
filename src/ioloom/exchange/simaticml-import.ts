// Reads a Siemens SimaticML file (a TIA Portal Openness block export) into IOloom elements.
//
// The root is <Document> with <Engineering version="V..."/>. The reader takes these blocks:
// - SW.Blocks.FC gives a FUNCTION. The Return section gives the return type.
//   IOloom refuses a FUNCTION without a return type. Thus an FC with the return type Void gives a
//   FUNCTION with the return type BOOL, and a warning. The FC stays stateless, as in TIA Portal.
// - SW.Blocks.FB gives a FUNCTION_BLOCK.
// - SW.Blocks.OB gives a PROGRAM. The Input section of an OB (the start information) gives VAR_TEMP.
// - SW.Types.PlcStruct (a UDT) gives a STRUCT data type.
// - SW.Blocks.GlobalDB and the other objects give a warning only.
//
// The interface sections: Input gives VAR_INPUT, Output gives VAR_OUTPUT, InOut gives VAR_IN_OUT,
// Static gives VAR, Temp gives VAR_TEMP (VAR in a FUNCTION, where all variables are temporary),
// and Constant gives VAR CONSTANT.
//
// The reader matches the local element names. Thus it reads the Interface namespaces v3 to v5 and
// the FlgNet namespaces v3 to v5. It builds the Structured Text of each block and parses that text
// with the parsers of the project. Thus the elements have the same shape as the other imports.
// This file has no dependency on Node, Electron, or React.
import { XMLParser } from 'fast-xml-parser'

import { parseDataTypeFromText } from '../../frontend/utils/PLC/data-type-declarations'
import { parseTextualPouFromString } from '../../frontend/utils/PLC/pou-text-parser'
import type { PLCDataType, PLCPou } from '../../middleware/shared/ports/types'

/** The elements that a SimaticML file gives, and the warnings for the parts that it does not convert. */
export interface SimaticMlElements {
  pous: PLCPou[]
  dataTypes: PLCDataType[]
  warnings: string[]
}

/** One XML element, with its children in the order of the file. */
interface XNode {
  name: string
  attrs: Record<string, string>
  children: XNode[]
  text: string
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  preserveOrder: true,
  removeNSPrefix: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: false,
  processEntities: true,
})

/** Converts the output of the parser (preserveOrder) to a tree of XNode. */
function toNodes(items: unknown): XNode[] {
  if (!Array.isArray(items)) return []
  const nodes: XNode[] = []
  for (const item of items as Record<string, unknown>[]) {
    if ('#text' in item) {
      nodes.push({ name: '#text', attrs: {}, children: [], text: String(item['#text']) })
      continue
    }
    const name = Object.keys(item).find((k) => k !== ':@')
    if (!name) continue
    const attrs: Record<string, string> = {}
    for (const [k, v] of Object.entries((item[':@'] as Record<string, unknown> | undefined) ?? {})) attrs[k] = String(v)
    nodes.push({ name, attrs, children: toNodes(item[name]), text: '' })
  }
  return nodes
}

const kids = (n: XNode | undefined, name?: string): XNode[] =>
  (n?.children ?? []).filter((c) => c.name !== '#text' && (name === undefined || c.name === name))
const kid = (n: XNode | undefined, name: string): XNode | undefined => kids(n, name)[0]
const textOf = (n: XNode | undefined): string =>
  !n ? '' : n.name === '#text' ? n.text : n.children.map(textOf).join('')

/** The text of a <MultilingualText> with this composition name: the first text that is not empty. */
function multilingual(objectList: XNode | undefined, composition: string): string {
  const text = kids(objectList, 'MultilingualText').find((m) => m.attrs.CompositionName === composition)
  for (const item of kids(kid(text, 'ObjectList'), 'MultilingualTextItem')) {
    const value = textOf(kid(kid(item, 'AttributeList'), 'Text')).trim()
    if (value) return value
  }
  return ''
}

/** An ST comment. The text cannot close the comment early. */
export const stComment = (text: string): string => `(* ${text.replace(/\(\*/g, '( *').replace(/\*\)/g, '* )')} *)`

/** An IEC identifier for a name of TIA Portal, which can hold spaces and other characters. */
export function iecName(name: string): string {
  let id = name.trim().replace(/[^A-Za-z0-9_]/g, '_')
  if (!/^[A-Za-z_]/.test(id)) id = `_${id}`
  return id
}

/** The IEC literal for a constant of TIA Portal: `W#16#FF` gives `16#FF`, `true` gives `TRUE`. */
export function iecLiteral(value: string): string {
  const s = value.trim()
  if (/^(true|false)$/i.test(s)) return s.toUpperCase()
  return s
    .replace(/^(B|W|DW|LW)#(16|8|2)#/i, '$2#')
    .replace(/^(S5T|S5TIME|LT|LTIME|TIME|T)#/i, 'T#')
    .replace(/^(TIME_OF_DAY|TOD)#/i, 'TOD#')
    .replace(/^(DATE_AND_TIME|DT)#/i, 'DT#')
    .replace(/^(DATE|D)#/i, 'D#')
}

const ELEMENTARY: Record<string, string> = {
  bool: 'BOOL',
  byte: 'BYTE',
  word: 'WORD',
  dword: 'DWORD',
  lword: 'LWORD',
  sint: 'SINT',
  int: 'INT',
  dint: 'DINT',
  lint: 'LINT',
  usint: 'USINT',
  uint: 'UINT',
  udint: 'UDINT',
  ulint: 'ULINT',
  real: 'REAL',
  lreal: 'LREAL',
  time: 'TIME',
  string: 'STRING',
  wstring: 'WSTRING',
  date: 'DATE',
  time_of_day: 'TOD',
  tod: 'TOD',
  date_and_time: 'DT',
  dt: 'DT',
}

/** The instance types of the system function blocks. IEC_TIMER and IEC_COUNTER get their kind from the body. */
const FB_TYPES: Record<string, string> = {
  ton: 'TON',
  tof: 'TOF',
  tp: 'TP',
  ton_time: 'TON',
  tof_time: 'TOF',
  tp_time: 'TP',
  ctu: 'CTU',
  ctd: 'CTD',
  ctud: 'CTUD',
  ctu_int: 'CTU',
  ctd_int: 'CTD',
  ctud_int: 'CTUD',
  r_trig: 'R_TRIG',
  f_trig: 'F_TRIG',
}

/** The state of the conversion of one block. */
interface BlockContext {
  block: string
  warnings: Set<string>
  /** The FUNCTION name that replaces the operand Ret_Val, for an FC. */
  functionName?: string
  /** The global tags and data blocks that the body uses. IOloom does not declare them. */
  globals: Set<string>
  /** The kind of system function block (TON, CTU) that the body calls for each instance name. */
  instanceKinds: Map<string, string>
}

/** The IEC type for a Datatype of TIA Portal, or null when IOloom has no such type. */
export function iecType(datatype: string, instanceKind?: string): string | null {
  const dt = datatype.trim()
  const quoted = /^"(.+)"$/.exec(dt)
  if (quoted) return iecName(quoted[1])
  const array = /^Array\s*\[(.+)\]\s+of\s+(.+)$/i.exec(dt)
  if (array) {
    const base = iecType(array[2])
    if (!base) return null
    const dims = array[1].split(',').map((d) => d.trim().replace(/\s+/g, ''))
    if (!dims.every((d) => /^-?\w+\.\.-?\w+$/.test(d))) return null
    return `ARRAY[${dims.join(', ')}] OF ${base}`
  }
  const sized = /^(W?String)\s*\[\s*(\d+)\s*\]$/i.exec(dt)
  if (sized) return `${sized[1].toUpperCase()}[${sized[2]}]`
  const lower = dt.toLowerCase()
  if (ELEMENTARY[lower]) return ELEMENTARY[lower]
  if (FB_TYPES[lower]) return FB_TYPES[lower]
  if (lower === 'iec_timer') return instanceKind ?? 'TON'
  if (lower === 'iec_counter') return instanceKind ?? 'CTU'
  return null
}

/** The declaration lines of the members of one interface section. */
function memberLines(section: XNode | undefined, ctx: BlockContext): string[] {
  const lines: string[] = []
  for (const member of kids(section, 'Member')) {
    const name = member.attrs.Name ?? ''
    const datatype = member.attrs.Datatype ?? ''
    const id = iecName(name)
    if (id !== name) ctx.warnings.add(`${ctx.block}: the member "${name}" gets the name "${id}".`)
    const type = iecType(datatype, ctx.instanceKinds.get(id))
    if (!type) {
      ctx.warnings.add(
        `${ctx.block}: the member "${name}" has the type "${datatype}", which IOloom does not know. The member is left out.`,
      )
      continue
    }
    const start = textOf(kid(member, 'StartValue')).trim()
    const comment = textOf(kid(kid(member, 'Comment'), 'MultiLanguageText')).trim()
    let line = `  ${id} : ${type}`
    if (start) line += ` := ${iecLiteral(start)}`
    line += ';'
    if (comment) line += ` ${stComment(comment.replace(/\s+/g, ' '))}`
    lines.push(line)
  }
  return lines
}

type BlockKind = 'FC' | 'FB' | 'OB'

/** The VAR blocks of an interface, in the order of IEC. */
function varBlocks(sections: XNode | undefined, kind: BlockKind, ctx: BlockContext): string {
  const section = (name: string) => kids(sections, 'Section').find((s) => s.attrs.Name === name)
  const temp = kind === 'FC' ? 'VAR' : 'VAR_TEMP'
  const order: [string, string][] = [
    ['Input', kind === 'OB' ? 'VAR_TEMP' : 'VAR_INPUT'],
    ['Output', 'VAR_OUTPUT'],
    ['InOut', 'VAR_IN_OUT'],
    ['Static', 'VAR'],
    ['Temp', temp],
    ['Constant', 'VAR CONSTANT'],
  ]
  const text: string[] = []
  for (const [name, keyword] of order) {
    const lines = memberLines(section(name), ctx)
    if (lines.length > 0) text.push(keyword, ...lines, 'END_VAR')
  }
  for (const s of kids(sections, 'Section')) {
    const name = s.attrs.Name ?? ''
    if (!['Input', 'Output', 'InOut', 'Static', 'Temp', 'Constant', 'Return', 'None'].includes(name))
      ctx.warnings.add(`${ctx.block}: the interface section "${name}" is not read.`)
  }
  return text.join('\n')
}

/** The ST of one compile unit (network), with its title and comment as ST comments. */
function networkText(unit: XNode, index: number, ctx: BlockContext): string {
  const attributes = kid(unit, 'AttributeList')
  const objects = kid(unit, 'ObjectList')
  const title = multilingual(objects, 'Title')
  const comment = multilingual(objects, 'Comment')
  const language = textOf(kid(attributes, 'ProgrammingLanguage')).trim()
  const lines = [stComment(`Network ${index}${title ? `: ${title}` : ''}`)]
  if (comment) lines.push(stComment(comment))
  lines.push(networkBody(kid(attributes, 'NetworkSource'), language, index, ctx))
  return lines.join('\n')
}

/** A part or an operand that the reader does not convert. */
class Unsupported extends Error {
  constructor(readonly what: string) {
    super(what)
  }
}

/** The dotted path of the <Component> elements of a symbol or an instance, with array indexes. */
function symbolPath(holder: XNode, ctx: BlockContext, local: boolean): string {
  const components = kids(holder, 'Component')
  if (components.length === 0) throw new Unsupported('operand without a symbol')
  return components
    .map((component, i) => {
      if (component.attrs.SliceAccessModifier)
        throw new Unsupported(`slice access ${component.attrs.SliceAccessModifier}`)
      const raw = component.attrs.Name ?? ''
      let name = iecName(raw)
      if (local && i === 0 && ctx.functionName && raw.toLowerCase() === 'ret_val') name = ctx.functionName
      const indexes = kids(component, 'Access').map((a) => operand(a, ctx))
      return indexes.length > 0 ? `${name}[${indexes.join(', ')}]` : name
    })
    .join('.')
}

/** The ST text of an <Access> operand: a variable path or a literal. */
function operand(access: XNode, ctx: BlockContext): string {
  const scope = access.attrs.Scope ?? ''
  switch (scope) {
    case 'LocalVariable':
    case 'LocalConstant':
      return symbolPath(kid(access, 'Symbol') ?? access, ctx, true)
    case 'GlobalVariable':
    case 'GlobalConstant': {
      const path = symbolPath(kid(access, 'Symbol') ?? access, ctx, false)
      ctx.globals.add(path.split(/[.[]/)[0])
      return path
    }
    case 'LiteralConstant':
    case 'TypedConstant': {
      const value = textOf(kid(kid(access, 'Constant'), 'ConstantValue'))
      if (!value.trim()) throw new Unsupported('constant without a value')
      return iecLiteral(value)
    }
    default:
      throw new Unsupported(scope === 'Address' ? 'absolute address' : `operand scope ${scope || 'none'}`)
  }
}

/** Adds the warning for a part that is not converted, and gives the ST comment for it. */
function notConverted(what: string, index: number, ctx: BlockContext): string {
  ctx.warnings.add(`${ctx.block}, network ${index}: "${what}" is not converted.`)
  return stComment(`SimaticML: ${what}`)
}

/** The ST of the tokens of an SCL network, in the order of the file. */
function sclTokens(holder: XNode, index: number, ctx: BlockContext): string {
  let out = ''
  for (const node of kids(holder)) {
    switch (node.name) {
      case 'Token':
        out += node.attrs.Text ?? ''
        break
      case 'Blank':
        out += ' '.repeat(Number(node.attrs.Num ?? 1) || 1)
        break
      case 'NewLine':
        out += '\n'.repeat(Number(node.attrs.Num ?? 1) || 1)
        break
      case 'Text':
        out += textOf(node)
        break
      case 'LineComment':
      case 'Comment':
        out += stComment(kids(node, 'Text').map(textOf).join(' ').trim() || textOf(node).trim())
        break
      case 'Parameter':
        out += iecName(node.attrs.Name ?? '') + sclTokens(node, index, ctx)
        break
      case 'Access':
        try {
          out += node.attrs.Scope === 'Call' ? sclCall(node, index, ctx) : operand(node, ctx)
        } catch (error) {
          if (!(error instanceof Unsupported)) throw error
          out += notConverted(error.what, index, ctx)
        }
        break
      default:
        out += notConverted(node.name, index, ctx)
    }
  }
  return out
}

/** The ST of a call in SCL: the instance or the block name, then the parameter tokens. */
function sclCall(access: XNode, index: number, ctx: BlockContext): string {
  const info = kid(access, 'CallInfo')
  if (!info) throw new Unsupported('call without CallInfo')
  const instance = kid(info, 'Instance') ?? kid(access, 'Instance')
  const target = instance
    ? symbolPath(kid(instance, 'Symbol') ?? instance, ctx, instance.attrs.Scope !== 'GlobalVariable')
    : iecName(info.attrs.Name ?? '')
  if (instance?.attrs.Scope === 'GlobalVariable') ctx.globals.add(target.split('.')[0])
  return target + sclTokens({ ...info, children: info.children.filter((c) => c.name !== 'Instance') }, index, ctx)
}

/** The SCL keywords of TIA Portal that IEC does not have become comments. */
const sclToIec = (text: string): string =>
  text.replace(
    /^([ \t]*)((?:END_)?REGION\b.*)$/gim,
    (_m, indent: string, line: string) => indent + stComment(line.trim()),
  )

/** An ST expression and its precedence: OR 1, XOR 2, AND 3, comparison 4, add 5, multiply 6, NOT 7, operand 8. */
interface Expr {
  t: string
  p: number
}
const atom = (t: string): Expr => ({ t, p: t.startsWith('-') ? 7 : 8 })
const TRUE: Expr = { t: 'TRUE', p: 8 }
const FALSE: Expr = { t: 'FALSE', p: 8 }
const wrap = (e: Expr, min: number): string => (e.p >= min ? e.t : `(${e.t})`)
const not = (e: Expr): Expr =>
  e === TRUE || e.t === 'TRUE' ? FALSE : e.t === 'FALSE' ? TRUE : { t: `NOT ${wrap(e, 7)}`, p: 7 }

/** Joins boolean expressions. Series contacts give AND, parallel branches give OR. */
function logic(op: 'AND' | 'OR' | 'XOR', items: Expr[]): Expr {
  const p = op === 'OR' ? 1 : op === 'XOR' ? 2 : 3
  let list = items
  if (op === 'AND') list = items.filter((e) => e.t !== 'TRUE')
  if (op === 'OR' && items.some((e) => e.t === 'TRUE')) return TRUE
  if (list.length === 0) return op === 'AND' ? TRUE : FALSE
  if (list.length === 1) return list[0]
  return { t: list.map((e) => wrap(e, p)).join(` ${op} `), p }
}

/** Joins numeric expressions from the left. */
function arith(op: string, items: Expr[]): Expr {
  const p = op === '+' || op === '-' ? 5 : 6
  if (items.length === 1) return items[0]
  return { t: items.map((e, i) => wrap(e, i === 0 ? p : p + 1)).join(` ${op} `), p }
}

const COMPARE: Record<string, string> = { Eq: '=', Ne: '<>', Lt: '<', Le: '<=', Gt: '>', Ge: '>=' }
const LOGIC: Record<string, 'AND' | 'OR' | 'XOR'> = { A: 'AND', O: 'OR', X: 'XOR' }
const ARITH: Record<string, string> = { Add: '+', Sub: '-', Mul: '*', Div: '/', Mod: 'MOD' }
/** The input pins of the system function blocks, in the order of their call. */
const FB_PINS: Record<string, string[]> = {
  TON: ['IN', 'PT'],
  TOF: ['IN', 'PT'],
  TP: ['IN', 'PT'],
  CTU: ['CU', 'R', 'PV'],
  CTD: ['CD', 'LD', 'PV'],
  CTUD: ['CU', 'CD', 'R', 'LD', 'PV'],
  R_TRIG: ['CLK'],
  F_TRIG: ['CLK'],
}
const VALUE_PARTS = new Set(['Contact', 'Move', ...Object.keys(COMPARE), ...Object.keys(LOGIC), ...Object.keys(ARITH)])
const COILS = new Set(['Coil', 'SCoil', 'RCoil'])
const OUTPUT_PIN = /^(out\d*|eno|q|et|cv|qu|qd|ret_val)$/i

type Connection = { kind: 'rail' } | { kind: 'ident'; uid: string } | { kind: 'name'; uid: string; pin: string }

/**
 * Converts a LAD or FBD network (<FlgNet>) to ST. A wire is a node of the graph: the power rail and
 * the output pins on it drive it, and the input pins on it read it. When no output pin drives a
 * wire, its operand (IdentCon) drives it. When an output pin drives it, its operand receives the value.
 */
class FlgNetConverter {
  private readonly parts = new Map<string, XNode>()
  private readonly accesses = new Map<string, XNode>()
  private readonly nets: Connection[][] = []
  private readonly pinNets = new Map<string, number[]>()
  private readonly done = new Set<string>()
  private readonly reported = new Set<string>()
  private readonly lines: string[] = []

  constructor(
    flg: XNode,
    private readonly index: number,
    private readonly ctx: BlockContext,
  ) {
    for (const node of kids(kid(flg, 'Parts'))) {
      const uid = node.attrs.UId ?? ''
      if (node.name === 'Access') this.accesses.set(uid, node)
      else this.parts.set(uid, node)
    }
    for (const wire of kids(kid(flg, 'Wires'), 'Wire')) {
      const net: Connection[] = []
      for (const c of kids(wire)) {
        const uid = c.attrs.UId ?? ''
        if (c.name === 'Powerrail') net.push({ kind: 'rail' })
        else if (c.name === 'IdentCon') net.push({ kind: 'ident', uid })
        else if (c.name === 'NameCon') net.push({ kind: 'name', uid, pin: c.attrs.Name ?? '' })
      }
      const i = this.nets.push(net) - 1
      for (const c of net) {
        if (c.kind !== 'name') continue
        const key = `${c.uid}:${c.pin}`
        this.pinNets.set(key, [...(this.pinNets.get(key) ?? []), i])
      }
    }
  }

  /** The ST statements of the network. */
  convert(): string {
    for (const [uid, part] of this.parts) {
      try {
        const name = this.partName(part)
        if (name !== 'Call' && !VALUE_PARTS.has(name) && !COILS.has(name) && !FB_PINS[name]) throw new Unsupported(name)
        this.emit(uid)
      } catch (error) {
        if (!(error instanceof Unsupported)) throw error
        if (!this.reported.has(error.what)) {
          this.reported.add(error.what)
          this.lines.push(notConverted(error.what, this.index, this.ctx))
        }
      }
    }
    return this.lines.join('\n')
  }

  private partName(part: XNode): string {
    return part.name === 'Call' ? 'Call' : (part.attrs.Name ?? part.name)
  }

  private params(part: XNode): XNode[] {
    return kids(kid(part, 'CallInfo'), 'Parameter')
  }

  private isOutput(uid: string, pin: string): boolean {
    const part = this.parts.get(uid)
    if (!part) return false
    if (part.name === 'Call') {
      const param = this.params(part).find((p) => p.attrs.Name === pin)
      return param ? param.attrs.Section === 'Output' || param.attrs.Section === 'Return' : pin === 'eno'
    }
    return OUTPUT_PIN.test(pin)
  }

  private negated(uid: string, pin: string): boolean {
    return kids(this.parts.get(uid), 'Negated').some((n) => n.attrs.Name === pin)
  }

  private operandExpr(uid: string): Expr {
    const access = this.accesses.get(uid)
    if (!access) throw new Unsupported(`connection to UId ${uid}`)
    return atom(operand(access, this.ctx))
  }

  /** The value on a wire: the OR of its drivers. */
  private netValue(net: number): Expr | undefined {
    const conns = this.nets[net]
    const drivers = conns.filter((c) => c.kind === 'rail' || (c.kind === 'name' && this.isOutput(c.uid, c.pin)))
    const values =
      drivers.length > 0
        ? drivers.map((c) => (c.kind === 'name' ? this.output(c.uid, c.pin) : TRUE))
        : conns.flatMap((c) => (c.kind === 'ident' ? [this.operandExpr(c.uid)] : []))
    return values.length > 0 ? logic('OR', values) : undefined
  }

  /** The value at an input pin, or undefined when no wire reaches it. */
  private input(uid: string, pin: string): Expr | undefined {
    const values = (this.pinNets.get(`${uid}:${pin}`) ?? []).flatMap((n) => this.netValue(n) ?? [])
    if (values.length === 0) return undefined
    const value = logic('OR', values)
    return this.negated(uid, pin) ? not(value) : value
  }

  private required(uid: string, pin: string): Expr {
    const value = this.input(uid, pin)
    if (!value) throw new Unsupported(`${this.partName(this.parts.get(uid)!)} without the input ${pin}`)
    return value
  }

  /** The values of the inputs in1, in2, and so on. */
  private numbered(uid: string): Expr[] {
    const pins = [...this.pinNets.keys()]
      .filter((k) => k.startsWith(`${uid}:`))
      .map((k) => k.slice(uid.length + 1))
      .filter((p) => /^in\d+$/.test(p))
      .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))
    const values = pins.flatMap((p) => this.input(uid, p) ?? [])
    if (values.length === 0) throw new Unsupported(`${this.partName(this.parts.get(uid)!)} without inputs`)
    return values
  }

  /** The operands that a wire on an output pin (or on the operand pin of a coil) writes. */
  private sinks(uid: string, pin: string): string[] {
    return (this.pinNets.get(`${uid}:${pin}`) ?? []).flatMap((n) =>
      this.nets[n].flatMap((c) => (c.kind === 'ident' ? [this.operandExpr(c.uid).t] : [])),
    )
  }

  /** The output pins of a part that have a wire. */
  private outputPins(uid: string): string[] {
    return [...this.pinNets.keys()]
      .filter((k) => k.startsWith(`${uid}:`))
      .map((k) => k.slice(uid.length + 1))
      .filter((p) => p !== 'eno' && this.isOutput(uid, p))
  }

  /** The instance of a system function block or of an FB call. */
  private instance(part: XNode, kind?: string): string {
    const instance = kid(part, 'Instance') ?? kid(kid(part, 'CallInfo'), 'Instance')
    if (!instance) throw new Unsupported(`${this.partName(part)} without an instance`)
    const global = instance.attrs.Scope === 'GlobalVariable'
    const path = symbolPath(kid(instance, 'Symbol') ?? instance, this.ctx, !global)
    if (global) this.ctx.globals.add(path.split(/[.[]/)[0])
    else if (kind && /^\w+$/.test(path)) this.ctx.instanceKinds.set(path, kind)
    return path
  }

  private push(condition: Expr | undefined, statements: string[]): void {
    if (statements.length === 0) return
    if (!condition || condition.t === 'TRUE') {
      this.lines.push(...statements)
      return
    }
    this.lines.push(`IF ${condition.t} THEN`, ...statements.map((s) => `  ${s}`), 'END_IF;')
  }

  /** The value at an output pin of a part. */
  private output(uid: string, pin: string): Expr {
    const part = this.parts.get(uid)
    if (!part) throw new Unsupported(`connection to UId ${uid}`)
    const value = this.compute(part, uid, pin)
    return this.negated(uid, pin) ? not(value) : value
  }

  private compute(part: XNode, uid: string, pin: string): Expr {
    const name = this.partName(part)
    if (pin === 'eno' && (name === 'Call' || FB_PINS[name] || VALUE_PARTS.has(name))) {
      if (name === 'Call' || FB_PINS[name]) this.emit(uid)
      return this.input(uid, 'en') ?? TRUE
    }
    if (name === 'Contact') return logic('AND', [this.input(uid, 'in') ?? TRUE, this.required(uid, 'operand')])
    if (COILS.has(name)) {
      this.emit(uid)
      return this.input(uid, 'in') ?? TRUE
    }
    if (LOGIC[name]) return logic(LOGIC[name], this.numbered(uid))
    if (COMPARE[name]) {
      const a = this.required(uid, 'in1')
      const b = this.required(uid, 'in2')
      const compare = { t: `${wrap(a, 5)} ${COMPARE[name]} ${wrap(b, 5)}`, p: 4 }
      return logic('AND', [this.input(uid, 'pre') ?? TRUE, compare])
    }
    if (ARITH[name]) return arith(ARITH[name], this.numbered(uid))
    if (name === 'Move') return this.required(uid, 'in')
    if (FB_PINS[name]) {
      this.emit(uid)
      return atom(`${this.instance(part, name)}.${pin.toUpperCase()}`)
    }
    if (name === 'Call') {
      const info = kid(part, 'CallInfo')
      if (info?.attrs.BlockType !== 'FB')
        throw new Unsupported(`output ${pin} of ${info?.attrs.Name ?? 'a call'} into a part`)
      this.emit(uid)
      return atom(`${this.instance(part)}.${iecName(pin)}`)
    }
    throw new Unsupported(name)
  }

  /** Writes the statements of a part, once. The statements of the parts it reads come first. */
  private emit(uid: string): void {
    if (this.done.has(uid)) return
    this.done.add(uid)
    const part = this.parts.get(uid)!
    const name = this.partName(part)
    const en = this.input(uid, 'en')
    if (COILS.has(name)) {
      const targets = this.sinks(uid, 'operand')
      if (targets.length !== 1) throw new Unsupported(`${name} without one operand`)
      const value = this.input(uid, 'in') ?? TRUE
      if (name === 'Coil') {
        this.lines.push(`${targets[0]} := ${(this.negated(uid, 'operand') ? not(value) : value).t};`)
      } else {
        this.push(value, [`${targets[0]} := ${name === 'SCoil' ? 'TRUE' : 'FALSE'};`])
      }
      return
    }
    if (FB_PINS[name]) {
      const instance = this.instance(part, name)
      const args = FB_PINS[name].flatMap((p) => {
        const value = this.input(uid, p)
        return value ? [`${p} := ${value.t}`] : []
      })
      const outputs = this.outputPins(uid).flatMap((p) =>
        this.sinks(uid, p).map((s) => `${s} := ${instance}.${p.toUpperCase()};`),
      )
      this.push(en, [`${instance}(${args.join(', ')});`, ...outputs])
      return
    }
    if (name === 'Call') {
      this.push(en, this.callStatements(part, uid))
      return
    }
    // A value part writes its result only when a wire takes it to an operand.
    const statements = this.outputPins(uid).flatMap((p) => {
      const sinks = this.sinks(uid, p)
      return sinks.length > 0 ? sinks.map((s) => `${s} := ${this.output(uid, p).t};`) : []
    })
    this.push(en, statements)
  }

  private callStatements(part: XNode, uid: string): string[] {
    const info = kid(part, 'CallInfo')!
    const params = this.params(part)
    const args = params
      .filter((p) => p.attrs.Section === 'Input' || p.attrs.Section === 'InOut')
      .flatMap((p) => {
        const value = this.input(uid, p.attrs.Name ?? '')
        return value ? [`${iecName(p.attrs.Name ?? '')} := ${value.t}`] : []
      })
    const outputs = params.filter((p) => p.attrs.Section === 'Output')
    if (info.attrs.BlockType === 'FB') {
      const instance = this.instance(part)
      return [
        `${instance}(${args.join(', ')});`,
        ...outputs.flatMap((p) =>
          this.sinks(uid, p.attrs.Name ?? '').map((s) => `${s} := ${instance}.${iecName(p.attrs.Name ?? '')};`),
        ),
      ]
    }
    // An FC gives its outputs in the call with "=>".
    const after: string[] = []
    for (const p of outputs) {
      const [first, ...rest] = this.sinks(uid, p.attrs.Name ?? '')
      if (!first) continue
      args.push(`${iecName(p.attrs.Name ?? '')} => ${first}`)
      after.push(...rest.map((s) => `${s} := ${first};`))
    }
    const call = `${iecName(info.attrs.Name ?? '')}(${args.join(', ')})`
    const ret = params.find((p) => p.attrs.Section === 'Return')
    const [target, ...more] = ret ? this.sinks(uid, ret.attrs.Name ?? '') : []
    return [target ? `${target} := ${call};` : `${call};`, ...more.map((s) => `${s} := ${target};`), ...after]
  }
}

/** The ST body of a network in one language. */
function networkBody(source: XNode | undefined, language: string, index: number, ctx: BlockContext): string {
  const lang = language.replace(/^F_/, '').toUpperCase()
  if (lang === 'SCL') {
    const st = kid(source, 'StructuredText')
    if (!st) return notConverted('SCL network without StructuredText', index, ctx)
    return sclToIec(sclTokens(st, index, ctx))
  }
  if (/^(LAD|FBD)(_IEC)?$/.test(lang)) {
    const flg = kid(source, 'FlgNet')
    if (!flg) return notConverted(`${language} network without FlgNet`, index, ctx)
    return new FlgNetConverter(flg, index, ctx).convert()
  }
  return notConverted(`${language || 'unknown'} network`, index, ctx)
}

const POU_KEYWORDS: Record<BlockKind, [string, string]> = {
  FC: ['FUNCTION', 'function'],
  FB: ['FUNCTION_BLOCK', 'function-block'],
  OB: ['PROGRAM', 'program'],
}

/** Reads one FC, FB, or OB. Gives null and a warning when the ST does not parse. */
function readBlock(block: XNode, kind: BlockKind, warnings: Set<string>): PLCPou | null {
  const attributes = kid(block, 'AttributeList')
  const objects = kid(block, 'ObjectList')
  const rawName = textOf(kid(attributes, 'Name')).trim()
  const name = iecName(rawName)
  if (name !== rawName) warnings.add(`${rawName}: the block gets the name "${name}".`)
  const ctx: BlockContext = {
    block: rawName,
    warnings,
    globals: new Set(),
    instanceKinds: new Map(),
    ...(kind === 'FC' ? { functionName: name } : {}),
  }
  const sections = kid(kid(attributes, 'Interface'), 'Sections')

  // The bodies come first: they give the kinds of the IEC_TIMER and IEC_COUNTER instances.
  const body = kids(objects, 'SW.Blocks.CompileUnit')
    .map((unit, i) => networkText(unit, i + 1, ctx))
    .join('\n\n')

  let header = `${POU_KEYWORDS[kind][0]} ${name}`
  if (kind === 'FC') {
    const ret = kids(sections, 'Section').find((s) => s.attrs.Name === 'Return')
    const datatype = kid(ret, 'Member')?.attrs.Datatype ?? 'Void'
    let type = datatype.toLowerCase() === 'void' ? null : iecType(datatype)
    if (datatype.toLowerCase() === 'void') {
      warnings.add(`${rawName}: the FC returns Void. IOloom needs a return type, so the FUNCTION returns BOOL.`)
    } else if (!type) {
      warnings.add(`${rawName}: the return type "${datatype}" is not known. The FUNCTION returns BOOL.`)
    }
    type ??= 'BOOL'
    header += ` : ${type}`
  }
  if (ctx.globals.size > 0) {
    warnings.add(
      `${rawName}: declare these global tags in the project: ${[...ctx.globals].sort((a, b) => a.localeCompare(b)).join(', ')}.`,
    )
  }

  const title = multilingual(objects, 'Title')
  const comment = multilingual(objects, 'Comment')
  const documentation = [title, comment].filter(Boolean).join('\n')
  const text = [
    ...(documentation ? [stComment(documentation)] : []),
    header,
    varBlocks(sections, kind, ctx),
    body,
    `END_${POU_KEYWORDS[kind][0]}`,
    '',
  ]
    .filter((part) => part !== '')
    .join('\n')
  try {
    const pou = parseTextualPouFromString(`${text}\n`, 'st', POU_KEYWORDS[kind][1])
    // The same shape as elementsFromFile gives for an ST file.
    const { variablesText: _text, ...rest } = pou as PLCPou & { variablesText?: string }
    return rest
  } catch (error) {
    warnings.add(`${rawName}: the block is left out. ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

/** Reads one PlcStruct (UDT) as a STRUCT data type. */
function readStruct(type: XNode, warnings: Set<string>): PLCDataType | null {
  const attributes = kid(type, 'AttributeList')
  const rawName = textOf(kid(attributes, 'Name')).trim()
  const name = iecName(rawName)
  const ctx: BlockContext = { block: rawName, warnings, globals: new Set(), instanceKinds: new Map() }
  const sections = kids(kid(kid(attributes, 'Interface'), 'Sections'), 'Section')
  const lines = sections.flatMap((s) => memberLines(s, ctx))
  if (lines.length === 0) {
    warnings.add(`${rawName}: the UDT has no member that IOloom can read. It is left out.`)
    return null
  }
  const result = parseDataTypeFromText(`TYPE ${name} :\nSTRUCT\n${lines.join('\n')}\nEND_STRUCT;\nEND_TYPE\n`)
  if (!result.dataType) {
    warnings.add(`${rawName}: the UDT is left out. ${result.error ?? ''}`.trim())
    return null
  }
  return result.dataType
}

/** Removes a byte order mark and the leading XML declaration and comments. */
const head = (content: string): string =>
  content
    .slice(0, 4096)
    .replace(/^\uFEFF/, '')
    .replace(/^\s*<\?xml[^>]*\?>/, '')
    .replace(/^(\s*<!--[\s\S]*?-->)*/, '')

/**
 * True when the content is a SimaticML file: the root is <Document> and an <Engineering version>
 * element follows. A PLCopen XML file has the root <project>, so it never matches.
 */
export function isSimaticMl(content: string): boolean {
  const start = head(content)
  return /^\s*<Document[\s>]/.test(start) && /<Engineering\s+version\s*=\s*["']/.test(start)
}

/** Reads the blocks and the UDTs of a SimaticML file. */
export function simaticMlToElements(content: string): SimaticMlElements {
  if (!isSimaticMl(content))
    throw new Error('The file is not a SimaticML file: it has no <Document> with <Engineering>.')
  const root = toNodes(parser.parse(content.replace(/^\uFEFF/, ''))).find((n) => n.name === 'Document')
  if (!root) throw new Error('The file has no <Document> element.')
  const warnings = new Set<string>()
  const pous: PLCPou[] = []
  const dataTypes: PLCDataType[] = []
  for (const element of kids(root)) {
    const kind = /^SW\.Blocks\.(FC|FB|OB)$/.exec(element.name)?.[1] as BlockKind | undefined
    const name = textOf(kid(kid(element, 'AttributeList'), 'Name')).trim() || element.name
    if (kind) {
      const pou = readBlock(element, kind, warnings)
      if (pou) pous.push(pou)
    } else if (element.name === 'SW.Types.PlcStruct') {
      const dataType = readStruct(element, warnings)
      if (dataType) dataTypes.push(dataType)
    } else if (element.name === 'SW.Blocks.GlobalDB') {
      warnings.add(`${name}: IOloom does not import a global data block. Declare its data as global variables.`)
    } else if (element.name !== 'Engineering' && element.name !== 'DocumentInfo') {
      warnings.add(`${name}: the object ${element.name} is not imported.`)
    }
  }
  return { pous, dataTypes, warnings: [...warnings] }
}
