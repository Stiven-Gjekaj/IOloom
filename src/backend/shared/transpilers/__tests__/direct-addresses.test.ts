import { rewriteDirectAddressesInText, withDirectAddressVariables } from '../direct-addresses'
import type { TranspileBody, TranspilePou, TranspileProject, TranspileVariable } from '../st-transpiler/types'

const bool = { definition: 'base-type', value: 'BOOL' } as const

const pou = (name: string, body: TranspileBody, variables: TranspileVariable[] = []): TranspilePou => ({
  name,
  pouType: 'program',
  interface: { variables },
  body,
})

const project = (pous: TranspilePou[], globalVariables: TranspileVariable[] = []): TranspileProject => ({
  pous,
  dataTypes: [],
  configuration: { tasks: [], instances: [], globalVariables },
})

const st = (value: string): TranspileBody => ({ language: 'st', value })

const POU_2_BODY =
  '%QX0.0 := (%IX0.0 AND %IX0.1) OR (%IX0.2 AND %IX0.3);\nT1(IN := %IX0.0, PT := T#5S);\n%QX0.1 := T1.Q;\n'

describe('the rewrite of direct addresses', () => {
  it('names one hidden variable for each address and keeps each line and column', () => {
    const t1: TranspileVariable = { name: 'T1', type: { definition: 'derived', value: 'TON' }, class: 'local' }
    const out = withDirectAddressVariables(project([pou('POU_2', st(POU_2_BODY), [t1])]))
    const [program] = out.pous

    const body = program.body.language === 'st' ? program.body.value : ''
    expect(body).toBe(
      '_QX0_0 := (_IX0_0 AND _IX0_1) OR (_IX0_2 AND _IX0_3);\nT1(IN := _IX0_0, PT := T#5S);\n_QX0_1 := T1.Q;\n',
    )
    expect(body.split('\n').map((line) => line.length)).toEqual(POU_2_BODY.split('\n').map((line) => line.length))

    expect(program.interface.variables.map((v) => [v.name, v.class, v.location])).toEqual([
      ['T1', 'local', undefined],
      ['_QX0_0', 'external', undefined],
      ['_IX0_0', 'external', undefined],
      ['_IX0_1', 'external', undefined],
      ['_IX0_2', 'external', undefined],
      ['_IX0_3', 'external', undefined],
      ['_QX0_1', 'external', undefined],
    ])
    expect(out.configuration.globalVariables.map((v) => [v.name, v.location, v.type])).toEqual([
      ['_QX0_0', '%QX0.0', bool],
      ['_IX0_0', '%IX0.0', bool],
      ['_IX0_1', '%IX0.1', bool],
      ['_IX0_2', '%IX0.2', bool],
      ['_IX0_3', '%IX0.3', bool],
      ['_QX0_1', '%QX0.1', bool],
    ])
  })

  it('shares one global variable between POUs and between spellings of one address', () => {
    const out = withDirectAddressVariables(
      project([pou('A', st('%QX0.0 := %ix0.0;')), pou('B', { language: 'il', value: 'LD %IX0.0\nST %QW1\n' })]),
    )
    expect(out.configuration.globalVariables.map((v) => [v.name, v.location, v.type])).toEqual([
      ['_QX0_0', '%QX0.0', bool],
      ['_IX0_0', '%IX0.0', bool],
      ['_QW1', '%QW1', { definition: 'base-type', value: 'WORD' }],
    ])
    expect(out.pous[0].body).toEqual(st('_QX0_0 := _IX0_0;'))
    expect(out.pous[1].body).toEqual({ language: 'il', value: 'LD _IX0_0\nST _QW1\n' })
    expect(out.pous[1].interface.variables.map((v) => v.name)).toEqual(['_IX0_0', '_QW1'])
  })

  it('uses a variable that the user declares at the address', () => {
    const start: TranspileVariable = { name: 'Start', type: bool, class: 'local', location: '%IX0.0' }
    const lamp: TranspileVariable = { name: 'Lamp', type: bool, location: '%QX0.0' }
    const out = withDirectAddressVariables(project([pou('P', st('%QX0.0 := %IX0.0;'), [start])], [lamp]))

    expect(out.pous[0].body).toEqual(st('Lamp := Start;'))
    expect(out.pous[0].interface.variables).toEqual([start, { name: 'Lamp', type: bool, class: 'external' }])
    expect(out.configuration.globalVariables).toEqual([lamp])
  })

  it('does not declare an external twice', () => {
    const external: TranspileVariable = { name: '_IX0_0', type: bool, class: 'external' }
    const out = withDirectAddressVariables(project([pou('P', st('x := %IX0.0 OR %IX0.0;'), [external])]))
    expect(out.pous[0].interface.variables).toEqual([external])
  })

  it('leaves comments, strings and Python bodies, and a project with no address, as they are', () => {
    const input = project([
      pou('P', st("(* %IX0.0 *) msg := '%IX0.0';")),
      pou('Py', { language: 'python', value: 'x = "%IX0.0"' }),
    ])
    expect(withDirectAddressVariables(input)).toBe(input)
  })

  it('names the variable in the operand of a contact, a coil and a variable box', () => {
    const node = (id: string, type: string, name: string) => ({
      id,
      type,
      position: { x: 0, y: 0 },
      data: { variable: { name }, variant: 'default' },
    })
    const ld = pou('L', {
      language: 'ld',
      value: {
        rungs: [
          {
            id: 'r',
            comment: '',
            reactFlowViewport: [0, 0],
            nodes: [node('c', 'contact', '%IX0.0'), node('k', 'coil', '%qx0.0'), node('b', 'block', '%IX9.9')],
            edges: [],
          },
        ],
      },
    })
    const fbd = pou('F', {
      language: 'fbd',
      value: { rung: { comment: '', nodes: [node('v', 'input-variable', '%IW2 + 1')], edges: [] } },
    })

    const out = withDirectAddressVariables(project([ld, fbd]))
    const [ldOut, fbdOut] = out.pous
    if (ldOut.body.language !== 'ld' || fbdOut.body.language !== 'fbd') throw new Error('wrong body')
    expect(ldOut.body.value.rungs[0].nodes.map((n) => n.data['variable'])).toEqual([
      { name: '_IX0_0' },
      { name: '_QX0_0' },
      { name: '%IX9.9' },
    ])
    expect(fbdOut.body.value.rung.nodes[0].data['variable']).toEqual({ name: '_IW2 + 1' })
    expect(out.configuration.globalVariables.map((v) => v.name)).toEqual(['_IX0_0', '_QX0_0', '_IW2'])
  })

  it('rewrites a text with a function', () => {
    expect(rewriteDirectAddressesInText('a := %IX0.0;', () => 'NAME')).toBe('a := NAME;')
  })
})
