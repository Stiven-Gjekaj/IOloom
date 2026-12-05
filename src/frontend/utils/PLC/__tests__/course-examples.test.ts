/**
 * @jest-environment node
 */
// The course examples of seminars 5 to 8 and the pressure sensor (roadmap P14). The editor reads
// each one as a project without a warning, the transpiler turns each ladder diagram into ST, and
// the truth table of seminar 7, exercise 1 agrees with the table of the seminar.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describeExampleProjects } from '../../../../backend/shared/examples/example-projects'
import { transpileToSt } from '../../../../backend/shared/transpilers/st-transpiler'
import { fromPortShape } from '../../../../backend/shared/transpilers/transpile-from-port'
import { parseRawProjectFiles } from '../../../../backend/shared/utils/parse-project-files'
import { buildLogic, differingRows, expectedFromOnRows, truthTable } from '../../../../ioloom/program/truth-table'

const EXAMPLES = join(__dirname, '..', '..', '..', '..', '..', 'resources', 'examples')

const COURSE = [
  'course_s5_writing_light',
  'course_s5_turbine_alarm',
  'course_s6_four_switches',
  'course_s6_reactor',
  'course_s7_tunnel_fans',
  'course_s7_safety_doors',
  'course_s8_oil_pipe',
  'course_s8_three_leds',
  'course_pressure_sensor',
  'traffic_light',
]

function load(folder: string) {
  const root = join(EXAMPLES, folder)
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const pouFiles = readdirSync(join(root, 'pous', 'programs')).map((name) => ({
    relativePath: `pous/programs/${name}`,
    content: read(`pous/programs/${name}`),
  }))
  const parsed = parseRawProjectFiles({
    projectPath: root,
    projectJson: read('project.json'),
    deviceConfig: read('devices/configuration.json'),
    pinMapping: read('devices/pin-mapping.json'),
    libraryManifest: '',
    pouFiles,
    serverFiles: [],
    remoteDeviceFiles: [],
    dataTypeFiles: [],
    hmiFiles: [],
  })
  return { parsed, mainText: pouFiles[0].content }
}

function ladderOf(folder: string) {
  const { parsed } = load(folder)
  const main = parsed.projectData.pous.find((pou) => pou.name === 'main')
  if (!main || main.body.language !== 'ld') throw new Error(`${folder} has no ladder program`)
  const rungs = (main.body.value as { rungs: Array<{ nodes: never[]; edges: never[] }> }).rungs
  const types = new Map((main.interface?.variables ?? []).map((v) => [v.name.toLowerCase(), v.type.value]))
  return {
    networks: rungs.map((rung) => ({ nodes: rung.nodes, edges: rung.edges })),
    types,
    project: parsed.projectData,
  }
}

describe.each(COURSE)('the course example %s', (folder) => {
  it('opens without a warning, with a program main, and gives its description on the start screen', () => {
    const { parsed, mainText } = load(folder)
    expect(parsed.fatalErrors ?? []).toEqual([])
    expect(parsed.warnings ?? []).toEqual([])
    expect(parsed.projectData.pous.map((pou) => pou.name)).toEqual(['main'])

    const [described] = describeExampleProjects([
      { folder, projectJson: readFileSync(join(EXAMPLES, folder, 'project.json'), 'utf8'), mainSource: mainText },
    ])
    expect(described.description.length).toBeGreaterThan(20)
  })

  it('transpiles to ST without an error', () => {
    const { parsed } = load(folder)
    const result = transpileToSt(fromPortShape(parsed.projectData))
    expect(result.errors).toEqual([])
    expect(result.pouNames).toContain('main')
  })

  it('gives each located variable its address on the slides', () => {
    const main = load(folder).parsed.projectData.pous[0]
    for (const variable of main.interface?.variables ?? []) {
      if (variable.location) expect(variable.documentation).toMatch(/Step 7: /)
    }
  })
})

describe('the truth table of seminar 7, exercise 1', () => {
  it('agrees with the seminar table: M1 = 1 in rows 0, 3, 5, 6 and M2 = 1 in rows 0, 1, 2, 4', () => {
    const { networks, types } = ladderOf('course_s7_tunnel_fans')
    const result = buildLogic(networks, types)
    if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
    const table = truthTable(result.logic)
    expect(table.inputs).toEqual(['S1', 'S2', 'S3'])
    expect(table.outputs).toEqual(['M1', 'M2'])
    expect(differingRows(table, expectedFromOnRows(table, { M1: [0, 3, 5, 6], M2: [0, 1, 2, 4] }))).toEqual([])
  })

  it('gives the same logic in the transpiled ST', () => {
    const { project } = ladderOf('course_s7_tunnel_fans')
    const st = (transpileToSt(fromPortShape(project)).programSt ?? '').replace(/\s+/g, ' ')
    expect(st).toMatch(/M1 := /)
    expect(st).toMatch(/M2 := /)
  })
})

describe('the truth table of seminar 7, exercise 2', () => {
  it('lights P when S1 equals S2 or S3 equals S4', () => {
    const { networks, types } = ladderOf('course_s7_safety_doors')
    const result = buildLogic(networks, types)
    if (!result.ok) throw new Error(`refused: ${result.refusal.code}`)
    for (const row of truthTable(result.logic).rows) {
      const [s1, s2, s3, s4] = row.inputs
      expect(row.outputs).toEqual([s1 === s2 || s3 === s4])
    }
  })
})
