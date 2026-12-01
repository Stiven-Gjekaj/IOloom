import { createOpenPLCStore, type OpenPLCStore } from '../../../frontend/store'
import { createProgramHost } from '../program-host'

let store: OpenPLCStore
beforeEach(() => {
  store = createOpenPLCStore()
  store.getState().fileActions.addFile({ name: 'Resource', type: 'resource', filePath: 'Resource' })
  store.getState().pouActions.create({ type: 'program', name: 'main', language: 'st' })
})
const globals = () => store.getState().project.data.configurations.resource.globalVariables
const bool = (name: string) => ({
  name,
  class: 'global',
  type: { definition: 'base-type', value: 'BOOL' },
  location: '%IX0.0',
  documentation: 'Start button',
})

describe('the program host of the signal table', () => {
  it('adds global variables and marks the resource as not saved', () => {
    const host = createProgramHost(store)
    expect(host.addGlobals([bool('Start')])).toBeNull()
    expect(globals().map((g) => [g.name, g.location, g.documentation])).toEqual([['Start', '%IX0.0', 'Start button']])
    expect(store.getState().fileActions.getSavedState({ name: 'Resource' })).toBe(false)
  })

  it('changes the address of a global variable, and names a variable that is not there', () => {
    const host = createProgramHost(store)
    host.addGlobals([bool('Start')])
    expect(host.setGlobal('START', { location: '%IX0.3' })).toBeNull()
    expect(globals()[0].location).toBe('%IX0.3')
    expect(host.setGlobal('Stop', { location: '%IX0.4' })).toBe('There is no global variable Stop.')
  })

  it('opens a use in its POU at its line', () => {
    const host = createProgramHost(store)
    host.openUse({ pou: 'main', language: 'st', line: 3, column: 5 })
    const st = store.getState()
    expect(st.editor.meta.name).toBe('main')
    expect(st.tabs.some((t) => t.name === 'main')).toBe(true)
    expect(st.editorActions.getEditorFromEditors('main')?.cursorPosition).toMatchObject({ lineNumber: 3, column: 5 })
  })
})
