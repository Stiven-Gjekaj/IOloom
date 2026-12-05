import { analyzeSfcChart } from '../analyze'
import { generateSfcSt, sfcElementAtLine } from '../generate-st'
import { ChartBuilder, doorChart } from './fixtures/chart-builder'

const lineOf = (body: string, text: string): number => body.split('\n').findIndex((line) => line.includes(text)) + 1

describe('analyzeSfcChart', () => {
  it('finds the steps before and after each transition of the door chart', () => {
    const chart = doorChart()
    const analysis = analyzeSfcChart(chart)
    const name = (id: string) => analysis.steps.find((step) => step.id === id)?.name

    expect(analysis.issues).toEqual([])
    expect(analysis.transitions.map((t) => [t.from.map(name), t.to.map(name)])).toEqual([
      [['Init'], ['Hap']],
      [['Hap'], ['Mbyll']],
      [['Mbyll'], ['Init']],
    ])
  })

  it('gives branch 0 of a selection divergence the highest priority', () => {
    const b = new ChartBuilder('Sel')
    const s0 = b.step('S0', { initial: true })
    const div = b.branch('selection-divergence', 3)
    const ta = b.transition('a')
    const tb = b.transition('b')
    const tc = b.transition('c')
    const sa = b.step('SA')
    const sb = b.step('SB')
    const sc = b.step('SC')
    b.link(s0, div)
      .link(div, ta, 'out-0')
      .link(div, tb, 'out-1')
      .link(div, tc, 'out-2')
      .link(ta, sa)
      .link(tb, sb)
      .link(tc, sc)

    const analysis = analyzeSfcChart(b.build())

    expect(analysis.issues).toEqual([])
    expect(analysis.transitions.map((t) => t.higherPriority)).toEqual([[], [ta], [ta, tb]])
    expect(analysis.transitions.every((t) => t.from.length === 1)).toBe(true)
  })

  it('needs all steps of a simultaneous convergence before its transition', () => {
    const b = new ChartBuilder('Par')
    const s0 = b.step('S0', { initial: true })
    const t0 = b.transition('go')
    const div = b.branch('simultaneous-divergence')
    const p1 = b.step('P1')
    const p2 = b.step('P2')
    const conv = b.branch('simultaneous-convergence')
    const join = b.transition('TRUE')
    const end = b.step('Done')
    b.chain(s0, t0, div).link(div, p1, 'out-0').link(div, p2, 'out-1')
    b.link(p1, conv, 'out', 'in-0').link(p2, conv, 'out', 'in-1').chain(conv, join, end)

    const analysis = analyzeSfcChart(b.build())

    expect(analysis.issues).toEqual([])
    expect(analysis.transitions[0].to).toEqual([p1, p2])
    expect(analysis.transitions[1].from).toEqual([p1, p2])
  })

  it('names the element of each fault', () => {
    const b = new ChartBuilder('Bad')
    const s0 = b.step('S0', { actions: [{ qualifier: 'L', name: 'Lamp' }] })
    const t0 = b.transition('')
    const dup = b.step('s0')
    const jump = b.jump('Nowhere')
    const lonely = b.transition('x')
    const kept = b.step('_SFC_T1')
    b.chain(s0, t0, jump)

    const issues = analyzeSfcChart(b.build()).issues

    expect(issues).toEqual(
      expect.arrayContaining([
        { elementId: s0, message: 'The chart has no initial step.' },
        { elementId: s0, message: expect.stringContaining('qualifier L and no time') },
        { elementId: t0, message: 'The transition has no condition.' },
        { elementId: dup, message: 'Two steps have the name "s0".' },
        { elementId: jump, message: 'The jump goes to "Nowhere", which is not a step.' },
        { elementId: lonely, message: 'Nothing comes before this transition.' },
        { elementId: kept, message: 'The step name "_SFC_T1" is kept for the generated ST.' },
      ]),
    )
  })
})

describe('generateSfcSt', () => {
  it('writes readable ST for the door chart', () => {
    const result = generateSfcSt(doorChart())

    expect(result.issues).toEqual([])
    expect(result.body).toContain('_SFC_C1 := X0 AND NOT LS1;\n_SFC_T1 := Init.X AND _SFC_C1;')
    expect(result.body).toContain('_SFC_C2 := NOT X1 AND T1_Q;\n_SFC_T2 := Hap.X AND _SFC_C2;')
    expect(result.body).toContain('IF _SFC_T1 THEN\n  Init.X := FALSE;\nEND_IF;')
    expect(result.body).toContain(
      'IF _SFC_T3 THEN\n  Init.X := TRUE;\n  Init.T := T#0s;\n  _SFC_Init_T(IN := FALSE);\n  _SFC_Init_T(IN := TRUE, PT := T#24d);\nEND_IF;',
    )
    expect(result.body).toContain('IF Hap.X THEN Hap.T := _SFC_Hap_T.ET; END_IF;')
    expect(result.body).toContain('Q_Hap := Hap.X;')
    expect(result.body).toContain('_SFC_D1(IN := Hap.X, PT := T#60s);')
    expect(result.body).toContain('T1_Q := _SFC_D1.Q;')
  })

  it('declares each step as the step type, and the initial step as active', () => {
    const variables = generateSfcSt(doorChart()).variables

    expect(variables.find((v) => v.name === 'Init')).toMatchObject({
      type: { definition: 'derived', value: 'IOLOOM_SFC_STEP' },
      initialValue: '(X := TRUE)',
    })
    expect(variables.find((v) => v.name === 'Hap')?.initialValue).toBeUndefined()
    expect(variables.find((v) => v.name === '_SFC_T2')?.type).toEqual({ definition: 'base-type', value: 'BOOL' })
  })

  it('maps each line of the body back to its element', () => {
    const chart = doorChart()
    const result = generateSfcSt(chart)
    const [, t2] = chart.elements.filter((element) => element.type === 'transition')
    const hap = chart.elements.find((element) => element.type === 'step' && element.name === 'Hap')

    expect(sfcElementAtLine(result, lineOf(result.body, '_SFC_T2 :='))).toBe(t2.id)
    expect(sfcElementAtLine(result, lineOf(result.body, '_SFC_C2 :='))).toBe(t2.id)
    expect(sfcElementAtLine(result, lineOf(result.body, 'T1_Q :='))).toBe(hap?.id)
    expect(result.lineElements).toHaveLength(result.body.split('\n').length)
    // STruC++ counts the body line of an error from the first statement.
    expect(result.body.split('\n')[0]).toMatch(/^_SFC_Init_T\(/)
  })

  it('runs the body of a named action inside its flag', () => {
    const b = new ChartBuilder('Named').action('Count', 'n := n + 1;\nlast := n;')
    const s0 = b.step('S0', { initial: true, actions: [{ qualifier: 'P', name: 'Count' }] })
    const t0 = b.transition('FALSE')
    b.chain(s0, t0, b.jump('S0'))

    const body = generateSfcSt(b.build()).body

    expect(body).toContain(
      '_SFC_P1(CLK := S0.X);\n_SFC_A1 := _SFC_P1.Q;\nIF _SFC_A1 THEN\n  n := n + 1;\n  last := n;\nEND_IF;',
    )
  })
})
