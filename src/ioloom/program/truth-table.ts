// The truth table of a ladder diagram or an FBD network that has only BOOL logic (roadmap P14).
// The model reads the diagram as the editor keeps it (nodes and edges) and follows the power flow:
// a contact passes the power when its variable is TRUE, a branch passes the OR of its inputs, and a
// coil writes the power to its variable. In FBD, the blocks AND, OR, XOR and NOT give their logic.
// The model refuses a diagram that keeps a state from one scan to the next (set and reset coils,
// edge contacts, timers, counters, a self-holding contact), because a truth table cannot show it.
// This file has no dependency on the upstream editor, Node, Electron, or React.

export interface LogicNode {
  id: string
  type?: string
  data: Record<string, unknown>
}

export interface LogicEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

/** One ladder rung, or one FBD network. */
export interface LogicNetwork {
  nodes: LogicNode[]
  edges: LogicEdge[]
}

/** Why the model gives no table. `subject` is the variable, the block, or the number that causes it. */
export type LogicRefusal =
  | { code: 'notBool'; subject: string }
  | { code: 'memory'; subject: string }
  | { code: 'edge'; subject: string }
  | { code: 'block'; subject: string }
  | { code: 'loop'; subject: string }
  | { code: 'tooManyInputs'; subject: string }
  | { code: 'noOutputs'; subject: string }

export interface Logic {
  /** The variables that the diagram reads and does not write, in natural order (S1, S2, ... S10). */
  inputs: string[]
  /** The variables that the diagram writes, in the order of the diagram. */
  outputs: string[]
  /** The outputs for the inputs, in the order of `inputs` and `outputs`. */
  evaluate(inputs: readonly boolean[]): boolean[]
}

export type LogicResult = { ok: true; logic: Logic } | { ok: false; refusal: LogicRefusal }

/** The most inputs that a table can have: 2^8 = 256 rows. */
export const MAX_INPUTS = 8

const BOOL_BLOCKS = new Set(['AND', 'OR', 'XOR', 'NOT'])
const BOOL_ADDRESS = /^%[IQM]X\d+(\.\d+)*$/i

type Env = Map<string, boolean>

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function variableName(data: Record<string, unknown>): string {
  const variable = data['variable']
  const name = isObject(variable) ? variable['name'] : undefined
  return typeof name === 'string' ? name.trim() : ''
}

function literal(name: string): boolean | undefined {
  const upper = name.toUpperCase()
  if (upper === 'TRUE' || upper === '1' || upper === 'BOOL#TRUE' || upper === 'BOOL#1') return true
  if (upper === 'FALSE' || upper === '0' || upper === 'BOOL#FALSE' || upper === 'BOOL#0') return false
  return undefined
}

function blockName(data: Record<string, unknown>): string {
  const variant = data['variant']
  const name = isObject(variant) ? variant['name'] : undefined
  return typeof name === 'string' ? name.toUpperCase() : ''
}

function nodeKind(node: LogicNode): string {
  return node.type ?? ''
}

class Refused extends Error {
  constructor(readonly refusal: LogicRefusal) {
    super(refusal.code)
  }
}

/** The reads and writes of one network, and a function that gives the written values. */
interface CompiledNetwork {
  reads: string[]
  writes: string[]
  run(env: Env): Map<string, boolean>
}

