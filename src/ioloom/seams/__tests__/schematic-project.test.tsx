import { render, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'

import { createOpenPLCStore, OpenPLCStoreProvider, type OpenPLCStore } from '../../../frontend/store'
import { ids } from '../../model/ops'
import { ROOT_FILE, type SymbolCopy } from '../../model/schematic'
import { schematicStore } from '../../schematic/store'
import {
  isSchematicActive,
  openSchematicTab,
  saveSchematic,
  saveSchematicAs,
  SCHEMATIC_TAB_NAME,
  useSchematicProjectSync,
} from '../schematic-project'
import type { SchematicBridge } from '../schematic-preload'

const coil: SymbolCopy = { id: 'coil', source: { library: 'x', uuid: '{c}' }, xml: '<definition/>' }

function fakeBridge(files: Record<string, string> = {}): SchematicBridge & { save: jest.Mock; load: jest.Mock } {
  return {
    load: jest.fn(async () => files),
    save: jest.fn(async () => undefined),
    saveExport: jest.fn(async () => null),
    pdfFont: jest.fn(async () => undefined),
    openImport: jest.fn(async () => null),
    powerCycle: jest.fn(async () => false),
    onUndo: () => () => undefined,
    onRedo: () => () => undefined,
  }
}
const setBridge = (bridge: SchematicBridge) => {
  window.ioloom = { symbols: {} as never, schematic: bridge }
}
const draw = () => {
  const st = schematicStore.getState()
  st.ensureSheet()
  st.startPlacing({ symbol: coil, englishName: 'Coil' })
  st.placeAt({ x: 100, y: 100 })
}

let store: OpenPLCStore
let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  store = createOpenPLCStore()
  schematicStore.getState().open('/old', {})
})
afterEach(() => {
  delete window.ioloom
})

describe('the schematic and the project', () => {
  it('opens one schematic tab and knows when it is active', () => {
    openSchematicTab(store)
    openSchematicTab(store)
    expect(store.getState().tabs.filter((t) => t.name === SCHEMATIC_TAB_NAME)).toHaveLength(1)
    expect(isSchematicActive(store)).toBe(true)
  })

  it('saves a changed schematic with the project, and nothing when there is no change', async () => {
    const bridge = fakeBridge()
    setBridge(bridge)
    expect(await saveSchematic('/old')).toBeNull()
    expect(bridge.save).not.toHaveBeenCalled()
    draw()
    expect(await saveSchematic('/old')).toBeNull()
    expect(bridge.save).toHaveBeenCalledWith('/old', expect.objectContaining({ [ROOT_FILE]: expect.any(String) }))
    expect(schematicStore.getState().isDirty()).toBe(false)
  })

  it('does not save the schematic of a project with no folder', async () => {
    const bridge = fakeBridge()
    setBridge(bridge)
    draw()
    expect(await saveSchematic('')).toBeNull()
    expect(bridge.save).not.toHaveBeenCalled()
  })

  it('gives a message when the save fails', async () => {
    const bridge = fakeBridge()
    bridge.save.mockRejectedValue(new Error('disk full'))
    setBridge(bridge)
    draw()
    expect(await saveSchematic('/old')).toBe('The schematic was not saved. disk full')
    expect(schematicStore.getState().isDirty()).toBe(true)
  })

  it('writes the schematic into the new folder of Save As, and keeps it in the editor', async () => {
    const bridge = fakeBridge()
    setBridge(bridge)
    draw()
    expect(await saveSchematicAs('/new')).toBeNull()
    expect(bridge.save).toHaveBeenCalledWith('/new', expect.any(Object))
    expect(schematicStore.getState().projectPath).toBe('/new')
  })

  it('writes nothing for Save As of a project with no sheet into an empty folder', async () => {
    const bridge = fakeBridge()
    setBridge(bridge)
    expect(await saveSchematicAs('/new')).toBeNull()
    expect(bridge.save).not.toHaveBeenCalled()
  })

  it('writes an empty schematic when Save As replaces a project, so the old schematic goes', async () => {
    // Upstream issue 1342. The write removes each old sheet, symbol and tank file, and the
    // next open would load them into this project.
    const bridge = fakeBridge()
    setBridge(bridge)
    expect(await saveSchematicAs('/projects/old', { replacesProject: true })).toBeNull()
    expect(bridge.save).toHaveBeenCalledTimes(1)
    const [path, files] = bridge.save.mock.calls[0] as [string, Record<string, string>]
    expect(path).toBe('/projects/old')
    expect(JSON.parse(files[ROOT_FILE] ?? '{}')).toMatchObject({ sheets: [] })
    expect(Object.keys(files).some((name) => name.startsWith('sheets/'))).toBe(false)
  })

  it('loads the schematic of an opened project, and marks the project unsaved after a change', async () => {
    const bridge = fakeBridge({})
    setBridge(bridge)
    function Sync(): ReactElement {
      useSchematicProjectSync()
      return <div />
    }
    render(
      <OpenPLCStoreProvider store={store}>
        <Sync />
      </OpenPLCStoreProvider>,
    )
    store.getState().projectActions.updateMetaPath('/projects/demo')
    await waitFor(() => expect(schematicStore.getState().projectPath).toBe('/projects/demo'))
    expect(bridge.load).toHaveBeenCalledWith('/projects/demo')
    store.getState().workspaceActions.setEditingState('saved')
    draw()
    expect(store.getState().workspace.editingState).toBe('unsaved')
  })
})
