import type { PLCDataType, PLCPou } from '../../../../middleware/shared/ports/types'
import { doorChart } from '../../../../middleware/shared/utils/sfc/__tests__/fixtures/chart-builder'
import { createTestStore } from '../../../store/testing'
import { buildActiveIndexSet, type DebugPollingState } from '../../debug-polling-filter'
import type { DebugVariableEntry } from '../../debug-parser'
import { buildDebugVariableTreeMap } from '../../debugger-session'
import { sfcWatchedNames, withSfcDebugVariables } from '../debug'

const SYSTEM_LIBS = createTestStore().getState().libraries.system

const door: PLCPou = {
  name: 'Door',
  pouType: 'program',
  interface: {
    variables: [
      { name: 'X0', class: 'local', type: { definition: 'base-type', value: 'BOOL' }, location: '', documentation: '' },
    ],
  },
  body: { language: 'sfc', value: doorChart() },
  documentation: '',
}

const entry = (name: string, type: string, index: number): DebugVariableEntry => ({ name, type, index })

describe('SFC in a debug session', () => {
  it('gives each step flag and each transition condition a debug address', () => {
    const entries = [
      entry('INSTANCE0.X0', 'BOOL_ENUM', 0),
      entry('INSTANCE0.INIT.X', 'BOOL_ENUM', 1),
      entry('INSTANCE0.INIT.T', 'TIME_ENUM', 2),
      entry('INSTANCE0.HAP.X', 'BOOL_ENUM', 3),
      entry('INSTANCE0._SFC_C1', 'BOOL_ENUM', 4),
    ]

    const { treeMap } = buildDebugVariableTreeMap(
      [door],
      [{ name: 'INSTANCE0', task: 'task0', program: 'Door' }],
      entries,
      { dataTypes: [] as PLCDataType[], pous: [door] },
      SYSTEM_LIBS,
    )

    expect(treeMap.get('Door:X0')?.debugIndex).toBe(0)
    expect(treeMap.get('Door:Init.X')?.debugIndex).toBe(1)
    expect(treeMap.get('Door:Init.T')?.debugIndex).toBe(2)
    expect(treeMap.get('Door:Hap.X')?.debugIndex).toBe(3)
    expect(treeMap.get('Door:_SFC_C1')?.debugIndex).toBe(4)
  })

  it('polls the step flags and the conditions while the chart is the open editor', () => {
    const keys = [
      'Door:Init.X',
      'Door:Hap.X',
      'Door:Mbyll.X',
      'Door:_SFC_C1',
      'Door:_SFC_C2',
      'Door:_SFC_C3',
      'Door:Other',
    ]
    const allLeaves = new Map(keys.map((compositeKey, index) => [index, [{ compositeKey, type: 'BOOL' }]]))
    const state: DebugPollingState = {
      project: { data: { pous: [door] } },
      workspace: {
        debugVariableIndexes: new Map(keys.map((key, index) => [key, index])),
        debugForcedVariables: new Map(),
        debugPanelVisibleKeys: [],
        debugEditorViewport: null,
        debugGraphList: [],
        fbSelectedInstance: new Map(),
        fbDebugInstances: new Map(),
        debugHarness: null,
      },
      editor: { meta: { name: 'Door', language: 'sfc' } },
      ladderFlows: [],
      fbdFlows: [],
    }

    const { activeIndexes } = buildActiveIndexSet(state, allLeaves, null)

    expect(activeIndexes).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('names a step by <step>.X and a transition by its condition flag', () => {
    expect(sfcWatchedNames(doorChart()).map((watched) => watched.name)).toEqual([
      'Init.X',
      'Hap.X',
      'Mbyll.X',
      '_SFC_C1',
      '_SFC_C2',
      '_SFC_C3',
    ])
  })

  it('leaves the POUs alone when no POU holds a chart', () => {
    const st: PLCPou = { ...door, body: { language: 'st', value: '' } }
    const pous = [st]

    expect(withSfcDebugVariables(pous)).toBe(pous)
  })
})
