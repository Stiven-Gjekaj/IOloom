/**
 * Builds the course examples of seminars 5 to 8 and the pressure sensor in resources/examples
 * (roadmap P14). Each example is one folder with a program `main` in the language of the
 * seminar: IL for seminars 5 and 6, a ladder diagram for seminars 7 and 8, ST for the pressure
 * sensor. The ladder rungs come from the same helpers that the editor uses when a user drops an
 * element, so the editor opens them as it opens its own diagrams.
 *
 * The description of each variable gives its address on the slides (see docs/course-examples.md).
 *
 * Run it again after a change of an example:
 *
 *     npx tsx scripts/build-course-examples.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Node } from '@xyflow/react'

import type { BlockVariant } from '../src/frontend/components/_atoms/graphical-editor/ladder/utils/types'
import { addNewElement } from '../src/frontend/components/_molecules/graphical-editor/ladder/rung/ladder-utils/elements'
import { renderPlaceholderElements } from '../src/frontend/components/_molecules/graphical-editor/ladder/rung/ladder-utils/elements/placeholder'
import type { RungLadderState } from '../src/frontend/store/slices/ladder/types'
import { buildRungFromSpec, type LadderElementSpec } from '../src/frontend/store/slices/ladder/utils/rung-spec'
import type { PLCVariable } from '../src/middleware/shared/ports/types'

const EXAMPLES = join(__dirname, '..', 'resources', 'examples')

/* ─────────────────────────── variables ─────────────────────────── */

const bool = (name: string, location: string, documentation: string): PLCVariable => ({
  name,
  class: 'local',
  type: { definition: 'base-type', value: 'BOOL' },
  location,
  documentation,
  debug: true,
})

const internal = (name: string, documentation: string): PLCVariable => bool(name, '', documentation)

const instance = (name: string, type: string, documentation: string): PLCVariable => ({
  name,
  class: 'local',
  type: { definition: 'derived', value: type },
  location: '',
  documentation,
})

/* ─────────────────────────── blocks ─────────────────────────── */

const pin = (name: string, cls: 'input' | 'output', value: string) => ({
  name,
  class: cls,
  type: { definition: 'base-type' as const, value },
})

const TON: BlockVariant = {
  name: 'TON',
  type: 'function-block',
  documentation: 'On-delay timer',
  extensible: false,
  variables: [
    pin('IN', 'input', 'BOOL'),
    pin('PT', 'input', 'TIME'),
    pin('Q', 'output', 'BOOL'),
    pin('ET', 'output', 'TIME'),
  ],
}

const CTU: BlockVariant = {
  name: 'CTU',
  type: 'function-block',
  documentation: 'Up counter',
  extensible: false,
  variables: [
    pin('CU', 'input', 'BOOL'),
    pin('R', 'input', 'BOOL'),
    pin('PV', 'input', 'INT'),
    pin('Q', 'output', 'BOOL'),
    pin('CV', 'output', 'INT'),
  ],
}

const resolveBlock = (name: string) => ({ TON, CTU })[name as 'TON' | 'CTU']

/* ─────────────────────────── ladder rungs ─────────────────────────── */

/** "S1" is a normally open contact, "/S1" a normally closed (negated) one. */
const contactSpec = (name: string): LadderElementSpec =>
  name.startsWith('/')
    ? { kind: 'contact', variable: name.slice(1), variant: 'negated' }
    : { kind: 'contact', variable: name }

const variableNamed = (rung: RungLadderState, id: string): Node | undefined => rung.nodes.find((n) => n.id === id)

/** Drops a contact on the placeholder at `side` of node `targetId`, as the editor does. Gives the new node id. */
function drop(
  rung: RungLadderState,
  targetId: string,
  side: 'right' | 'bottom',
  name: string,
  variables: PLCVariable[],
): { rung: RungLadderState; id: string } {
  const nodes = renderPlaceholderElements(rung).map((n) => ({ ...n }))
  const placeholder = nodes.find(
    (n) =>
      (n.type === 'placeholder' || n.type === 'parallelPlaceholder') &&
      (n.data as { relatedNode?: Node }).relatedNode?.id === targetId &&
      (n.data as { position: string }).position === side,
  )
  if (!placeholder) throw new Error(`no ${side} drop point next to ${targetId}`)
  placeholder.selected = true
  const negated = name.startsWith('/')
  const variableName = negated ? name.slice(1) : name
  const variable = variables.find((v) => v.name === variableName)
  if (!variable) throw new Error(`no variable ${variableName}`)
  const result = addNewElement({ ...rung, nodes }, { elementType: 'contact' })
  if (!result.newNode) throw new Error(`the drop of ${name} failed`)
  const id = result.newNode.id
  return {
    id,
    rung: {
      ...rung,
      nodes: result.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, variable, variant: negated ? 'negated' : 'default' } } : n,
      ),
      edges: result.edges,
    },
  }
}

