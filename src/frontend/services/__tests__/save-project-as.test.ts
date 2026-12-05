/**
 * Giving a project a new home.
 *
 * The ordering is the substance here. A project retrieved from a device refuses
 * a user save and points at Save As, so Save As is the only way out for it --
 * which means a failed one must leave that refusal intact. Adopting the
 * destination before the write succeeds would clear the very marker protecting
 * the project, and leave it pointing at a directory that does not contain it.
 */

import type { PlatformCapabilities } from '../../../middleware/shared/ports/platform-capabilities'
import type { ProjectPort } from '../../../middleware/shared/ports/project-port'
import * as schematicProject from '../../../ioloom/seams/schematic-project'
import type { OpenPLCStore } from '../../store'
import { createPouObject } from '../../store/slices/shared/utils'
import { createTestStore } from '../../store/testing'
import { executeSaveProjectAs } from '../save-project-as'

const capabilities = { isNativeApplication: true } as PlatformCapabilities

function makePort(overrides: Partial<ProjectPort> = {}): ProjectPort {
  return {
    pickPath: () => Promise.resolve({ success: true, path: '/chosen/place' }),
    saveProject: () => Promise.resolve({ success: true }),
    ...overrides,
  } as unknown as ProjectPort
}

let store: OpenPLCStore

const workspace = () => store.getState().workspace
const projectPath = () => store.getState().project.meta.path

beforeEach(() => {
  store = createTestStore()
  store.getState().workspaceActions.setIsEphemeralProject(true)
  store.getState().projectActions.updateMetaPath('/scratch/original')
})

it('writes the project to the chosen folder and adopts it', async () => {
  let written: { projectPath?: string } | undefined
  const port = makePort({
    saveProject: (files) => {
      written = files
      return Promise.resolve({ success: true })
    },
  })

  const result = await executeSaveProjectAs(store, port, capabilities)

  expect(result.success).toBe(true)
  expect(written?.projectPath).toBe('/chosen/place')
  expect(projectPath()).toBe('/chosen/place')
})

it('clears the ephemeral marker so an ordinary save works from then on', async () => {
  // The whole reason Save As exists for a retrieved project.
  await executeSaveProjectAs(store, makePort(), capabilities)
  expect(workspace().isEphemeralProject).toBe(false)
})

it('leaves everything untouched when the write fails', async () => {
  // Adopting the destination first would point the project at a folder that
  // does not contain it, and would drop the refusal that is protecting it.
  const port = makePort({
    saveProject: () => Promise.resolve({ success: false, error: 'disk full' }),
  })

  const result = await executeSaveProjectAs(store, port, capabilities)

  expect(result.success).toBe(false)
  expect(projectPath()).toBe('/scratch/original')
  expect(workspace().isEphemeralProject).toBe(true)
})

it('treats cancelling as an ordinary outcome, not a failure', async () => {
  const port = makePort({ pickPath: () => Promise.resolve({ success: false }) })

  const result = await executeSaveProjectAs(store, port, capabilities)

  expect(result.cancelled).toBe(true)
  expect(projectPath()).toBe('/scratch/original')
  expect(workspace().isEphemeralProject).toBe(true)
})

it('never carries deletions to the new location', async () => {
  // The destination is fresh. A deletion list from the old location would
  // remove files there that were never copied.
  let written: { deletions?: string[] } | undefined
  const port = makePort({
    saveProject: (files) => {
      written = files
      return Promise.resolve({ success: true })
    },
  })

  await executeSaveProjectAs(store, port, capabilities)

  expect(written?.deletions).toEqual([])
})

