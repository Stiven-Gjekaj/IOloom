// The parts of a PLC program that the signals use: the global variables, the POUs with their
// VAR_EXTERNAL declarations, and the ladder and FBD diagrams. The types hold only the fields that
// IOloom reads, so this file has no dependency on the upstream editor. A seam gives the upstream
// objects, and the functions keep all other fields as they are.
// This file has no dependency on Node, Electron, or React.
import { renameInText, usesOf } from './st-lexer'

export interface ProgramVariable {
  name: string
  class?: string
  type: { definition: string; value: string }
  location: string
  documentation: string
}

export interface ProgramPou {
  name: string
  interface?: { variables: ProgramVariable[] }
  body: { language: string; value: unknown }
}

export interface FlowNode {
  id: string
  type?: string
  data: Record<string, unknown>
}

export interface LadderFlow {
  name: string
  rungs: { id: string; nodes: FlowNode[] }[]
}

export interface FbdFlow {
  name: string
  rung: { nodes: FlowNode[] }
}

export interface Program {
  globals: ProgramVariable[]
  pous: ProgramPou[]
  ladderFlows: LadderFlow[]
  fbdFlows: FbdFlow[]
}

const same = (a: string | undefined, b: string): boolean => a !== undefined && a.toLowerCase() === b.toLowerCase()

/** The global variable with a name, if there is one. IEC names ignore the case. */
export const globalNamed = (p: Program, name: string): ProgramVariable | undefined =>
  p.globals.find((v) => same(v.name, name))

/** True when a POU declares a global variable as VAR_EXTERNAL. Only such a POU can use it. */
export const pouSeesGlobal = (pou: ProgramPou, name: string): boolean =>
  (pou.interface?.variables ?? []).some((v) => v.class === 'external' && same(v.name, name))

const TEXT_LANGUAGES = new Set(['st', 'il'])

type NodeVariable = { name?: string }

// The variable names in the data of one diagram node: the node variable and the variables on the
// pins of a block. The function gives a new data object for each change, or the same object.
function renameInNode(data: Record<string, unknown>, oldName: string, newName: string): Record<string, unknown> {
  let next = data
  const variable = data.variable as NodeVariable | undefined
  if (variable && same(variable.name, oldName)) next = { ...next, variable: { ...variable, name: newName } }
  const pins = data.connectedVariables as { variable?: NodeVariable }[] | undefined
  if (Array.isArray(pins) && pins.some((c) => same(c.variable?.name, oldName))) {
    next = {
      ...next,
      connectedVariables: pins.map((c) =>
        c.variable && same(c.variable.name, oldName) ? { ...c, variable: { ...c.variable, name: newName } } : c,
      ),
    }
  }
  return next
}

function renameInNodes(nodes: FlowNode[], oldName: string, newName: string): FlowNode[] {
  let changed = false
  const out = nodes.map((n) => {
    const data = renameInNode(n.data, oldName, newName)
    if (data === n.data) return n
    changed = true
    return { ...n, data }
  })
  return changed ? out : nodes
}

/** What a rename changed. The names of the POUs let the seam mark them as changed. */
export interface RenameResult<P extends Program> {
  program: P
  pous: string[]
  globalRenamed: boolean
}

/**
 * Renames a global variable and each use of it. A POU uses a global variable when it declares it
 * as VAR_EXTERNAL. In such a POU the function renames the declaration, the identifiers in ST and IL
 * text (with the lexer, so comments, strings, and members stay), and the variables of the ladder
 * and FBD nodes. A POU with a local variable of the same name does not change.
 */
export function renameGlobal<P extends Program>(p: P, oldName: string, newName: string): RenameResult<P> {
  if (oldName === newName) return { program: p, pous: [], globalRenamed: false }
  let globalRenamed = false
  const globals = p.globals.map((v) => {
    if (!same(v.name, oldName)) return v
    globalRenamed = true
    return { ...v, name: newName }
  })
  const touched: string[] = []
  const pous = p.pous.map((pou) => {
    if (!pouSeesGlobal(pou, oldName)) return pou
    touched.push(pou.name)
    const variables = (pou.interface?.variables ?? []).map((v) =>
      v.class === 'external' && same(v.name, oldName) ? { ...v, name: newName } : v,
    )
    let body = pou.body
    if (TEXT_LANGUAGES.has(pou.body.language) && typeof pou.body.value === 'string') {
      const r = renameInText(pou.body.value, oldName, newName)
      if (r.count > 0) body = { ...pou.body, value: r.text }
    }
    return { ...pou, interface: { ...pou.interface, variables }, body }
  })
  const seen = new Set(touched)
  const ladderFlows = p.ladderFlows.map((f) => {
    if (!seen.has(f.name)) return f
    let changed = false
    const rungs = f.rungs.map((r) => {
      const nodes = renameInNodes(r.nodes, oldName, newName)
      if (nodes === r.nodes) return r
      changed = true
      return { ...r, nodes }
    })
    return changed ? { ...f, rungs } : f
  })
  const fbdFlows = p.fbdFlows.map((f) => {
    if (!seen.has(f.name)) return f
    const nodes = renameInNodes(f.rung.nodes, oldName, newName)
    return nodes === f.rung.nodes ? f : { ...f, rung: { ...f.rung, nodes } }
  })
  return { program: { ...p, globals, pous, ladderFlows, fbdFlows }, pous: touched, globalRenamed }
}

