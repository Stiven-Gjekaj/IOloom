import { render } from '@testing-library/react'
import type { ReactElement } from 'react'

import { createOpenPLCStore, type OpenPLCStore, OpenPLCStoreProvider } from '../../../frontend/store'
import type { PLCVariable } from '../../../middleware/shared/ports/types'
import { ids } from '../../model/ops'
import { addSignal } from '../../model/signals'
import { programView } from '../../schematic/program-view'
import { schematicStore } from '../../schematic/store'
import { readProgram, renameInProgram, useSignalProgramSync } from '../signal-program'

const bool = (name: string, cls?: PLCVariable['class']): PLCVariable => ({
  name,
  ...(cls ? { class: cls } : {}),
  type: { definition: 'base-type', value: 'BOOL' },
  location: '',
  documentation: '',
})

// A project with the global Start, a ladder program that uses it in a contact, and an ST program.
function load(store: OpenPLCStore): void {
  const created = store.getState().pouActions.create({ type: 'program', name: 'main', language: 'ld' })
  expect(created.ok).toBe(true)
  store.getState().pouActions.create({ type: 'program', name: 'calc', language: 'st' })
  const st = store.getState()
  st.fileActions.addFile({ name: 'Resource', type: 'resource', filePath: 'Resource' })
  st.projectActions.setGlobalVariables({ variables: [bool('Start'), bool('Motor')] })
  st.projectActions.setPouVariables({ pouName: 'main', variables: [bool('Start', 'external')] })
  st.projectActions.setPouVariables({ pouName: 'calc', variables: [bool('Start', 'external')] })
  st.projectActions.updatePou({ name: 'calc', content: { language: 'st', value: 'Motor := Start; (* Start *)' } })
  store.setState((s) => ({
    project: { ...s.project, meta: { ...s.project.meta, path: '/project' } },
    ladderFlows: s.ladderFlows.map((f) =>
      f.name === 'main'
        ? {
            ...f,
            rungs: [
              {
                ...f.rungs[0],
                id: 'r1',
                nodes: [
                  {
                    id: 'c1',
                    type: 'contact',
                    position: { x: 0, y: 0 },
                    data: { variant: 'default', variable: { name: 'Start' } },
                  },
                ],
                edges: [],
              },
            ],
          }
        : f,
    ),
  }))
}

const contactName = (store: OpenPLCStore): string =>
  (store.getState().ladderFlows.find((f) => f.name === 'main')!.rungs[0].nodes[0].data.variable as { name: string })
    .name

let store: OpenPLCStore
let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  store = createOpenPLCStore()
  schematicStore.getState().open('/project', {})
})

describe('the rename in the program', () => {
  it('renames the global, the declarations, the ST text, and the ladder contact', () => {
    load(store)
    expect(renameInProgram(store, 'Start', 'StartPB')).toEqual(['main', 'calc'])
    const p = readProgram(store.getState())
    expect(p.globals.map((g) => g.name)).toEqual(['StartPB', 'Motor'])
    expect(p.pous.find((x) => x.name === 'calc')!.body.value).toBe('Motor := StartPB; (* Start *)')
    expect(p.pous.find((x) => x.name === 'main')!.interface!.variables[0].name).toBe('StartPB')
    expect(contactName(store)).toBe('StartPB')
    expect(store.getState().fileActions.getSavedState({ name: 'calc' })).toBe(false)
    expect(store.getState().workspace.editingState).toBe('unsaved')
  })
})

describe('the link of the signal names and the global names', () => {
  function Mount(): ReactElement | null {
    useSignalProgramSync()
    return null
  }
  const mount = () =>
    render(
      <OpenPLCStoreProvider store={store}>
        <Mount />
      </OpenPLCStoreProvider>,
    )
  const addStart = () => {
    const r = addSignal(schematicStore.getState().history.present, {
      name: 'Start',
      dataType: 'BOOL',
      direction: 'I',
      comment: '',
    })
    schematicStore.getState().apply(() => r.schematic)
    return r.signalId
  }

  it('renames the program when a signal gets a new name, and back on undo', () => {
    load(store)
    mount()
    const id = addStart()
    schematicStore.getState().apply((s) => ({
      ...s,
      signals: s.signals.map((g) => (g.id === id ? { ...g, name: 'StartPB' } : g)),
    }))
    expect(contactName(store)).toBe('StartPB')
    expect(readProgram(store.getState()).globals[0].name).toBe('StartPB')
    schematicStore.getState().undo()
    expect(contactName(store)).toBe('Start')
    expect(readProgram(store.getState()).globals[0].name).toBe('Start')
  })

  it('renames the signal and the uses when the global table renames the variable', () => {
    load(store)
    mount()
    addStart()
    store.getState().projectActions.updateVariable({ scope: 'global', rowId: 0, data: { name: 'Go' } })
    expect(schematicStore.getState().history.present.signals[0].name).toBe('Go')
    expect(contactName(store)).toBe('Go')
    // The schematic undo takes the program back too.
    schematicStore.getState().undo()
    expect(readProgram(store.getState()).globals[0].name).toBe('Start')
    expect(contactName(store)).toBe('Start')
  })

  it('does not touch a global variable that no signal has', () => {
    load(store)
    mount()
    store.getState().projectActions.updateVariable({ scope: 'global', rowId: 0, data: { name: 'Go' } })
    expect(contactName(store)).toBe('Start')
  })

  it('shows the program to the schematic editor', () => {
    load(store)
    mount()
    expect(programView.getState().program?.globals.map((g) => g.name)).toEqual(['Start', 'Motor'])
  })
})
