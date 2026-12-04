/**
 * Work item I4: a PLCopen export gives each global variable of a signal the comment of the signal
 * and its place in the schematic. The generator is mocked; the store and the schematic are real.
 */
import { startHistory } from '../../../ioloom/model/history'
import { emptySchematic } from '../../../ioloom/model/schematic'
import { schematicStore } from '../../../ioloom/schematic/store'
import type { ProjectPort } from '../../../middleware/shared/ports/project-port'
import { createTestStore } from '../../store/testing'
import { executeExportPlcopen } from '../export-actions'

const mockXmlGenerator = jest.fn()
jest.mock('../../../backend/shared/utils/PLC/plcopen-xml-generator', () => ({
  PlcopenXmlGenerator: (...args: unknown[]) => mockXmlGenerator(...args),
}))
jest.mock('../../utils/toast', () => ({ toast: jest.fn() }))

const variable = (name: string, documentation: string) => ({
  name,
  class: 'global' as const,
  type: { definition: 'base-type' as const, value: 'BOOL' as const },
  location: '%IX0.0',
  initialValue: null,
  documentation,
})

const signal = (id: string, name: string, comment: string, terminal: string, button: string) => ({
  id,
  name,
  dataType: 'BOOL' as const,
  direction: 'I' as const,
  comment,
  channel: { deviceId: 'card', terminal },
  fieldDevice: { deviceId: button },
})

afterEach(() => schematicStore.getState().open('', {}))

it('gives a global variable of a signal the comment of the signal and its place', async () => {
  mockXmlGenerator.mockReturnValue({ ok: true, message: 'ok', data: '<project/>' })
  const store = createTestStore()
  store.setState({
    project: {
      meta: { name: 'Plant', type: 'plc-project', path: '/p' },
      data: {
        dataTypes: [],
        pous: [],
        configurations: {
          resource: {
            tasks: [],
            instances: [],
            globalVariables: [variable('Start', ''), variable('Spare', 'Not wired')],
          },
        },
        globalVariableLists: [{ name: 'GVL', variables: [variable('Stop', '')] }],
      },
    },
  })
  schematicStore.setState({
    history: startHistory({
      ...emptySchematic(),
      devices: [
        { id: 'card', designation: '-A1', description: '' },
        { id: 'b1', designation: '-S1', description: '' },
        { id: 'b2', designation: '-S2', description: '' },
      ],
      signals: [
        signal('g1', 'Start', 'Start push button', 'DI0', 'b1'),
        signal('g2', 'Stop', 'Stop push button', 'DI1', 'b2'),
      ],
    }),
  })
  const port = { exportPlcopenFile: jest.fn().mockResolvedValue({ success: true }) } as unknown as ProjectPort

  await executeExportPlcopen(store, port)

  const [schemaData, options] = mockXmlGenerator.mock.calls[0] as [
    { configuration: { resource: { globalVariables: { documentation: string }[] } } },
    { globalVariableLists: { variables: { documentation: string }[] }[] },
  ]
  expect(schemaData.configuration.resource.globalVariables.map((v) => v.documentation)).toEqual([
    'Start push button (-S1 at -A1 DI0)',
    'Not wired',
  ])
  expect(options.globalVariableLists[0].variables[0].documentation).toBe('Stop push button (-S2 at -A1 DI1)')
})