/** The kind of a use of a variable in a diagram. */
export type UseKind = 'contact' | 'coil' | 'block' | 'variable'

/** One use of a variable in the program. */
export type Use =
  | {
      pou: string
      language: 'ld'
      /** The rung number, from 1. */
      rung: number
      rungId: string
      nodeId: string
      kind: UseKind
      /** The contact or coil kind, for example "negated". */
      variant?: string
    }
  | { pou: string; language: 'fbd'; nodeId: string; kind: UseKind }
  | { pou: string; language: 'st' | 'il'; line: number; column: number }

const nodeKind = (type: string | undefined): UseKind =>
  type === 'contact' ? 'contact' : type === 'coil' ? 'coil' : type === 'block' ? 'block' : 'variable'

const nodeUses = (data: Record<string, unknown>, name: string): boolean =>
  same((data.variable as NodeVariable | undefined)?.name, name) ||
  ((data.connectedVariables as { variable?: NodeVariable }[] | undefined) ?? []).some((c) =>
    same(c.variable?.name, name),
  )

/** Gives each use of a global variable in the POUs that declare it as VAR_EXTERNAL, in POU order. */
export function usesOfGlobal(p: Program, name: string): Use[] {
  const out: Use[] = []
  for (const pou of p.pous) {
    if (!pouSeesGlobal(pou, name)) continue
    const language = pou.body.language
    if (language === 'ld') {
      const flow = p.ladderFlows.find((f) => f.name === pou.name)
      flow?.rungs.forEach((r, i) => {
        for (const n of r.nodes) {
          if (!nodeUses(n.data, name)) continue
          const variant = typeof n.data.variant === 'string' ? n.data.variant : undefined
          out.push({
            pou: pou.name,
            language: 'ld',
            rung: i + 1,
            rungId: r.id,
            nodeId: n.id,
            kind: nodeKind(n.type),
            ...(variant && (n.type === 'contact' || n.type === 'coil') ? { variant } : {}),
          })
        }
      })
    } else if (language === 'fbd') {
      const flow = p.fbdFlows.find((f) => f.name === pou.name)
      for (const n of flow?.rung.nodes ?? []) {
        if (nodeUses(n.data, name)) out.push({ pou: pou.name, language: 'fbd', nodeId: n.id, kind: nodeKind(n.type) })
      }
    } else if ((language === 'st' || language === 'il') && typeof pou.body.value === 'string') {
      for (const u of usesOf(pou.body.value, name))
        out.push({ pou: pou.name, language, line: u.line, column: u.column })
    }
  }
  return out
}

/** A short text for a use, for example "main, rung 3" or "main, line 12". */
export function labelOfUse(u: Use): string {
  if (u.language === 'ld') return `${u.pou}, rung ${u.rung}`
  if (u.language === 'fbd') return `${u.pou}, FBD`
  return `${u.pou}, line ${u.line}`
}

/** A change of a name, from the old name to the new name. */
export interface NameChange {
  from: string
  to: string
}

/**
 * Gives the renames between two lists of global variables. A rename is a variable at the same
 * place in the list with a new name and the same type. A list with a different length has no
 * rename: the user added or deleted a variable.
 */
export function globalRenames(before: ProgramVariable[], after: ProgramVariable[]): NameChange[] {
  if (before === after || before.length !== after.length) return []
  const out: NameChange[] = []
  before.forEach((b, i) => {
    const a = after[i]
    if (a.name !== b.name && a.type.value.toLowerCase() === b.type.value.toLowerCase())
      out.push({ from: b.name, to: a.name })
  })
  return out
}
