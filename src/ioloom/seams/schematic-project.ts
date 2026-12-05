// Seam: the schematic and the project. It opens the schematic tab, follows the open project, and
// saves the schematic with the project.
import { useEffect } from 'react'

import { type OpenPLCStore, useOpenPLCStoreApi } from '../../frontend/store'
import { isRemoteProjectPath } from '../../middleware/shared/ports/types'
import { schematicStore } from '../schematic/store'
import { useSchematicLiveSync } from './schematic-live'
import { useSignalProgramSync } from './signal-program'
import type {} from './symbol-library-preload'

export const SCHEMATIC_TAB_NAME = 'Schematic'

/** Opens the schematic tab, or shows it if it is open. */
export function openSchematicTab(store: OpenPLCStore): void {
  const { tabsActions, editorActions } = store.getState()
  tabsActions.updateTabs({ name: SCHEMATIC_TAB_NAME, path: '/schematic', elementType: { type: 'schematic' } })
  const existing = editorActions.getEditorFromEditors(SCHEMATIC_TAB_NAME)
  const model = existing ?? { type: 'ioloom-schematic' as const, meta: { name: SCHEMATIC_TAB_NAME } }
  if (!existing) editorActions.addModel(model)
  editorActions.setEditor(model)
}

/** True when the schematic tab is the active editor. The Undo of the Edit menu then goes to the schematic. */
export const isSchematicActive = (store: OpenPLCStore): boolean => store.getState().editor.type === 'ioloom-schematic'

/** True when the schematic has changes that are not saved. */
export const schematicHasUnsavedChanges = (): boolean => schematicStore.getState().isDirty()

// A project on this computer has a folder. A project on Autonomy Edge has none, so it has no schematic.
const hasFolder = (path: string): boolean => path !== '' && !isRemoteProjectPath(path)

/**
 * Writes the schematic into the project folder if it has changes. Gives null on success, or a
 * message. A project with no schematic writes nothing.
 */
export async function saveSchematic(projectPath: string): Promise<string | null> {
  const bridge = window.ioloom?.schematic
  const st = schematicStore.getState()
  if (!bridge || !st.isDirty() || !hasFolder(projectPath)) return null
  const written = st.history.present
  try {
    await bridge.save(projectPath, st.files())
    schematicStore.getState().markSaved(written)
    return null
  } catch (e) {
    return `The schematic was not saved. ${e instanceof Error ? e.message : String(e)}`
  }
}

/**
 * Writes the schematic into a new project folder for Save As. Gives null on success, or a message.
 * A project with no sheet writes nothing, except when it replaces a project (upstream issue 1342):
 * the write then removes the schematic of the old project, which the next open would load.
 */
export async function saveSchematicAs(
  projectPath: string,
  options: { replacesProject?: boolean } = {},
): Promise<string | null> {
  const bridge = window.ioloom?.schematic
  const st = schematicStore.getState()
  const empty = st.history.present.sheets.length === 0
  if (!bridge || (empty && !options.replacesProject) || !hasFolder(projectPath)) return null
  const written = st.history.present
  try {
    await bridge.save(projectPath, st.files())
    schematicStore.getState().markSaved(written)
    // The schematic now belongs to the new folder, so the project sync does not load it again.
    schematicStore.setState({ projectPath })
    return null
  } catch (e) {
    return `The schematic was not saved. ${e instanceof Error ? e.message : String(e)}`
  }
}

/**
 * Loads the schematic when a project opens, and clears it when the project closes. It also keeps
 * the signals and the program in step. Mount it once.
 */
export function useSchematicProjectSync(): void {
  const store = useOpenPLCStoreApi()
  useSignalProgramSync()
  useSchematicLiveSync()
  useEffect(() => {
    const follow = (path: string) => {
      const st = schematicStore.getState()
      if (path === st.projectPath) return
      if (!hasFolder(path)) {
        st.close()
        return
      }
      const bridge = window.ioloom?.schematic
      if (!bridge) return
      bridge.load(path).then(
        (files) => {
          if (store.getState().project.meta.path === path) schematicStore.getState().open(path, files)
        },
        (e: unknown) => {
          schematicStore.getState().open(path, {})
          schematicStore
            .getState()
            .setMessage(`The schematic did not open. ${e instanceof Error ? e.message : String(e)}`)
        },
      )
    }
    follow(store.getState().project.meta.path)
    const stopProject = store.subscribe((state, prev) => {
      if (state.project.meta.path !== prev.project.meta.path) follow(state.project.meta.path)
    })
    // A change of the schematic is a change of the project: the title shows it, and a close or a quit asks to save.
    const stopSchematic = schematicStore.subscribe(() => {
      const { workspace, workspaceActions } = store.getState()
      if (schematicStore.getState().isDirty() && workspace.editingState !== 'unsaved')
        workspaceActions.setEditingState('unsaved')
    })
    return () => {
      stopProject()
      stopSchematic()
    }
  }, [store])
}
