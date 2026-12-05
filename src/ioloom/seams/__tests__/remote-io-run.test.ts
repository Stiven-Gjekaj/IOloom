import { createOpenPLCStore, type OpenPLCStore } from '../../../frontend/store'
import type { DebuggerPort } from '../../../middleware/shared/ports/debugger-port'
import type { BoardInfo, PLCRemoteDevice, PLCVariable } from '../../../middleware/shared/ports/types'
import { createRemoteIoPort, remoteIoDebugKeys, remoteIoProblems, simulatorRemotePlan } from '../remote-io-run'

const global = (name: string, location: string): PLCVariable => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: 'BOOL' },
  location,
  documentation: '',
})

const m251: PLCRemoteDevice = {
  name: 'M251',
  protocol: 'modbus-tcp',
  modbusTcpConfig: {
    transport: 'tcp',
    host: '192.168.0.10',
    port: 502,
    timeout: 500,
    ioGroups: [
      {
        id: 'in',
        name: 'Inputs',
        functionCode: '1',
        cycleTime: 100,
        offset: '0',
        length: 1,
        errorHandling: 'keep-last-value',
        ioPoints: [{ id: 'p0', name: 'Start', type: 'BOOL', iecLocation: '%IX0.0' }],
      },
      {
        id: 'out',
        name: 'Lamps',
        functionCode: '15',
        cycleTime: 100,
        offset: '8',
        length: 2,
        errorHandling: 'keep-last-value',
        ioPoints: [
          { id: 'p1', name: 'Red', type: 'BOOL', iecLocation: '%QX0.0' },
          { id: 'p2', name: 'Green', type: 'BOOL', iecLocation: '%QX0.1' },
        ],
      },
    ],
  },
}

const board = (compiler: string): BoardInfo => ({ compiler, core: '', preview: '', specs: {} })

let store: OpenPLCStore
function setup(target: 'OpenPLC Simulator' | 'OpenPLC Runtime v4'): void {
  store = createOpenPLCStore()
  store.getState().projectActions.setGlobalVariables({
    variables: [global('Start', '%IX0.0'), global('Red', '%qx0.0')],
  })
  store.setState((s) => ({
    project: { ...s.project, data: { ...s.project.data, remoteDevices: [m251] } },
    deviceAvailableOptions: {
      ...s.deviceAvailableOptions,
      availableBoards: new Map([
        ['OpenPLC Simulator', board('simulator')],
        ['OpenPLC Runtime v4', board('openplc-compiler')],
      ]),
    },
    deviceDefinitions: {
      ...s.deviceDefinitions,
      configuration: { ...s.deviceDefinitions.configuration, deviceBoard: target },
    },
  }))
}

describe('the remote I/O seam', () => {
  it('runs the remote devices on the simulator only', () => {
    setup('OpenPLC Runtime v4')
    expect(simulatorRemotePlan(store.getState()).groups).toEqual([])
    expect(remoteIoDebugKeys(store.getState())).toEqual([])
    setup('OpenPLC Simulator')
    expect(simulatorRemotePlan(store.getState()).groups.map((g) => g.key)).toEqual(['M251/in', 'M251/out'])
  })

  it('polls the global variables of the outputs, and names each point with no global variable', () => {
    setup('OpenPLC Simulator')
    const state = store.getState()
    expect(remoteIoDebugKeys(state)).toEqual(['Config0:Red'])
    expect(remoteIoProblems(state, simulatorRemotePlan(state))).toEqual([
      'M251, Lamps: no global variable has the address %QX0.1.',
    ])
  })

  it('reads and forces the PLC variable at an address through the debugger', async () => {
    setup('OpenPLC Simulator')
    store.setState((s) => ({
      workspace: {
        ...s.workspace,
        debugBoolValues: new Map([['Config0:Red', '1']]),
        debugVariableIndexes: new Map([['Config0:Start', 4]]),
      },
    }))
    const setVariable = jest.fn().mockResolvedValue({ success: true })
    const port = createRemoteIoPort(store, { setVariable } as unknown as DebuggerPort)
    expect(port.read('%QX0.0')).toBe('1')
    expect(port.read('%QX0.1')).toBeUndefined()
    expect(await port.force('%IX0.0', 'TRUE')).toBeNull()
    expect(setVariable).toHaveBeenLastCalledWith(4, true, new Uint8Array([1]))
    expect(await port.force('%IX0.7', 'TRUE')).toBe('No global variable has the address %IX0.7.')
  })
})
