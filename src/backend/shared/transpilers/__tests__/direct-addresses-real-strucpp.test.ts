import { readFileSync } from 'fs'
import { join } from 'path'

import { buildKnownPous } from '../../library/program-build-helpers'
import { runProgramBuildPipeline } from '../../library/program-build-pipeline'
import { __setStrucppRuntimeForTests, loadStrucpp } from '../../library/strucpp-runtime'
import type { PLCProjectData as SchemaPLCProjectData } from '../../types/PLC/open-plc'
import { fromSchemaShape, transpileToSt } from '../st-transpiler'

/**
 * Direct addresses in the code go through the real compile path: the schema projection, the transpiler, and the
 * real STruC++. The class program POU_2 must compile as the class writes it.
 */

type SchemaPou = SchemaPLCProjectData['pous'][number]
type SchemaVariable = NonNullable<SchemaPou['data']['variables']>[number]

const variable = (
  name: string,
  type: SchemaVariable['type'],
  location = '',
  variableClass: SchemaVariable['class'] = 'local',
): SchemaVariable => ({ name, class: variableClass, type, location, documentation: '' })

const BOOL: SchemaVariable['type'] = { definition: 'base-type', value: 'BOOL' }

const textPou = (
  name: string,
  language: 'st' | 'il',
  body: string,
  variables: SchemaVariable[] = [],
  type: SchemaPou['type'] = 'program',
): SchemaPou =>
  ({
    type,
    data: {
      name,
      language,
      variables,
      body: { language, value: body },
      documentation: '',
      ...(type === 'function' ? { returnType: 'BOOL' } : {}),
    },
  }) as SchemaPou

const project = (pous: SchemaPou[], globalVariables: unknown[] = []): SchemaPLCProjectData =>
  ({
    dataTypes: [],
    pous,
    configuration: {
      resource: {
        tasks: [{ name: 'MainTask', triggering: 'Cyclic', interval: 'T#20ms', priority: 0 }],
        instances: pous
          .filter((pou) => pou.type === 'program')
          .map((pou, index) => ({ name: `Instance${index}`, task: 'MainTask', program: pou.data.name })),
        globalVariables,
      },
    },
    libraries: [],
  }) as SchemaPLCProjectData

/** The bundled libraries of the installed strucpp package, as the editor gives them to a build. */
const libraries = () =>
  ['iec-standard-fb.stlib', 'additional-function-blocks.stlib'].map((file) =>
    loadStrucpp().loadStlibFromString(
      readFileSync(join(process.cwd(), 'node_modules', 'strucpp', 'libs', file), 'utf-8'),
    ),
  )

function compile(data: SchemaPLCProjectData) {
  const transpiled = transpileToSt(fromSchemaShape(data))
  expect(transpiled.errors).toEqual([])
  const result = runProgramBuildPipeline({
    source: transpiled.programSt ?? '',
    md5: '0123456789abcdef0123456789abcdef',
    pous: buildKnownPous(data.pous),
    libraries: libraries(),
    missingLibraries: [],
    hasCBlocks: false,
  })
  return { ...result, programSt: transpiled.programSt ?? '' }
}

/** The class program POU_2, as the class writes it in Machine Expert. */
const POU_2_BODY =
  '%QX0.0 := (%IX0.0 AND %IX0.1) OR (%IX0.2 AND %IX0.3);\nT1(IN := %IX0.0, PT := T#5S);\n%QX0.1 := T1.Q;\n'
const T1 = variable('T1', { definition: 'derived', value: 'TON' })

beforeAll(() => {
  __setStrucppRuntimeForTests(null)
})