function compileNetwork(network: LogicNetwork): CompiledNetwork {
  const byId = new Map(network.nodes.map((node) => [node.id, node]))
  const incoming = new Map<string, LogicEdge[]>()
  for (const edge of network.edges) {
    const list = incoming.get(edge.target) ?? []
    list.push(edge)
    incoming.set(edge.target, list)
  }
  const connectors = new Map<string, LogicNode>()
  for (const node of network.nodes) {
    if (nodeKind(node) === 'connector') connectors.set(variableName(node.data), node)
  }

  const reads: string[] = []
  const writes: string[] = []
  const sinks: Array<{ node: LogicNode; name: string; negated: boolean }> = []

  for (const node of network.nodes) {
    const kind = nodeKind(node)
    const name = variableName(node.data)
    if (kind === 'contact') {
      const variant = node.data['variant']
      if (variant !== 'default' && variant !== 'negated') throw new Refused({ code: 'edge', subject: name })
      if (literal(name) === undefined) reads.push(name)
    } else if (kind === 'coil') {
      const variant = node.data['variant']
      if (variant === 'set' || variant === 'reset') throw new Refused({ code: 'memory', subject: name })
      if (variant !== 'default' && variant !== 'negated') throw new Refused({ code: 'edge', subject: name })
      sinks.push({ node, name, negated: variant === 'negated' })
      writes.push(name)
    } else if (kind === 'input-variable') {
      if (literal(name) === undefined) reads.push(name)
    } else if (kind === 'output-variable' || kind === 'inout-variable') {
      sinks.push({ node, name, negated: false })
      writes.push(name)
      if (kind === 'inout-variable') reads.push(name)
    } else if (kind === 'block') {
      const type = blockName(node.data)
      if (!BOOL_BLOCKS.has(type)) throw new Refused({ code: 'block', subject: type || node.id })
    }
  }

  const run = (env: Env): Map<string, boolean> => {
    const memo = new Map<string, boolean>()
    const visiting = new Set<string>()

    const read = (name: string): boolean => {
      const fixed = literal(name)
      if (fixed !== undefined) return fixed
      return env.get(name) ?? false
    }

    // The power or value at the input handle `handle` of node `id`: the OR of each source.
    const inputOf = (id: string, handle?: string): boolean => {
      const edges = (incoming.get(id) ?? []).filter((edge) => handle === undefined || edge.targetHandle === handle)
      return edges.some((edge) => outputOf(edge.source, edge.sourceHandle ?? undefined))
    }

    const blockInputs = (node: LogicNode): boolean[] => {
      const variant = node.data['variant']
      const variables = isObject(variant) && Array.isArray(variant['variables']) ? variant['variables'] : []
      const pins = variables
        .filter((v): v is Record<string, unknown> => isObject(v) && v['class'] === 'input')
        .map((v) => String(v['name']))
      // An extensible block can have more pins than its declaration, so read each connected handle too.
      const connected = (incoming.get(node.id) ?? []).map((edge) => edge.targetHandle ?? '')
      const handles = [...new Set([...pins, ...connected])].filter((handle) => handle !== '' && handle !== 'EN')
      return handles.map((handle) => inputOf(node.id, handle))
    }

    const outputOf = (id: string, handle?: string): boolean => {
      const key = `${id}|${handle ?? ''}`
      const known = memo.get(key)
      if (known !== undefined) return known
      if (visiting.has(key)) throw new Refused({ code: 'loop', subject: variableName(byId.get(id)?.data ?? {}) || id })
      visiting.add(key)
      const node = byId.get(id)
      let value = false
      if (node) {
        const kind = nodeKind(node)
        const name = variableName(node.data)
        if (kind === 'powerRail') {
          value = node.data['variant'] === 'left'
        } else if (kind === 'contact') {
          const closed = node.data['variant'] === 'negated' ? !read(name) : read(name)
          value = inputOf(id) && closed
        } else if (kind === 'coil' || kind === 'parallel') {
          value = inputOf(id)
        } else if (kind === 'input-variable' || kind === 'inout-variable') {
          value = read(name)
        } else if (kind === 'continuation') {
          const connector = connectors.get(name)
          value = connector ? inputOf(connector.id) : false
        } else if (kind === 'block') {
          if (handle === 'ENO') {
            const enEdges = (incoming.get(id) ?? []).filter((edge) => edge.targetHandle === 'EN')
            value = enEdges.length === 0 || inputOf(id, 'EN')
          } else {
            const inputs = blockInputs(node)
            const type = blockName(node.data)
            if (type === 'AND') value = inputs.length > 0 && inputs.every(Boolean)
            else if (type === 'OR') value = inputs.some(Boolean)
            else if (type === 'XOR') value = inputs.filter(Boolean).length % 2 === 1
            else if (type === 'NOT') value = !(inputs[0] ?? false)
          }
        }
      }
      visiting.delete(key)
      memo.set(key, value)
      return value
    }

    const written = new Map<string, boolean>()
    for (const sink of sinks) {
      const power = inputOf(sink.node.id)
      written.set(sink.name, sink.negated ? !power : power)
    }
    return written
  }

  return { reads, writes, run }
}

