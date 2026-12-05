import {
  buildLogic,
  differingRows,
  expectedFromOnRows,
  type Logic,
  type LogicEdge,
  type LogicNetwork,
  type LogicNode,
  rowInputs,
  truthTable,
} from '../truth-table'

/* A small ladder builder with the node and edge shapes of the editor. */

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
const rung = (coil: string, products: string[][], coilVariant = 'default'): LogicNetwork => {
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

const bools = (...names: string[]) => new Map(names.map((name) => [name.toLowerCase(), 'BOOL']))

function logicOf(networks: LogicNetwork[], types: Map<string, string>): Logic {
  const result = buildLogic(networks, types)
  if (!result.ok) throw new Error(`refused: ${result.refusal.code} ${result.refusal.subject}`)
  return result.logic
}

const onRows = (logic: Logic, output: string) =>
  truthTable(logic)
    .rows.map((row, index) => (row.outputs[logic.outputs.indexOf(output)] ? index : -1))
    .filter((index) => index >= 0)

/* Seminar 7, exercise 1: a tunnel with three smoke sensors S1, S2, S3, each 0 when it sees smoke.
   Fan M1 runs when one or three sensors see smoke, fan M2 when two or three see it.
   The seminar gives the table with the row number S3 S2 S1 as bits: M1 = 1 in rows 0, 3, 5, 6,
   and M2 = 1 in rows 0, 1, 2, 4. */
const SEMINAR_7_TABLE = { M1: [0, 3, 5, 6], M2: [0, 1, 2, 4] }

describe('the truth table of seminar 7, exercise 1', () => {
  const types = bools('S1', 'S2', 'S3', 'M1', 'M2')

  it('agrees with the seminar table for the ladder program of the class', () => {
    const program = [
      rung('M1', [
        ['/S1', '/S2', '/S3'],
        ['S1', 'S2', '/S3'],
        ['S1', '/S2', 'S3'],
        ['/S1', 'S2', 'S3'],
      ]),
      rung('M2', [
        ['/S1', '/S2'],
        ['/S1', '/S3'],
        ['/S2', '/S3'],
      ]),
    ]
    const logic = logicOf(program, types)
    expect(logic.inputs).toEqual(['S1', 'S2', 'S3'])
    expect(logic.outputs).toEqual(['M1', 'M2'])
    expect(onRows(logic, 'M1')).toEqual(SEMINAR_7_TABLE.M1)
    expect(onRows(logic, 'M2')).toEqual(SEMINAR_7_TABLE.M2)

    const table = truthTable(logic)
    expect(differingRows(table, expectedFromOnRows(table, SEMINAR_7_TABLE))).toEqual([])
  })

  it('shows the rows that differ when the program has a fault', () => {
    // The student forgot the branch /S1 S2 S3 of M1: row 6 (S3 = 1, S2 = 1, S1 = 0) is wrong.
    const program = [
      rung('M1', [
        ['/S1', '/S2', '/S3'],
        ['S1', 'S2', '/S3'],
        ['S1', '/S2', 'S3'],
      ]),
      rung('M2', [
        ['/S1', '/S2'],
        ['/S1', '/S3'],
        ['/S2', '/S3'],
      ]),
    ]
    const table = truthTable(logicOf(program, types))
    expect(differingRows(table, expectedFromOnRows(table, SEMINAR_7_TABLE))).toEqual([6])
  })

  it('agrees with the seminar table for an FBD network with NOT and XOR blocks', () => {
    const inVar = (nodeId: string, name: string): LogicNode => ({
      id: nodeId,
      type: 'input-variable',
      data: { variant: 'input-variable', variable: { name } },
    })
    const outVar = (nodeId: string, name: string): LogicNode => ({
      id: nodeId,
      type: 'output-variable',
      data: { variant: 'output-variable', variable: { name } },
    })
    const block = (nodeId: string, name: string, inputs: string[]): LogicNode => ({
      id: nodeId,
      type: 'block',
      data: {
        variant: {
          name,
          type: 'function',
          variables: [...inputs.map((pin) => ({ name: pin, class: 'input' })), { name: 'OUT', class: 'output' }],
        },
        variable: { name: '' },
      },
    })
    const wire = (source: string, target: string, targetHandle: string, sourceHandle = 'OUT'): LogicEdge => ({
      source,
      target,
      sourceHandle,
      targetHandle,
    })
    // M1 := NOT S1 XOR NOT S2 XOR NOT S3. M2 := (NOT S1 AND NOT S2) OR (NOT S1 AND NOT S3) OR (NOT S2 AND NOT S3).
    const network: LogicNetwork = {
      nodes: [
        inVar('s1', 'S1'),
        inVar('s2', 'S2'),
        inVar('s3', 'S3'),
        block('n1', 'NOT', ['IN']),
        block('n2', 'NOT', ['IN']),
        block('n3', 'NOT', ['IN']),
        block('x', 'XOR', ['IN1', 'IN2', 'IN3']),
        block('a12', 'AND', ['IN1', 'IN2']),
        block('a13', 'AND', ['IN1', 'IN2']),
        block('a23', 'AND', ['IN1', 'IN2']),
        block('o', 'OR', ['IN1', 'IN2', 'IN3']),
        outVar('m1', 'M1'),
        outVar('m2', 'M2'),
      ],
      edges: [
        wire('s1', 'n1', 'IN', ''),
        wire('s2', 'n2', 'IN', ''),
        wire('s3', 'n3', 'IN', ''),
        wire('n1', 'x', 'IN1'),
        wire('n2', 'x', 'IN2'),
        wire('n3', 'x', 'IN3'),
        wire('x', 'm1', ''),
        wire('n1', 'a12', 'IN1'),
        wire('n2', 'a12', 'IN2'),
        wire('n1', 'a13', 'IN1'),
        wire('n3', 'a13', 'IN2'),
        wire('n2', 'a23', 'IN1'),
        wire('n3', 'a23', 'IN2'),
        wire('a12', 'o', 'IN1'),
        wire('a13', 'o', 'IN2'),
        wire('a23', 'o', 'IN3'),
        wire('o', 'm2', ''),
      ],
    }
    const table = truthTable(logicOf([network], types))
    expect(differingRows(table, expectedFromOnRows(table, SEMINAR_7_TABLE))).toEqual([])
  })
})

describe('buildLogic', () => {
  it('lets a later rung read an internal relay that an earlier rung writes (seminar 6, exercise 4)', () => {
    const logic = logicOf(
      [rung('Relay', [['/S1'], ['/S2'], ['/S3'], ['S4']]), rung('V', [['/Relay']]), rung('P', [['Relay']])],
      bools('S1', 'S2', 'S3', 'S4', 'Relay', 'V', 'P'),
    )
    expect(logic.inputs).toEqual(['S1', 'S2', 'S3', 'S4'])
    expect(logic.outputs).toEqual(['Relay', 'V', 'P'])
    // All three sensors TRUE and S4 FALSE: the relay is off, the valve V is open.
    expect(logic.evaluate([true, true, true, false])).toEqual([false, true, false])
    expect(logic.evaluate([false, true, true, false])).toEqual([true, false, true])
  })

  it('orders the inputs naturally, so S10 comes after S9', () => {
    const logic = logicOf([rung('Q', [['S10', 'S9', 'S1']])], bools('S1', 'S9', 'S10', 'Q'))
    expect(logic.inputs).toEqual(['S1', 'S9', 'S10'])
  })

  it('takes direct BOOL addresses without a declaration', () => {
    const logic = logicOf([rung('%QX0.0', [['%IX0.0', '%IX0.1']])], new Map())
    expect(logic.inputs).toEqual(['%IX0.0', '%IX0.1'])
    expect(logic.evaluate([true, true])).toEqual([true])
  })

  it('refuses a self-holding contact, because the coil keeps a state', () => {
    const result = buildLogic([rung('Run', [['Start'], ['Run']])], bools('Start', 'Run'))
    expect(result).toEqual({ ok: false, refusal: { code: 'memory', subject: 'Run' } })
  })

  it('refuses a set coil', () => {
    const result = buildLogic([rung('Q', [['S1']], 'set')], bools('S1', 'Q'))
    expect(result).toEqual({ ok: false, refusal: { code: 'memory', subject: 'Q' } })
  })

  it('refuses a variable that is not BOOL', () => {
    const result = buildLogic([rung('Q', [['Count']])], new Map([...bools('Q'), ['count', 'INT']]))
    expect(result).toEqual({ ok: false, refusal: { code: 'notBool', subject: 'Count' } })
  })

  it('refuses a timer block', () => {
    const timer: LogicNetwork = {
      nodes: [{ id: 't', type: 'block', data: { variant: { name: 'TON', type: 'function-block' } } }],
      edges: [],
    }
    expect(buildLogic([timer], new Map())).toEqual({ ok: false, refusal: { code: 'block', subject: 'TON' } })
  })

  it('refuses more inputs than a table can show', () => {
    const names = Array.from({ length: 9 }, (_, i) => `S${i + 1}`)
    const result = buildLogic([rung('Q', [names])], bools(...names, 'Q'))
    expect(result).toEqual({ ok: false, refusal: { code: 'tooManyInputs', subject: '9' } })
  })
})

describe('rowInputs', () => {
  it('makes the first input the lowest bit of the row number', () => {
    expect(rowInputs(6, 3)).toEqual([false, true, true])
    expect(rowInputs(1, 3)).toEqual([true, false, false])
  })
})

describe('differingRows', () => {
  it('ignores a cell that the student left empty', () => {
    const logic = logicOf([rung('Q', [['A']])], bools('A', 'Q'))
    const table = truthTable(logic)
    expect(differingRows(table, [[null], [false]])).toEqual([1])
  })
})