describe('direct addresses against the real strucpp', () => {
  it('compiles the class program POU_2 with no change', () => {
    const result = compile(project([textPou('POU_2', 'st', POU_2_BODY, [T1])]))

    expect(result.errors.map((error) => error.raw.message)).toEqual([])
    expect(result.success).toBe(true)
    expect(result.programSt).toContain('_IX0_0 AT %IX0.0 : BOOL;')
    // The debug map holds the hidden variable, so the debugger can show the address.
    const debugMap = result.files.find((file) => file.name === 'debug-map.json')
    expect(debugMap?.content).toContain('_IX0_0')
  })

  it('compiles a ladder contact on %IX0.0 that drives a coil on %QX0.0', () => {
    const node = (id: string, type: string, x: number, data: Record<string, unknown>) => ({
      id,
      type,
      position: { x, y: 0 },
      data,
    })
    const ladder = {
      type: 'program',
      data: {
        name: 'Main',
        language: 'ld',
        variables: [],
        documentation: '',
        body: {
          language: 'ld',
          value: {
            name: 'Main',
            rungs: [
              {
                id: 'rung-1',
                comment: '',
                defaultBounds: [0, 0],
                reactFlowViewport: [600, 200],
                selectedNodes: [],
                nodes: [
                  node('L', 'powerRail', 0, { variant: 'left' }),
                  node('C', 'contact', 100, { variant: 'default', variable: { name: '%IX0.0' }, numericId: '1' }),
                  node('K', 'coil', 200, { variant: 'default', variable: { name: '%QX0.0' }, numericId: '2' }),
                  node('R', 'powerRail', 300, { variant: 'right' }),
                ],
                edges: [
                  { id: 'e1', source: 'L', target: 'C' },
                  { id: 'e2', source: 'C', target: 'K' },
                  { id: 'e3', source: 'K', target: 'R' },
                ],
              },
            ],
          },
        },
      },
    } as unknown as SchemaPou

    const result = compile(project([ladder]))

    expect(result.errors.map((error) => error.raw.message)).toEqual([])
    expect(result.success).toBe(true)
    expect(result.programSt).toContain('_QX0_0 := _IX0_0;')
  })

  it('compiles an address in IL, in a function and in a function block, and shares it with a declared variable', () => {
    const result = compile(
      project(
        [
          textPou('Main', 'il', 'LD %IX0.0\nAND Inner.Q\nST %QX0.0\n', [
            variable('Inner', { definition: 'derived', value: 'Blinker' }),
          ]),
          textPou('Second', 'st', '%QX0.1 := %IX0.1;\n%QW2 := 5;\n', [variable('Lamp', BOOL, '%QX0.1')]),
          textPou('Blinker', 'st', 'Q := %IX0.0 AND IsOn();\n', [variable('Q', BOOL, '', 'output')], 'function-block'),
          textPou('IsOn', 'st', 'IsOn := NOT %IX0.1;\n', [], 'function'),
        ],
        [{ ...variable('Stop', BOOL, '%IX0.1', 'global'), initialValue: null }],
      ),
    )

    expect(result.errors.map((error) => error.raw.message)).toEqual([])
    expect(result.success).toBe(true)
  })

  it('reports a compile error at the same line and column as a body with names in place of the addresses', () => {
    const withAddresses = compile(project([textPou('POU_2', 'st', '%QX0.0 := %IX0.0;\n%QX0.1 := %IX0.1 +;\n')]))
    // The same text with declared names of the same length.
    const names = ['QQQQQ0', 'IIIII0', 'QQQQQ1', 'IIIII1'].map((name) => variable(name, BOOL))
    const withNames = compile(project([textPou('POU_2', 'st', 'QQQQQ0 := IIIII0;\nQQQQQ1 := IIIII1 +;\n', names)]))

    expect(withAddresses.success).toBe(false)
    expect(withNames.success).toBe(false)
    const place = (error: (typeof withAddresses.errors)[number]) => [error.raw.bodyLine, error.raw.column]
    expect(place(withAddresses.errors[0])).toEqual(place(withNames.errors[0]))
    expect(withAddresses.errors[0].raw.bodyLine).toBe(2)
  })
})
