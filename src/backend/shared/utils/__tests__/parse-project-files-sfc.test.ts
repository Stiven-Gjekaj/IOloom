import { serializePouToText } from '../../../../frontend/utils/PLC/pou-text-serializer'
import type { RawProjectFile } from '../../../../middleware/shared/ports/project-port'
import type { PLCPou } from '../../../../middleware/shared/ports/types'
import type { SfcChart } from '../../../../middleware/shared/utils/sfc/schema'
import { PLCProjectDataSchema } from '../../types/PLC/open-plc'
import { parseProjectFiles } from '../parse-project-files'

const projectJson = JSON.stringify({
  meta: { name: 'Door', type: 'plc-project' },
  data: {
    dataTypes: [],
    pous: [],
    configuration: { resource: { tasks: [], instances: [], globalVariables: [] } },
  },
})
const deviceConfig = JSON.stringify({ deviceBoard: 'uno', communicationPort: 'COM1', compileOnly: false })
const pinMapping = JSON.stringify([])

const chart: SfcChart = {
  name: 'Door',
  elements: [
    { id: 's1', type: 'step', name: 'Init', initial: true, position: { x: 0, y: 0 }, actions: [] },
    { id: 't1', type: 'transition', condition: 'X0 AND NOT LS1', position: { x: 0, y: 80 } },
    {
      id: 's2',
      type: 'step',
      name: 'Hap',
      initial: false,
      position: { x: 0, y: 160 },
      actions: [{ id: 'a1', qualifier: 'L', name: 'Open', duration: 'T#5s' }],
    },
    { id: 'j1', type: 'jump', target: 'Init', position: { x: 0, y: 240 } },
  ],
  links: [
    { id: 'l1', source: 's1', sourceHandle: 'out', target: 't1', targetHandle: 'in' },
    { id: 'l2', source: 't1', sourceHandle: 'out', target: 's2', targetHandle: 'in' },
  ],
  actions: [{ id: 'act1', name: 'Count', body: 'n := n + 1;' }],
}

const open = (pouFiles: RawProjectFile[]) =>
  parseProjectFiles('/p', projectJson, deviceConfig, pinMapping, pouFiles, [], [])

describe('parseProjectFiles: SFC', () => {
  it('reads back the chart of a saved .sfc file', () => {
    const pou: PLCPou = {
      name: 'Door',
      pouType: 'program',
      interface: { variables: [] },
      body: { language: 'sfc', value: chart },
      documentation: '',
    }
    const text = serializePouToText(pou as Parameters<typeof serializePouToText>[0])

    const result = open([{ relativePath: 'pous/programs/Door.sfc', content: text }])

    expect(result.projectData.pous).toHaveLength(1)
    expect(result.projectData.pous[0].body).toEqual({ language: 'sfc', value: chart })
  })

  it('refuses a .sfc file whose body is not a chart', () => {
    const text = 'PROGRAM Door\nVAR\nEND_VAR\n\n{ "rungs": [] }\nEND_PROGRAM'

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = open([{ relativePath: 'pous/programs/Door.sfc', content: text }])

    expect(result.fatalErrors?.some((e) => e.includes('Door') && e.includes('SFC chart'))).toBe(true)
    consoleSpy.mockRestore()
  })

  it('still loads an old project whose SFC body is a string', () => {
    const legacy = {
      type: 'program',
      data: {
        name: 'Seq',
        language: 'sfc',
        variables: [],
        body: { language: 'sfc', value: '(* SFC body from an import *)' },
        documentation: '',
      },
    }

    const result = open([{ relativePath: 'pous/programs/Seq.json', content: JSON.stringify(legacy) }])

    expect(result.projectData.pous[0].body).toEqual({ language: 'sfc', value: '(* SFC body from an import *)' })
  })

  it('accepts both body forms in the project schema', () => {
    const project = (value: unknown) => ({
      dataTypes: [],
      pous: [
        {
          type: 'program',
          data: { name: 'Seq', language: 'sfc', variables: [], body: { language: 'sfc', value }, documentation: '' },
        },
      ],
      configuration: { resource: { tasks: [], instances: [], globalVariables: [] } },
    })

    expect(PLCProjectDataSchema.safeParse(project('old text')).success).toBe(true)
    expect(PLCProjectDataSchema.safeParse(project(chart)).success).toBe(true)
    expect(PLCProjectDataSchema.safeParse(project({ elements: 'no' })).success).toBe(false)
  })
})
