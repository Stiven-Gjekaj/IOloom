import { act, render } from '@testing-library/react'
import type { ReactElement } from 'react'

import { createOpenPLCStore, type OpenPLCStore, OpenPLCStoreProvider } from '../../../frontend/store'
import type { DebuggerPort } from '../../../middleware/shared/ports/debugger-port'
import type { PLCVariable } from '../../../middleware/shared/ports/types'
import { ids } from '../../model/ops'
import { newTank } from '../../model/plant'
import { addSignal } from '../../model/signals'
import { liveView } from '../../schematic/live'
import { addFault, clearFaults } from '../../schematic/plant-run'
import { schematicStore } from '../../schematic/store'
import {
  createLiveHost,
  liveValues,
  onSchematicSignalsChange,
  schematicDebugKeys,
  useSchematicLiveSync,
} from '../schematic-live'

const global = (name: string, type = 'BOOL'): PLCVariable => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: type },
  location: '',
  documentation: '',
})

let store: OpenPLCStore
let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  store = createOpenPLCStore()
  store.getState().projectActions.setGlobalVariables({
    variables: [global('Start'), global('Motor'), global('Level', 'INT')],
  })
  schematicStore.getState().open('/project', {})
  let s = schematicStore.getState().history.present
  for (const [name, dataType] of [
    ['start', 'BOOL'],
    ['Level', 'INT'],
    ['NoGlobal', 'BOOL'],
  ] as const)
    s = addSignal(s, { name, dataType, direction: 'I', comment: '' }).schematic
  schematicStore.getState().apply(() => s)
  liveView.setState({ online: false, values: new Map() })
})

const debugState = (bool: [string, string][], nonBool: [string, string][], forced: [string, boolean][] = []) =>
  store.setState((s) => ({
    workspace: {
      ...s.workspace,
      isDebuggerVisible: true,
      debugBoolValues: new Map(bool),
      debugNonBoolValues: new Map(nonBool),
      debugForcedVariables: new Map(forced),
      debugVariableIndexes: new Map([
        ['Config0:Start', 3],
        ['Config0:Level', 7],
      ]),
    },
  }))

describe('the live schematic seam', () => {
  it('polls the globals of the signals only while the schematic tab is the active editor', () => {
    expect(schematicDebugKeys(store.getState())).toEqual([])
    store.setState((s) => ({ editor: { ...s.editor, type: 'ioloom-schematic' } as typeof s.editor }))
    expect(schematicDebugKeys(store.getState())).toEqual(['Config0:Start', 'Config0:Level'])
  })

  it('polls the globals of the signals on each tab while the plant has a tank or a fault', () => {
    const changes = jest.fn()
    const stop = onSchematicSignalsChange(changes)
    act(() => schematicStore.getState().apply((x) => ({ ...x, tanks: [{ ...newTank('Tank'), id: 't' }] })))
    expect(schematicDebugKeys(store.getState())).toEqual(['Config0:Start', 'Config0:Level'])
    act(() => schematicStore.getState().apply((x) => ({ ...x, tanks: [] })))
    expect(schematicDebugKeys(store.getState())).toEqual([])
    addFault({ kind: 'tripped', deviceId: 'K1' })
    expect(schematicDebugKeys(store.getState())).toEqual(['Config0:Start', 'Config0:Level'])
    clearFaults()
    expect(changes).toHaveBeenCalledTimes(4)
    stop()
  })

  it('reads the values of the signals from the debug state, by the key of the global', () => {
    debugState([['Config0:Start', '1']], [['Config0:Level', '42']], [['Config0:Start', true]])
    expect([...liveValues(store.getState())]).toEqual([
      ['START', { value: '1', forced: true }],
      ['LEVEL', { value: '42', forced: false }],
    ])
  })

  it('keeps the live view up to date, and empties it when the debug session ends', () => {
    function Sync(): ReactElement {
      useSchematicLiveSync()
      return <div />
    }
    render(
      <OpenPLCStoreProvider store={store}>
        <Sync />
      </OpenPLCStoreProvider>,
    )
    expect(liveView.getState().online).toBe(false)
    act(() => debugState([['Config0:Start', '0']], []))
    expect(liveView.getState()).toEqual({ online: true, values: new Map([['START', { value: '0', forced: false }]]) })
    act(() => debugState([['Config0:Start', '1']], []))
    expect(liveView.getState().values.get('START')?.value).toBe('1')
    act(() => store.setState((s) => ({ workspace: { ...s.workspace, isDebuggerVisible: false } })))
    expect(liveView.getState()).toEqual({ online: false, values: new Map() })
  })

  it('forces and releases a signal through the debugger', async () => {
    debugState([], [])
    const setVariable = jest.fn().mockResolvedValue({ success: true })
    const host = createLiveHost(store, { setVariable } as unknown as DebuggerPort)
    expect(await host.force('start', 'TRUE')).toBeNull()
    expect(setVariable).toHaveBeenLastCalledWith(3, true, new Uint8Array([1]))
    expect(store.getState().workspace.debugForcedVariables.get('Config0:Start')).toBe(true)
    expect(await host.force('Level', '258')).toBeNull()
    expect(setVariable).toHaveBeenLastCalledWith(7, true, new Uint8Array([2, 1]))
    expect(await host.release('Start')).toBeNull()
    expect(setVariable).toHaveBeenLastCalledWith(3, false)
    expect(store.getState().workspace.debugForcedVariables.has('Config0:Start')).toBe(false)
  })

  it('puts a released input back to its rest value on a debugger that takes a plain write', async () => {
    debugState([], [])
    const setVariable = jest.fn().mockResolvedValue({ success: true })
    const writeVariable = jest.fn().mockResolvedValue({ success: true })
    const host = createLiveHost(store, { setVariable, writeVariable } as unknown as DebuggerPort)
    expect(await host.force('start', 'TRUE')).toBeNull()
    expect(await host.release('start')).toBeNull()
    expect(setVariable).toHaveBeenLastCalledWith(3, false)
    expect(writeVariable).toHaveBeenLastCalledWith(3, new Uint8Array([0]))
    expect(await host.release('Level')).toBeNull()
    expect(writeVariable).toHaveBeenLastCalledWith(7, new Uint8Array([0, 0]))

    // An output keeps the value that the program gives it.
    schematicStore.getState().apply((sc) => ({
      ...sc,
      signals: sc.signals.map((g) => (g.name === 'start' ? { ...g, direction: 'Q' as const } : g)),
    }))
    writeVariable.mockClear()
    expect(await host.release('start')).toBeNull()
    expect(writeVariable).not.toHaveBeenCalled()

    writeVariable.mockResolvedValue({ success: false })
    expect(await host.release('Level')).toBe('Level is released, but it keeps its last value.')
  })

  it('names a signal that it cannot force', async () => {
    debugState([], [])
    const setVariable = jest.fn().mockResolvedValue({ success: false })
    const host = createLiveHost(store, { setVariable } as unknown as DebuggerPort)
    expect(await host.force('NoGlobal', 'TRUE')).toBe('NoGlobal has no global variable.')
    expect(await host.force('Motor', 'TRUE')).toBe('The debugger does not know Motor.')
    expect(await host.force('Level', 'abc')).not.toBeNull()
    expect(await host.force('Start', 'TRUE')).toBe('The debugger did not force Start.')
    expect(store.getState().workspace.debugForcedVariables.size).toBe(0)
  })
})