let rungCount = 0

/** A rung with the elements in series. */
function seriesRung(elements: LadderElementSpec[], variables: PLCVariable[], comment = ''): RungLadderState {
  const result = buildRungFromSpec({
    rungId: `rung-${++rungCount}`,
    spec: { comment, elements },
    variables,
    resolveBlock,
  })
  if (!result.ok) throw new Error(result.errors.join('; '))
  return result.rung
}

/**
 * A rung of products in parallel, as a seminar writes a table: each product is a list of
 * contacts in series, and the coil is on when one product is true.
 */
function sumOfProducts(coil: string, products: string[][], variables: PLCVariable[], comment = ''): RungLadderState {
  let rung = seriesRung([contactSpec(products[0][0]), { kind: 'coil', variable: coil }], variables, comment)
  const firstIds: string[] = [rung.nodes.find((n) => n.type === 'contact')?.id ?? '']
  // The first contact of each further product goes under the first contact of the product before it.
  for (const product of products.slice(1)) {
    const dropped = drop(rung, firstIds[firstIds.length - 1], 'bottom', product[0], variables)
    rung = dropped.rung
    firstIds.push(dropped.id)
  }
  // Then each product gets its other contacts, to the right in its own branch.
  products.forEach((product, index) => {
    let last = firstIds[index]
    for (const name of product.slice(1)) {
      if (!variableNamed(rung, last)) throw new Error(`lost the node ${last}`)
      const dropped = drop(rung, last, 'right', name, variables)
      rung = dropped.rung
      last = dropped.id
    }
  })
  return rung
}

/* ─────────────────────────── files ─────────────────────────── */

const projectJson = (name: string) =>
  JSON.stringify(
    {
      meta: { name, type: 'plc-project' },
      data: {
        dataTypes: [],
        pous: [],
        configuration: {
          resource: {
            tasks: [{ name: 'task0', triggering: 'Cyclic', interval: 'T#20ms', priority: 1 }],
            instances: [{ name: 'instance0', program: 'main', task: 'task0' }],
            globalVariables: [],
          },
        },
        libraries: [],
        debugVariables: { global: [], pous: {} },
      },
    },
    null,
    2,
  ) + '\n'

type Example =
  | {
      folder: string
      name: string
      documentation: string
      variables: PLCVariable[]
      language: 'il' | 'st'
      body: string
    }
  | {
      folder: string
      name: string
      documentation: string
      variables: PLCVariable[]
      language: 'ld'
      rungs: RungLadderState[]
    }

const EXTENSION = { il: 'il', st: 'st', ld: 'ld' } as const

/**
 * The text of the program file, in the form that the editor saves (pou-text-serializer.ts and
 * generate-iec-variables-to-string.ts). The script writes it itself, because the variable parser
 * of the editor does not load outside the app. The test of the examples reads each file back.
 */
function pouText(example: Example): string {
  const declarations = example.variables.map((v) => {
    let line = `    ${v.name} : ${v.type.value}`
    if (v.location) line += ` AT ${v.location}`
    if (v.initialValue) line += ` := ${v.initialValue}`
    line += ';'
    if (v.documentation) line += ` (* ${v.documentation} *)`
    return line
  })
  const variables = ['  VAR', ...declarations, '  END_VAR'].join('\n')
  const body =
    example.language === 'ld' ? JSON.stringify({ name: 'main', rungs: example.rungs }, null, 2) : `${example.body}\n`
  return `(* ${example.documentation} *)\n\nPROGRAM main\n${variables}\n\n${body}\nEND_PROGRAM\n`
}

function write(example: Example): void {
  const root = join(EXAMPLES, example.folder)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(root, 'pous', 'programs'), { recursive: true })
  mkdirSync(join(root, 'devices'), { recursive: true })
  writeFileSync(join(root, 'project.json'), projectJson(example.name))
  writeFileSync(
    join(root, 'devices', 'configuration.json'),
    JSON.stringify(
      { deviceBoard: 'OpenPLC Simulator', communicationPort: '', runtimeIpAddress: '', selectedPlatformOptions: {} },
      null,
      2,
    ) + '\n',
  )
  writeFileSync(join(root, 'devices', 'pin-mapping.json'), '{}\n')
  const file = `main.${EXTENSION[example.language]}`
  writeFileSync(join(root, 'pous', 'programs', file), pouText(example))
}

