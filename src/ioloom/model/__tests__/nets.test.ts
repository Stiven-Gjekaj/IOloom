import { wireNumbers } from '../nets'
import { emptyTitleBlock, type Schematic, type Wire } from '../schematic'

const wire = (id: string, a: string, b: string, wireNumber?: string): Wire => ({
  id,
  from: { placementId: a.split('.')[0], terminalId: a.split('.')[1] },
  to: { placementId: b.split('.')[0], terminalId: b.split('.')[1] },
  bends: [],
  ...(wireNumber ? { wireNumber } : {}),
})
const schematic = (...sheets: Wire[][]): Schematic => ({
  devices: [],
  symbols: {},
  signals: [],
  tanks: [],
  sheets: sheets.map((wires, i) => ({ id: `s${i}`, titleBlock: emptyTitleBlock(), placements: [], wires })),
})

describe('wire numbers', () => {
  it('gives one number to the wires of one net, and counts the nets in order', () => {
    const n = wireNumbers(
      schematic([wire('a', 'p1.t1', 'p2.t1'), wire('b', 'p2.t1', 'p3.t1'), wire('c', 'p1.t2', 'p4.t1')]),
    )
    expect(Object.fromEntries(n)).toEqual({ a: '1', b: '1', c: '2' })
  })

  it('joins two nets that a later wire connects', () => {
    const n = wireNumbers(
      schematic([wire('a', 'p1.t1', 'p2.t1'), wire('b', 'p3.t1', 'p4.t1'), wire('c', 'p2.t1', 'p3.t1')]),
    )
    expect(new Set(n.values())).toEqual(new Set(['1']))
  })

  it('uses the number that the user set for the whole net, and does not give it to another net', () => {
    const n = wireNumbers(
      schematic(
        [wire('a', 'p1.t1', 'p2.t1'), wire('b', 'p2.t1', 'p3.t1', '1'), wire('c', 'p5.t1', 'p6.t1')],
        [wire('d', 'p7.t1', 'p8.t1')],
      ),
    )
    expect(Object.fromEntries(n)).toEqual({ a: '1', b: '1', c: '2', d: '3' })
  })
})
