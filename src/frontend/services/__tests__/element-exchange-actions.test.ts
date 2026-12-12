/**
 * Export of one element and import of elements into the open project (upstream issue 648). The
 * store is real; the port is a mock that keeps the file that the export writes.
 */
import type { ProjectPort } from '../../../middleware/shared/ports/project-port'
import type { PLCPou } from '../../../middleware/shared/ports/types'
import type { OpenPLCStore } from '../../store'
import { createTestStore } from '../../store/testing'
import { executeExportElement, executeImportElements } from '../element-exchange-actions'

jest.mock('../../utils/toast', () => ({ toast: jest.fn() }))

const pou = (name: string, value: string): PLCPou => ({
  name,
  pouType: 'function-block',
  interface: {
    variables: [
      { name: 'on', class: 'input', type: { definition: 'base-type', value: 'BOOL' }, location: '', documentation: '' },
    ],
  },
  body: { language: 'st', value },
  documentation: '',
})

const projectWith = (pous: PLCPou[]): OpenPLCStore => {
  const store = createTestStore()
  store.getState().projectActions.setProject({
    meta: { name: 'p', type: 'plc-project', path: '' },
    data: {
      dataTypes: [{ name: 'Mode', derivation: 'enumerated', values: [{ description: 'Auto' }] }],
      globalVariableLists: [],
      pous,
      configurations: { resource: { tasks: [], instances: [], globalVariables: [] } },
      servers: [],
      remoteDevices: [],
      libraries: [],
    },
  })
  return store
}

const portKeepingFile = () => {
  const written: { name?: string; content?: string } = {}
  const port = {
    exportPlcopenFile: jest.fn((name: string, content: string) => {
      written.name = name
      written.content = content
      return Promise.resolve({ success: true })
    }),
    pickElementImportFile: jest.fn(() =>
      Promise.resolve({ success: true, content: written.content, fileName: written.name }),
    ),
  } as unknown as ProjectPort
  return { port, written }
}

describe.each(['xml', 'st'] as const)('an element exported as %s', (format) => {
  it('comes into another project with its body, and a name in use is skipped', async () => {
    const { port, written } = portKeepingFile()
    const source = projectWith([pou('PumpCtl', 'IF on THEN ; END_IF;')])
    await expect(executeExportElement(source, port, 'PumpCtl', format)).resolves.toEqual({ success: true })
    expect(written.name).toBe(`PumpCtl.${format}`)

    const target = projectWith([])
    const first = await executeImportElements(target, port)
    expect(first.added).toEqual(['PumpCtl'])
    expect(target.getState().project.data.pous.find((p) => p.name === 'PumpCtl')?.body).toEqual({
      language: 'st',
      value: 'IF on THEN ; END_IF;',
    })

    const second = await executeImportElements(target, port)
    expect(second).toEqual({ success: false, added: [], skipped: ['PumpCtl'] })
  })
})

it('does not export a graphical POU as Structured Text', async () => {
  const { port } = portKeepingFile()
  const ld: PLCPou = { ...pou('Rungs', ''), body: { language: 'ld', value: { name: 'Rungs', rungs: [] } } }
  await expect(executeExportElement(projectWith([ld]), port, 'Rungs', 'st')).resolves.toEqual({ success: false })
  expect(port.exportPlcopenFile).not.toHaveBeenCalled()
})

it('exports a PLCopen file with the data types that the element uses, and imports them first', async () => {
  const { port, written } = portKeepingFile()
  const user = pou('ModeCtl', 'IF on THEN ; END_IF;')
  user.interface!.variables.push({
    name: 'mode',
    class: 'input',
    type: { definition: 'user-data-type', value: 'Mode' },
    location: '',
    documentation: '',
  })
  await executeExportElement(projectWith([user]), port, 'ModeCtl', 'xml')
  expect(written.content).toContain('<contentHeader name="ModeCtl"')

  const target = createTestStore()
  target.getState().projectActions.setProject({
    meta: { name: 'q', type: 'plc-project', path: '' },
    data: {
      dataTypes: [],
      globalVariableLists: [],
      pous: [],
      configurations: { resource: { tasks: [], instances: [], globalVariables: [] } },
      servers: [],
      remoteDevices: [],
      libraries: [],
    },
  })
  const result = await executeImportElements(target, port)
  expect(result.added).toEqual(['Mode', 'ModeCtl'])
  expect(target.getState().project.data.dataTypes.map((d) => d.name)).toEqual(['Mode'])
})

describe('an element in a vendor file', () => {
  const emptyProject = (): OpenPLCStore => projectWith([])
  const portWith = (fileName: string, content: string) =>
    ({
      pickElementImportFile: jest.fn(() => Promise.resolve({ success: true, content, fileName })),
    }) as unknown as ProjectPort

  it('comes from an L5X file as a function block', async () => {
    const l5x = `<?xml version="1.0" encoding="UTF-8"?>
<RSLogix5000Content SchemaRevision="1.0" TargetName="Seal" TargetType="AddOnInstructionDefinition">
<Controller Use="Context" Name="c">
<AddOnInstructionDefinitions>
<AddOnInstructionDefinition Use="Target" Name="Seal">
<Parameters>
<Parameter Name="Start" Usage="Input" DataType="BOOL"/>
<Parameter Name="Run" Usage="Output" DataType="BOOL"/>
</Parameters>
<Routines>
<Routine Name="Logic" Type="ST"><STContent><Line Number="0"><![CDATA[Run := Start OR Run;]]></Line></STContent></Routine>
</Routines>
</AddOnInstructionDefinition>
</AddOnInstructionDefinitions>
</Controller>
</RSLogix5000Content>`
    const store = emptyProject()
    const result = await executeImportElements(store, portWith('seal.L5X', l5x))
    expect(result.added).toEqual(['Seal'])
    const imported = store.getState().project.data.pous.find((p) => p.name === 'Seal')
    expect(imported?.pouType).toBe('function-block')
    expect(imported?.body.value).toContain('Run := Start OR Run;')
  })

  it('comes from a SimaticML file as a function block', async () => {
    const simaticml = `<?xml version="1.0" encoding="utf-8"?>
<Document>
<Engineering version="V19" />
<SW.Blocks.FB ID="0">
<AttributeList>
<Interface><Sections xmlns="http://www.siemens.com/automation/Openness/SW/Interface/v5">
<Section Name="Input"><Member Name="Start" Datatype="Bool" /></Section>
<Section Name="Output"><Member Name="Run" Datatype="Bool" /></Section>
</Sections></Interface>
<Name>Seal</Name>
<Number>1</Number>
<ProgrammingLanguage>SCL</ProgrammingLanguage>
</AttributeList>
</SW.Blocks.FB>
</Document>`
    const store = emptyProject()
    const result = await executeImportElements(store, portWith('Seal.xml', simaticml))
    expect(result.added).toEqual(['Seal'])
    expect(store.getState().project.data.pous.find((p) => p.name === 'Seal')?.pouType).toBe('function-block')
  })
})