/* ─────────────────────────── the examples ─────────────────────────── */

const examples: Example[] = []

// Seminar 5, exercise 4: the writing light P is on when S1 is off and S2 and S3 are on.
{
  const variables = [
    bool('S1', '%IX0.0', 'Switch S1. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Switch S2. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Switch S3. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('P', '%QX0.0', 'Writing light P. Step 7: A 4.0. RSLogix: O:2/0'),
  ]
  examples.push({
    folder: 'course_s5_writing_light',
    name: 'Seminar 5.4 Writing Light',
    documentation:
      'Seminar 5.4 Writing Light: the light P is on when S1 is off, and S2 and S3 are on. IL, as the seminar writes it.',
    variables,
    language: 'il',
    body: ['LDN S1', 'AND S2', 'AND S3', 'ST P'].join('\n'),
  })
}

// Seminar 5, exercise 5: the turbine alarm P is on when one of the three sensors is off.
{
  const variables = [
    bool('S1', '%IX0.0', 'Sensor S1, 1 = OK. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Sensor S2, 1 = OK. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Sensor S3, 1 = OK. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('P', '%QX0.0', 'Alarm lamp P. Step 7: A 4.0. RSLogix: O:2/0'),
  ]
  examples.push({
    folder: 'course_s5_turbine_alarm',
    name: 'Seminar 5.5 Turbine Alarm',
    documentation:
      'Seminar 5.5 Turbine Alarm: the alarm P is on when one of the sensors S1, S2, S3 is off. P = NOT S1 OR NOT S2 OR NOT S3. IL.',
    variables,
    language: 'il',
    body: ['LDN S1', 'ORN S2', 'ORN S3', 'ST P'].join('\n'),
  })
}

// Seminar 6, exercise 3: the lamp Q changes when one of the four switches changes (XOR).
{
  const variables = [
    bool('S1', '%IX0.0', 'Switch S1. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Switch S2. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Switch S3. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('S4', '%IX0.3', 'Switch S4. Step 7: E 0.3. RSLogix: I:1/3'),
    bool('Q', '%QX0.0', 'Lamp Q. Step 7: A 4.0. RSLogix: O:2/0'),
  ]
  examples.push({
    folder: 'course_s6_four_switches',
    name: 'Seminar 6.3 Four Switches',
    documentation:
      'Seminar 6.3 Four Switches: each of the four switches changes the lamp Q. Q is on when an odd number of switches is on. IL with XOR.',
    variables,
    language: 'il',
    body: ['LD S1', 'XOR S2', 'XOR S3', 'XOR S4', 'ST Q'].join('\n'),
  })
}

// Seminar 6, exercise 4: the reactor, with an internal relay.
{
  const variables = [
    bool('S1', '%IX0.0', 'Sensor S1, 1 = OK. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Sensor S2, 1 = OK. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Sensor S3, 1 = OK. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('S4', '%IX0.3', 'Sensor S4, 1 = fault. Step 7: E 0.3. RSLogix: I:1/3'),
    bool('V', '%QX0.0', 'Valve V, open while all is OK. Step 7: A 4.0. RSLogix: O:2/0'),
    bool('P', '%QX0.1', 'Alarm lamp P. Step 7: A 4.1. RSLogix: O:2/1'),
    bool('Relay', '%MX0.0', 'Internal relay. Step 7: M 0.0. RSLogix: B3:0/0'),
  ]
  examples.push({
    folder: 'course_s6_reactor',
    name: 'Seminar 6.4 Reactor',
    documentation:
      'Seminar 6.4 Reactor: the internal relay is on when a sensor S1, S2, S3 is off or S4 is on. The relay closes the valve V and lights the alarm P. IL.',
    variables,
    language: 'il',
    body: ['LDN S1', 'ORN S2', 'ORN S3', 'OR S4', 'ST Relay', 'LDN Relay', 'ST V', 'LD Relay', 'ST P'].join('\n'),
  })
}

// Seminar 7, exercise 1: the tunnel fans. Three smoke sensors, each 0 when it sees smoke.
{
  const variables = [
    bool('S1', '%IX0.0', 'Smoke sensor S1, 0 = smoke. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Smoke sensor S2, 0 = smoke. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Smoke sensor S3, 0 = smoke. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('M1', '%QX0.0', 'Fan M1. Step 7: A 4.0. RSLogix: O:2/0'),
    bool('M2', '%QX0.1', 'Fan M2. Step 7: A 4.1. RSLogix: O:2/1'),
  ]
  examples.push({
    folder: 'course_s7_tunnel_fans',
    name: 'Seminar 7.1 Tunnel Fans',
    documentation:
      'Seminar 7.1 Tunnel Fans: fan M1 runs when one or three sensors see smoke, fan M2 when two or three see it. Each sensor gives 0 for smoke. Open the truth table and type the table of the seminar: M1 = 1 in rows 0, 3, 5, 6, and M2 = 1 in rows 0, 1, 2, 4.',
    variables,
    language: 'ld',
    rungs: [
      sumOfProducts(
        'M1',
        [
          ['/S1', '/S2', '/S3'],
          ['S1', 'S2', '/S3'],
          ['S1', '/S2', 'S3'],
          ['/S1', 'S2', 'S3'],
        ],
        variables,
        'M1: rows 0, 3, 5, 6 of the table',
      ),
      sumOfProducts(
        'M2',
        [
          ['/S1', '/S2'],
          ['/S1', '/S3'],
          ['/S2', '/S3'],
        ],
        variables,
        'M2: rows 0, 1, 2, 4 of the table',
      ),
    ],
  })
}

// Seminar 7, exercise 2: the safety doors. P = NOT (S1 XOR S2) OR NOT (S3 XOR S4).
{
  const variables = [
    bool('S1', '%IX0.0', 'Door switch S1. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('S2', '%IX0.1', 'Door switch S2. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('S3', '%IX0.2', 'Door switch S3. Step 7: E 0.2. RSLogix: I:1/2'),
    bool('S4', '%IX0.3', 'Door switch S4. Step 7: E 0.3. RSLogix: I:1/3'),
    bool('P', '%QX0.0', 'Lamp P. Step 7: A 4.0. RSLogix: O:2/0'),
  ]
  examples.push({
    folder: 'course_s7_safety_doors',
    name: 'Seminar 7.2 Safety Doors',
    documentation:
      'Seminar 7.2 Safety Doors: the lamp P is on when S1 and S2 are equal, or S3 and S4 are equal. P = NOT (S1 XOR S2) OR NOT (S3 XOR S4).',
    variables,
    language: 'ld',
    rungs: [
      sumOfProducts(
        'P',
        [
          ['/S1', '/S2'],
          ['S1', 'S2'],
          ['/S3', '/S4'],
          ['S3', 'S4'],
        ],
        variables,
        'P: S1 equal to S2, or S3 equal to S4',
      ),
    ],
  })
}

// Seminar 8, exercise 1: the compressor and the oil pipe, with a TON of 90 s.
{
  const variables = [
    bool('AUX5', '%IX0.0', 'Auxiliary contact of the compressor motor. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('TS1', '%IX0.1', 'Temperature switch of the oil, 1 = hot. Step 7: E 0.1. RSLogix: I:1/1'),
    bool('MS3', '%QX0.0', 'Contactor of the compressor. Step 7: A 4.0. RSLogix: O:2/0'),
    bool('MS4', '%QX0.1', 'Contactor of the oil pump. Step 7: A 4.1. RSLogix: O:2/1'),
    internal('Delay_done', 'Internal relay: the 90 s delay is over. Step 7: M 0.0. RSLogix: B3:0/0'),
    instance('T1', 'TON', 'Timer of 90 s. Step 7: T1'),
  ]
  examples.push({
    folder: 'course_s8_oil_pipe',
    name: 'Seminar 8.1 Oil Pipe',
    documentation:
      'Seminar 8.1 Oil Pipe: MS3 follows the compressor contact AUX5. The oil pump MS4 starts 90 s after MS3, or at once when the oil is hot (TS1).',
    variables,
    language: 'ld',
    rungs: [
      seriesRung([contactSpec('AUX5'), { kind: 'coil', variable: 'MS3' }], variables, 'The compressor'),
      seriesRung(
        [
          contactSpec('MS3'),
          { kind: 'block', blockType: 'TON', instanceName: 'T1', pins: [{ pin: 'PT', variable: 'T#90s' }] },
          { kind: 'coil', variable: 'Delay_done' },
        ],
        variables,
        '90 s after the compressor starts',
      ),
      sumOfProducts('MS4', [['Delay_done'], ['TS1']], variables, 'The oil pump'),
    ],
  })
}

// Seminar 8, exercise 2: three LEDs. Three presses of S light L1, then L2 and L3 follow at 10 s
// steps. Three more presses switch all off. Two counters, as in the seminar: N1 (PV 3) and N2 (PV 6).
{
  const variables = [
    bool('S', '%IX0.0', 'Push button S. Step 7: E 0.0. RSLogix: I:1/0'),
    bool('L1', '%QX0.0', 'LED L1. Step 7: A 4.0. RSLogix: O:2/0'),
    bool('L2', '%QX0.1', 'LED L2. Step 7: A 4.1. RSLogix: O:2/1'),
    bool('L3', '%QX0.2', 'LED L3. Step 7: A 4.2. RSLogix: O:2/2'),
    internal('C1', 'Internal relay: three presses. Step 7: M 0.0. RSLogix: B3:0/0'),
    internal('Done', 'Internal relay: six presses, resets the counters. Step 7: M 0.1. RSLogix: B3:0/1'),
    instance('N1', 'CTU', 'Counter to 3. Step 7: Z1. RSLogix: C5:0'),
    instance('N2', 'CTU', 'Counter to 6. Step 7: Z2. RSLogix: C5:1'),
    instance('T1', 'TON', 'Timer of 10 s for L2. Step 7: T1. RSLogix: T4:0'),
    instance('T2', 'TON', 'Timer of 10 s for L3. Step 7: T2. RSLogix: T4:1'),
  ]
  examples.push({
    folder: 'course_s8_three_leds',
    name: 'Seminar 8.2 Three LEDs',
    documentation:
      'Seminar 8.2 Three LEDs: three presses of S light L1, then L2 and L3 follow at steps of 10 s. Three more presses switch all off. The counters N1 (to 3) and N2 (to 6) count the presses.',
    variables,
    language: 'ld',
    rungs: [
      seriesRung(
        [
          contactSpec('S'),
          {
            kind: 'block',
            blockType: 'CTU',
            instanceName: 'N1',
            pins: [
              { pin: 'R', variable: 'Done' },
              { pin: 'PV', variable: '3' },
            ],
          },
          { kind: 'coil', variable: 'C1' },
        ],
        variables,
        'N1 counts three presses',
      ),
      seriesRung(
        [
          contactSpec('S'),
          {
            kind: 'block',
            blockType: 'CTU',
            instanceName: 'N2',
            pins: [
              { pin: 'R', variable: 'Done' },
              { pin: 'PV', variable: '6' },
            ],
          },
          { kind: 'coil', variable: 'Done' },
        ],
        variables,
        'N2 counts six presses, and resets both counters',
      ),
      seriesRung([contactSpec('C1'), contactSpec('/Done'), { kind: 'coil', variable: 'L1' }], variables, 'L1'),
      seriesRung(
        [
          contactSpec('L1'),
          { kind: 'block', blockType: 'TON', instanceName: 'T1', pins: [{ pin: 'PT', variable: 'T#10s' }] },
          { kind: 'coil', variable: 'L2' },
        ],
        variables,
        'L2, 10 s after L1',
      ),
      seriesRung(
        [
          contactSpec('L2'),
          { kind: 'block', blockType: 'TON', instanceName: 'T2', pins: [{ pin: 'PT', variable: 'T#10s' }] },
          { kind: 'coil', variable: 'L3' },
        ],
        variables,
        'L3, 10 s after L2',
      ),
    ],
  })
}

// The pressure sensor of the class: 4-20 mA on %IW1, read as 4000 to 20000, is 0 to 16 barg.
{
  const variables: PLCVariable[] = [
    {
      name: 'Raw_AI0',
      class: 'local',
      type: { definition: 'base-type', value: 'INT' },
      location: '%IW1',
      documentation: 'Pressure transmitter, 4-20 mA read as 4000 to 20000. Step 7: EW 1. RSLogix: I:3.0',
      debug: true,
    },
    {
      name: 'Pressure_barg',
      class: 'local',
      type: { definition: 'base-type', value: 'REAL' },
      location: '',
      documentation: 'Pressure, 0 to 16 barg',
      debug: true,
    },
  ]
  examples.push({
    folder: 'course_pressure_sensor',
    name: 'Pressure Sensor',
    documentation:
      'Pressure Sensor: the transmitter gives 4-20 mA on %IW1, read as 4000 to 20000. The program scales it to 0-16 barg. In a debug session, set the raw value with the slider of the analog inputs, and type the range 4000 to 20000 = 0 to 16 barg.',
    variables,
    language: 'st',
    body: [
      '(* Convert 4-20 mA to 0-16 barg *)',
      'Pressure_barg := (INT_TO_REAL(Raw_AI0) - 4000.0) * 16.0 / 16000.0;',
      'IF Pressure_barg < 0.0 THEN',
      '  Pressure_barg := 0.0;',
      'ELSIF Pressure_barg > 16.0 THEN',
      '  Pressure_barg := 16.0;',
      'END_IF;',
    ].join('\n'),
  })
}

for (const example of examples) write(example)
console.log(`Wrote ${examples.length} course examples in ${EXAMPLES}`)
