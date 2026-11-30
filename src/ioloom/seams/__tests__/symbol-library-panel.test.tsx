import '@testing-library/jest-dom'

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { createOpenPLCStore, OpenPLCStoreProvider, type OpenPLCStore } from '../../../frontend/store'
import type { SymbolLibraryApi } from '../../library/api'
import { schematicStore } from '../../schematic/store'
import { SCHEMATIC_TAB_NAME } from '../schematic-project'
import { SymbolLibraryPanel } from '../symbol-library-panel'

const xml =
  `<definition type="element" width="20" height="20" hotspot_x="10" hotspot_y="10"><uuid uuid="{k}"/>` +
  `<names><name lang="en">Contactor</name></names><description/></definition>`

function fakeApi(): SymbolLibraryApi {
  return {
    list: jest.fn(async () => ({
      entries: [{ id: 'qet/relays/k.elmt', uuid: '{k}', names: { en: 'Contactor' }, category: ['QElectroTech'] }],
      errors: [],
    })),
    svg: jest.fn(async () => '<svg/>'),
    xml: jest.fn(async () => xml),
    importFile: jest.fn(async () => null),
    importFolder: jest.fn(async () => null),
  }
}

let store: OpenPLCStore
const renderPanel = () =>
  render(
    <OpenPLCStoreProvider store={store}>
      <SymbolLibraryPanel />
    </OpenPLCStoreProvider>,
  )

beforeEach(() => {
  store = createOpenPLCStore()
  schematicStore.getState().open('/project', {})
})
afterEach(() => {
  delete window.ioloom
})

describe('SymbolLibraryPanel', () => {
  it('shows nothing when the IOloom API is not there', () => {
    const { container } = renderPanel()
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the library browser with the API of the window', async () => {
    window.ioloom = { symbols: fakeApi() }
    renderPanel()
    expect(await screen.findByText('Contactor')).toBeInTheDocument()
  })

  it('opens the schematic tab', async () => {
    window.ioloom = { symbols: fakeApi() }
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Open schematic' }))
    expect(store.getState().editor.type).toBe('ioloom-schematic')
    expect(store.getState().tabs.map((t) => t.name)).toContain(SCHEMATIC_TAB_NAME)
  })

  it('starts to place a picked symbol on the schematic, with a project copy of the element', async () => {
    window.ioloom = { symbols: fakeApi() }
    renderPanel()
    await userEvent.click(await screen.findByRole('button', { name: 'Place Contactor' }))
    await waitFor(() => expect(schematicStore.getState().tool).toBe('place'))
    const placing = schematicStore.getState().placing
    expect(placing?.englishName).toBe('Contactor')
    expect(placing?.symbol).toMatchObject({ source: { library: 'qet/relays/k.elmt', uuid: '{k}' }, xml })
    expect(store.getState().editor.type).toBe('ioloom-schematic')
    expect(schematicStore.getState().history.present.sheets).toHaveLength(1)
  })
})
