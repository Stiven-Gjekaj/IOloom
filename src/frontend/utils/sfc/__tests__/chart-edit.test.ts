import { analyzeSfcChart } from '../../../../middleware/shared/utils/sfc/analyze'
import { ChartBuilder, doorChart } from '../../../../middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import { createInitialSfcChart, type SfcChart, type SfcStep } from '../../../../middleware/shared/utils/sfc/schema'
import {
  addElement,
  connect,
  connectionProblem,
  copyItems,
  moveElements,
  neighbour,
  nextStepName,
  pasteItems,
  removeItems,
  SFC_COLUMN,
  SFC_ROW,
  updateElement,
} from '../chart-edit'

const stepNamed = (chart: SfcChart, name: string) =>
  chart.elements.find((e): e is SfcStep => e.type === 'step' && e.name === name)

describe('SFC chart edits', () => {
  it('draws the door chart with "add after the selected element" only', () => {
    let chart = createInitialSfcChart('Door')
    const add = (kind: Parameters<typeof addElement>[1], after: string) => {
      const result = addElement(chart, kind, after)
      chart = result.chart
      return result.id
    }
    const t1 = add('transition', 'step-init')
    chart = updateElement(chart, t1, { condition: 'X0 AND NOT LS1' })
    const hap = add('step', t1)
    chart = updateElement(chart, hap, { name: 'Hap' })
    const t2 = add('transition', hap)
    chart = updateElement(chart, t2, { condition: 'NOT X1 AND T1_Q' })
    const mbyll = add('step', t2)
    chart = updateElement(chart, mbyll, { name: 'Mbyll' })
    const t3 = add('transition', mbyll)
    chart = updateElement(chart, t3, { condition: 'LS2' })
    add('jump', t3)

    const analysis = analyzeSfcChart(chart)
    const name = (id: string) => analysis.steps.find((s) => s.id === id)?.name

    expect(analysis.issues).toEqual([])
    expect(analysis.transitions.map((t) => `${t.from.map(name).join()}>${t.to.map(name).join()}`)).toEqual([
      'Init>Hap',
      'Hap>Mbyll',
      'Mbyll>Init',
    ])
    expect(chart.elements.find((e) => e.id === hap)?.position).toEqual({ x: 200, y: 40 + 2 * SFC_ROW })
  })

  it('places the next branch of a divergence to the right, and links its free outputs in order', () => {
    let chart = createInitialSfcChart('Sel')
    const div = addElement(chart, 'selection-divergence', 'step-init')
    chart = div.chart
    const a = addElement(chart, 'transition', div.id)
    chart = a.chart
    const b = addElement(chart, 'transition', div.id)
    chart = b.chart

    expect(chart.links.filter((l) => l.source === div.id).map((l) => [l.sourceHandle, l.target])).toEqual([
      ['out-0', a.id],
      ['out-1', b.id],
    ])
    const position = (id: string) => chart.elements.find((e) => e.id === id)?.position
    expect(position(b.id)!.x - position(a.id)!.x).toBe(SFC_COLUMN)
  })

  it('refuses a connection that IEC 61131-3 does not permit', () => {
    const chart = doorChart()
    const [init, hap] = chart.elements.filter((e) => e.type === 'step')
    const transition = chart.elements.find((e) => e.type === 'transition')!

    expect(connectionProblem(chart, { source: init.id, sourceHandle: 'out', target: hap.id, targetHandle: 'in' })).toBe(
      'A step cannot come after a step.',
    )
    expect(
      connectionProblem(chart, { source: init.id, sourceHandle: 'out', target: transition.id, targetHandle: 'in' }),
    ).toBe('The output or the input already has a link.')
    expect(connect(chart, { source: init.id, sourceHandle: 'out', target: hap.id, targetHandle: 'in' })).toBe(chart)
  })

  it('renames the jumps with their step, and keeps one initial step', () => {
    const chart = doorChart()
    const init = stepNamed(chart, 'Init')!
    const hap = stepNamed(chart, 'Hap')!

    const renamed = updateElement(chart, init.id, { name: 'Start' })
    expect(renamed.elements.find((e) => e.type === 'jump')).toMatchObject({ target: 'Start' })

    const moved = updateElement(chart, hap.id, { initial: true })
    expect(moved.elements.filter((e) => e.type === 'step' && e.initial).map((e) => e.id)).toEqual([hap.id])
  })

  it('drops the links of the branches that go away', () => {
    const b = new ChartBuilder('Par')
    const t = b.transition('go')
    const div = b.branch('simultaneous-divergence', 3)
    const s = [b.step('A'), b.step('B'), b.step('C')]
    b.link(t, div)
    s.forEach((id, i) => b.link(div, id, `out-${i}`))

    const fewer = updateElement(b.build(), div, { branches: 2 })

    expect(fewer.elements.find((e) => e.id === div)).toMatchObject({ branches: 2 })
    expect(fewer.links.filter((l) => l.source === div).map((l) => l.sourceHandle)).toEqual(['out-0', 'out-1'])
  })

  it('removes an element with its links, and moves elements', () => {
    const chart = doorChart()
    const hap = stepNamed(chart, 'Hap')!

    const without = removeItems(chart, [hap.id])
    expect(without.elements.some((e) => e.id === hap.id)).toBe(false)
    expect(without.links.some((l) => l.source === hap.id || l.target === hap.id)).toBe(false)
    expect(chart.elements.some((e) => e.id === hap.id)).toBe(true)

    const moved = moveElements(chart, new Map([[hap.id, { x: 5, y: 6 }]]))
    expect(stepNamed(moved, 'Hap')?.position).toEqual({ x: 5, y: 6 })
  })

  it('pastes a copy with new ids and new step names, and never as the initial step', () => {
    const chart = doorChart()
    const init = stepNamed(chart, 'Init')!
    const t1 = chart.elements.find((e) => e.type === 'transition')!
    const hap = stepNamed(chart, 'Hap')!

    const clip = copyItems(chart, [init.id, t1.id, hap.id])
    expect(clip.links).toHaveLength(2)

    const { chart: pasted, ids } = pasteItems(chart, clip)
    const copies = pasted.elements.filter((e) => ids.includes(e.id))

    expect(ids).toHaveLength(3)
    expect(ids.some((id) => chart.elements.some((e) => e.id === id))).toBe(false)
    expect(copies.filter((e) => e.type === 'step').map((e) => e.type === 'step' && [e.name, e.initial])).toEqual([
      ['Init1', false],
      ['Hap1', false],
    ])
    expect(pasted.links.filter((l) => ids.includes(l.source) && ids.includes(l.target))).toHaveLength(2)
    expect(nextStepName(pasted)).toBe('Step1')
  })

  it('moves the selection along the links with up and down, and along the row with left and right', () => {
    const b = new ChartBuilder('Keys')
    const s0 = b.step('S0', { initial: true })
    const div = b.branch('selection-divergence')
    const ta = b.transition('a')
    const tb = b.transition('b')
    b.link(s0, div).link(div, ta, 'out-0').link(div, tb, 'out-1')
    const chart = moveElements(
      b.build(),
      new Map([
        [ta, { x: 0, y: 200 }],
        [tb, { x: SFC_COLUMN, y: 200 }],
      ]),
    )

    expect(neighbour(chart, s0, 'down')).toBe(div)
    expect(neighbour(chart, div, 'down')).toBe(ta)
    expect(neighbour(chart, ta, 'up')).toBe(div)
    expect(neighbour(chart, ta, 'right')).toBe(tb)
    expect(neighbour(chart, tb, 'left')).toBe(ta)
    expect(neighbour(chart, tb, 'right')).toBeUndefined()
    expect(neighbour(chart, s0, 'up')).toBeUndefined()
  })
})
