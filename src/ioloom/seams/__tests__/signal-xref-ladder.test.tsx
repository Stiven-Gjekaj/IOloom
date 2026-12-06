import {
  boolVariable,
  seriesRung,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/rung-builder'
import {
  answerScopeQueriesFrom,
  installLadderScreen,
  ladderStore,
  nodeElement,
  renderLadder,
} from '@root/backend/shared/transpilers/st-transpiler/__tests__/ld-relayout-corpus/ladder-screen'
import { act } from '@testing-library/react'

import { ids } from '../../model/ops'
import type { SymbolCopy } from '../../model/schematic'
import { addSignal, linkFieldDevice } from '../../model/signals'
import { schematicStore } from '../../schematic/store'

installLadderScreen()

const POU = 'main'
const button: SymbolCopy = { id: 'b', source: { library: 'x', uuid: 'b' }, xml: '<definition/>' }

beforeEach(() => {
  let n = 0
  ids.next = () => `id${++n}`
  act(() => {
    const st = schematicStore.getState()
    st.open('/project', {})
    st.ensureSheet()
    st.startPlacing({ symbol: button, englishName: 'Push button' })
    st.placeAt({ x: 300, y: 200 })
    st.apply((s) => {
      const r = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
      return linkFieldDevice(r.schematic, r.signalId, s.devices[0].id)
    })
  })
})

describe('the cross-reference in a ladder rung', () => {
  it('shows the device of the signal under its contact, and nothing under a coil with no device', async () => {
    const rung = seriesRung('rung_xref', [
      { kind: 'contact', id: 'start', name: 'Start' },
      { kind: 'coil', id: 'motor', name: 'Motor' },
    ])
    const store = ladderStore([{ name: POU, variables: [boolVariable('Start'), boolVariable('Motor')], rungs: [rung] }])
    answerScopeQueriesFrom(store)
    const { container } = await renderLadder(store, POU)
    const reference = (id: string) => nodeElement(container, id).querySelector('[data-cross-reference]')
    expect({ contact: reference('start')?.textContent, coil: reference('motor') }).toEqual({
      contact: '-S1 /1.3',
      coil: null,
    })
  })
})
