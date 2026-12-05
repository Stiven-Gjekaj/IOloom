// A small ladder builder with the node and edge shapes of the editor, for the truth table tests.
import type { LogicEdge, LogicNetwork, LogicNode } from '../../truth-table'

let next = 0
const id = (prefix: string) => `${prefix}_${next++}`

type Piece = { nodes: LogicNode[]; edges: LogicEdge[]; entry: string; exit: string }

const contact = (name: string): Piece => {
  const nodeId = id('CONTACT')
  const negated = name.startsWith('/')
  const node = {
    id: nodeId,
    type: 'contact',
    data: { variant: negated ? 'negated' : 'default', variable: { name: negated ? name.slice(1) : name } },
  }
  return { nodes: [node], edges: [], entry: nodeId, exit: nodeId }
}

const series = (pieces: Piece[]): Piece => {
  const edges = pieces.flatMap((piece) => piece.edges)
  for (let i = 1; i < pieces.length; i++) {
    edges.push({ source: pieces[i - 1].exit, sourceHandle: 'output', target: pieces[i].entry, targetHandle: 'input' })
  }
  return { nodes: pieces.flatMap((p) => p.nodes), edges, entry: pieces[0].entry, exit: pieces[pieces.length - 1].exit }
}

/** Branches in parallel, as the editor nests them: an open node, the first branch, the rest below it. */
const parallel = (branches: Piece[]): Piece => {
  if (branches.length === 1) return branches[0]
  const open = { id: id('PARALLEL_OPEN'), type: 'parallel', data: { type: 'open', variable: { name: '' } } }
  const close = { id: id('PARALLEL_CLOSE'), type: 'parallel', data: { type: 'close', variable: { name: '' } } }
  const first = branches[0]
  const rest = parallel(branches.slice(1))
  return {
    nodes: [open, close, ...first.nodes, ...rest.nodes],
    edges: [
      ...first.edges,
      ...rest.edges,
      { source: open.id, sourceHandle: 'output-right', target: first.entry, targetHandle: 'input' },
      { source: first.exit, sourceHandle: 'output', target: close.id, targetHandle: 'input' },
      { source: open.id, sourceHandle: 'output-down', target: rest.entry, targetHandle: 'input' },
      { source: rest.exit, sourceHandle: 'output', target: close.id, targetHandle: 'input-down' },
    ],
    entry: open.id,
    exit: close.id,
  }
}

/** A rung: left rail, the logic, a coil, right rail. Each product is a list of contacts ("/S1" is negated). */
export const rung = (coil: string, products: string[][], coilVariant = 'default'): LogicNetwork => {
  const left = { id: id('left-rail'), type: 'powerRail', data: { variant: 'left', variable: { name: '' } } }
  const right = { id: id('right-rail'), type: 'powerRail', data: { variant: 'right', variable: { name: '' } } }
  const coilNode = { id: id('COIL'), type: 'coil', data: { variant: coilVariant, variable: { name: coil } } }
  const logic = parallel(products.map((product) => series(product.map(contact))))
  return {
    nodes: [left, ...logic.nodes, coilNode, right],
    edges: [
      { source: left.id, sourceHandle: 'left-rail', target: logic.entry, targetHandle: 'input' },
      ...logic.edges,
      { source: logic.exit, sourceHandle: 'output', target: coilNode.id, targetHandle: 'input' },
      { source: coilNode.id, sourceHandle: 'output', target: right.id, targetHandle: 'right-rail' },
    ],
  }
}

export const bools = (...names: string[]) => new Map(names.map((name) => [name.toLowerCase(), 'BOOL']))