describe('replacing a project (upstream issue 1342)', () => {
  it('uses the Save As picker, which accepts the folder of a project, and not the New Project picker', async () => {
    const pickPath = jest.fn(() => Promise.resolve({ success: true, path: '/new/empty' }))
    const pickSaveAsPath = jest.fn(() => Promise.resolve({ success: true, path: '/projects/old', replacedFiles: [] }))
    let written: { projectPath?: string } | undefined
    const port = makePort({
      pickPath,
      pickSaveAsPath,
      saveProject: (files) => {
        written = files
        return Promise.resolve({ success: true })
      },
    })

    const result = await executeSaveProjectAs(store, port, capabilities)

    expect(result.success).toBe(true)
    expect(pickSaveAsPath).toHaveBeenCalledTimes(1)
    expect(pickPath).not.toHaveBeenCalled()
    expect(written?.projectPath).toBe('/projects/old')
    expect(projectPath()).toBe('/projects/old')
  })

  it('deletes the files of the replaced project that this project does not write', async () => {
    // The loader reads every POU file, so an old one left behind would merge into
    // this project on the next open.
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({ success: true, path: '/projects/old', replacedFiles: ['pous/programs/OldProgram.st'] }),
    })
    let written: { deletions?: string[] } | undefined
    port.saveProject = (files) => {
      written = files
      return Promise.resolve({ success: true })
    }

    await executeSaveProjectAs(store, port, capabilities)

    expect(written?.deletions).toEqual(['pous/programs/OldProgram.st'])
  })

  it('does not delete a file of the replaced project that this project writes again', async () => {
    const seeded = store
      .getState()
      .projectActions.createPou(createPouObject({ name: 'MainProgram', type: 'program', language: 'st' }))
    if (!seeded.ok) throw new Error('could not seed the POU')
    let written: { pouFiles?: Array<{ relativePath: string }>; deletions?: string[] } | undefined
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({
          success: true,
          path: '/projects/old',
          replacedFiles: ['pous/programs/MainProgram.st', 'pous/programs/OldProgram.st'],
        }),
      saveProject: (files) => {
        written = files
        return Promise.resolve({ success: true })
      },
    })

    await executeSaveProjectAs(store, port, capabilities)

    expect(written?.pouFiles?.map((file) => file.relativePath)).toContain('pous/programs/MainProgram.st')
    expect(written?.deletions).toEqual(['pous/programs/OldProgram.st'])
  })

  it('deletes the single loaded files of the replaced project that this project does not write', async () => {
    // A PLC project writes the two device files, and no library.json. The library.json of a
    // replaced library would turn the next open into a library, so it goes.
    let written: { deletions?: string[] } | undefined
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({
          success: true,
          path: '/projects/old',
          replacesProject: true,
          replacedFiles: ['library.json', 'devices/configuration.json', 'devices/pin-mapping.json'],
        }),
      saveProject: (files) => {
        written = files
        return Promise.resolve({ success: true })
      },
    })

    await executeSaveProjectAs(store, port, capabilities)

    expect(written?.deletions).toEqual(['library.json'])
  })

  it('tells the schematic save that it replaces a project, so the old schematic goes', async () => {
    const saveSchematicAs = jest.spyOn(schematicProject, 'saveSchematicAs').mockResolvedValue(null)
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({ success: true, path: '/projects/old', replacesProject: true, replacedFiles: [] }),
    })

    await executeSaveProjectAs(store, port, capabilities)

    expect(saveSchematicAs).toHaveBeenCalledWith('/projects/old', { replacesProject: true })
    saveSchematicAs.mockRestore()
  })

  it('does not tell the schematic save that it replaces a project for an empty folder', async () => {
    const saveSchematicAs = jest.spyOn(schematicProject, 'saveSchematicAs').mockResolvedValue(null)
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({ success: true, path: '/new/empty', replacesProject: false, replacedFiles: [] }),
    })

    await executeSaveProjectAs(store, port, capabilities)

    expect(saveSchematicAs).toHaveBeenCalledWith('/new/empty', { replacesProject: false })
    saveSchematicAs.mockRestore()
  })

  it('shows the refusal of a folder with unrelated files and writes nothing', async () => {
    const saveProject = jest.fn(() => Promise.resolve({ success: true }))
    const port = makePort({
      pickSaveAsPath: () =>
        Promise.resolve({ success: false, error: { title: 'Folder is not empty', description: 'Not a project.' } }),
      saveProject,
    })

    const result = await executeSaveProjectAs(store, port, capabilities)

    expect(result).toEqual({ success: false })
    expect(saveProject).not.toHaveBeenCalled()
    expect(projectPath()).toBe('/scratch/original')
  })

  it('treats a refused replacement as a cancel', async () => {
    const port = makePort({ pickSaveAsPath: () => Promise.resolve({ success: false }) })

    const result = await executeSaveProjectAs(store, port, capabilities)

    expect(result.cancelled).toBe(true)
    expect(projectPath()).toBe('/scratch/original')
  })
})

it('reports platforms that cannot choose a folder rather than failing silently', async () => {
  const port = makePort({ pickPath: undefined })
  const result = await executeSaveProjectAs(store, port, capabilities)
  expect(result.success).toBe(false)
  expect(workspace().isEphemeralProject).toBe(true)
})