function naturalOrder(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

function isBool(name: string, types: ReadonlyMap<string, string>): boolean {
  if (BOOL_ADDRESS.test(name)) return true
  return (types.get(name.toLowerCase()) ?? '').toUpperCase() === 'BOOL'
}

/**
 * The logic of the networks, run one after the other as one scan. `types` gives the type of each
 * variable (local and global), with the name in lower case.
 */
export function buildLogic(networks: readonly LogicNetwork[], types: ReadonlyMap<string, string>): LogicResult {
  try {
    const compiled = networks.map(compileNetwork)
    const written = new Set<string>()
    const inputs = new Set<string>()
    const outputs: string[] = []
    for (const network of compiled) {
      for (const name of [...network.reads, ...network.writes]) {
        if (name === '') continue
        if (!isBool(name, types)) throw new Refused({ code: 'notBool', subject: name })
      }
      // A variable that a network reads and writes keeps a state (a self-holding contact).
      for (const name of network.reads) {
        if (network.writes.includes(name)) throw new Refused({ code: 'memory', subject: name })
      }
      for (const name of network.reads) {
        if (written.has(name)) continue
        inputs.add(name)
      }
      for (const name of network.writes) {
        // A later network writes a variable that an earlier one read: the earlier read is the last scan.
        if (inputs.has(name)) throw new Refused({ code: 'memory', subject: name })
        written.add(name)
        if (!outputs.includes(name)) outputs.push(name)
      }
    }
    const inputList = [...inputs].sort(naturalOrder)
    if (outputs.length === 0) return { ok: false, refusal: { code: 'noOutputs', subject: '' } }
    if (inputList.length > MAX_INPUTS) {
      return { ok: false, refusal: { code: 'tooManyInputs', subject: String(inputList.length) } }
    }
    const logic: Logic = {
      inputs: inputList,
      outputs,
      evaluate: (values) => {
        const env: Env = new Map(inputList.map((name, index) => [name, values[index] === true]))
        for (const network of compiled) {
          for (const [name, value] of network.run(env)) env.set(name, value)
        }
        return outputs.map((name) => env.get(name) ?? false)
      },
    }
    return { ok: true, logic }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refusal: error.refusal }
    throw error
  }
}

export interface TruthTable {
  inputs: string[]
  outputs: string[]
  /** One row for each combination. Row r sets input i to bit i of r: the first input is the lowest bit. */
  rows: Array<{ inputs: boolean[]; outputs: boolean[] }>
}

/** The inputs of row `row`: input i is bit i of the row number. */
export function rowInputs(row: number, count: number): boolean[] {
  return Array.from({ length: count }, (_, bit) => ((row >> bit) & 1) === 1)
}

export function truthTable(logic: Logic): TruthTable {
  const count = 1 << logic.inputs.length
  const rows = Array.from({ length: count }, (_, row) => {
    const inputs = rowInputs(row, logic.inputs.length)
    return { inputs, outputs: logic.evaluate(inputs) }
  })
  return { inputs: logic.inputs, outputs: logic.outputs, rows }
}

/**
 * The rows where the program does not agree with the table that the student typed.
 * `expected[row][output]` is the value that the student wants, or null for a cell that is empty.
 */
export function differingRows(table: TruthTable, expected: ReadonlyArray<ReadonlyArray<boolean | null>>): number[] {
  const rows: number[] = []
  table.rows.forEach((row, index) => {
    const wanted = expected[index] ?? []
    const differs = row.outputs.some((value, output) => {
      const cell = wanted[output]
      return cell !== null && cell !== undefined && cell !== value
    })
    if (differs) rows.push(index)
  })
  return rows
}

/**
 * The expected outputs from a list of row numbers for each output, as a seminar gives a table:
 * "M1 = 1 in rows 0, 3, 5, 6". Each other row of that output is 0.
 */
export function expectedFromOnRows(table: TruthTable, onRows: Record<string, readonly number[]>): boolean[][] {
  return table.rows.map((_, row) => table.outputs.map((output) => (onRows[output] ?? []).includes(row)))
}
