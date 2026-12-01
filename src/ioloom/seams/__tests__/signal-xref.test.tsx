import { act, fireEvent, render, screen } from '@testing-library/react'

import { createOpenPLCStore, type OpenPLCStore, OpenPLCStoreProvider } from '../../../frontend/store'
import { ids } from '../../model/ops'
import type { SymbolCopy } from '../../model/schematic'
import { addSignal, linkFieldDevice } from '../../model/signals'
import { schematicStore } from '../../schematic/store'
import { SCHEMATIC_TAB_NAME } from '../schematic-project'
import { SignalCrossReference } from '../signal-xref'

const button: SymbolCopy = { id: 'b', source: { library: 'x', uuid: 'b' }, xml: '<definition/>' }

let store: OpenPLCStore
let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  store = createOpenPLCStore()
  act(() => {
    const st = schematicStore.getState()
    st.open('/project', {})
    st.ensureSheet()
    st.addSheet()
    st.startPlacing({ symbol: button, englishName: 'Push button' })
    st.placeAt({ x: 300, y: 200 })
  })
})
const show = (name: string) =>
  render(
    <OpenPLCStoreProvider store={store}>
      <SignalCrossReference name={name} />
    </OpenPLCStoreProvider>,
  )

describe('the cross-reference of a rung element', () => {
  it('shows nothing for a variable with no signal device', () => {
    show('Start')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows the device of the signal, and opens the schematic there on a click', () => {
    act(() =>
      schematicStore.getState().apply((s) => {
        const r = addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' })
        return linkFieldDevice(r.schematic, r.signalId, s.devices[0].id)
      }),
    )
    act(() => schematicStore.getState().setSheet(0))
    show('START')
    const link = screen.getByRole('button', { name: '-S1 /2.3' })
    fireEvent.click(link)
    expect(store.getState().editor.meta.name).toBe(SCHEMATIC_TAB_NAME)
    expect(schematicStore.getState().sheetIndex).toBe(1)
    expect(schematicStore.getState().selection.placements).toHaveLength(1)
  })
})
