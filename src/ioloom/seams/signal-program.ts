// Seam: the signals and the program. A signal and its global variable have the same name. When
// one of the two gets a new name, the other one follows, with each use in the program. The undo
// of either side goes back the same way.
import type { Node } from '@xyflow/react'
import { useEffect } from 'react'

import { type OpenPLCStore, type RootState, useOpenPLCStoreApi } from '../../frontend/store'
import type { PLCBody, PLCVariable } from '../../middleware/shared/ports/types'
import { boardView } from '../hardware/board-view'
import { availableBoards } from '../hardware/boards'
import { renameSignalNamed, signalRenames } from '../model/signals'
import { globalNamed, globalRenames, type Program, renameGlobal } from '../program/program'
import { programView } from '../schematic/program-view'
import { schematicStore } from '../schematic/store'

/** The program parts of the store, as IOloom reads them. */
export function readProgram(state: RootState): Program {
  return {
    globals: state.project.data.configurations.resource.globalVariables,
    pous: state.project.data.pous,
    ladderFlows: state.ladderFlows,
    fbdFlows: state.fbdFlows,
  }
}

/**
 * Renames a global variable and each use of it in the store, and marks each changed file as not
 * saved. Gives the names of the changed POUs.
 */
export function renameInProgram(store: OpenPLCStore, from: string, to: string): string[] {
  const state = store.getState()
  const before = readProgram(state)
  const { program: after, pous, globalRenamed } = renameGlobal(before, from, to)
  const { projectActions, ladderFlowActions, fbdFlowActions, sharedWorkspaceActions } = state
  if (globalRenamed) {
    projectActions.setGlobalVariables({ variables: after.globals as unknown as PLCVariable[] })
    sharedWorkspaceActions.handleFileAndWorkspaceSavedState('Resource')
  }
  for (const name of pous) {
    const oldPou = before.pous.find((p) => p.name === name)
    const newPou = after.pous.find((p) => p.name === name)
    if (!oldPou || !newPou) continue
    if (newPou.interface !== oldPou.interface) {
      projectActions.setPouVariables({
        pouName: name,
        variables: (newPou.interface?.variables ?? []) as unknown as PLCVariable[],
      })
      projectActions.regeneratePouVariablesText(name)
    }
    if (newPou.body !== oldPou.body) projectActions.updatePou({ name, content: newPou.body as unknown as PLCBody })
    const oldLadder = before.ladderFlows.find((f) => f.name === name)
    const newLadder = after.ladderFlows.find((f) => f.name === name)
    if (oldLadder && newLadder && oldLadder !== newLadder) {
      const updates = newLadder.rungs.flatMap((r, i) =>
        r === oldLadder.rungs[i]
          ? []
          : r.nodes
              .filter((n, k) => n !== oldLadder.rungs[i].nodes[k])
              .map((n) => ({ node: n as unknown as Node, nodeId: n.id, rungId: r.id, editorName: name })),
      )
      if (updates.length > 0) ladderFlowActions.updateNodes(updates)
    }
    const oldFbd = before.fbdFlows.find((f) => f.name === name)
    const newFbd = after.fbdFlows.find((f) => f.name === name)
    if (oldFbd && newFbd && oldFbd !== newFbd) {
      const updates = newFbd.rung.nodes
        .filter((n, k) => n !== oldFbd.rung.nodes[k])
        .map((n) => ({ node: n as unknown as Node, nodeId: n.id, editorName: name }))
      if (updates.length > 0) fbdFlowActions.updateNodes(updates)
    }
    sharedWorkspaceActions.handleFileAndWorkspaceSavedState(name)
  }
  return pous
}

/**
 * Keeps the names of the signals and of the global variables the same, and keeps the program
 * view of the schematic editor up to date. Mount it once.
 */
export function useSignalProgramSync(): void {
  const store = useOpenPLCStoreApi()
  useEffect(() => {
    // A change that this hook makes must not come back to it as a new rename.
    let busy = false
    const publish = (state: RootState) => {
      programView.setState({ program: state.project.meta.path ? readProgram(state) : null })
      boardView.setState({ boards: availableBoards(state.deviceDefinitions.pinMapping.pinsByBoard) })
    }
    publish(store.getState())

    const stopProgram = store.subscribe((state, prev) => {
      if (
        state.project.data !== prev.project.data ||
        state.ladderFlows !== prev.ladderFlows ||
        state.fbdFlows !== prev.fbdFlows ||
        state.project.meta.path !== prev.project.meta.path ||
        state.deviceDefinitions.pinMapping.pinsByBoard !== prev.deviceDefinitions.pinMapping.pinsByBoard
      )
        publish(state)
      if (busy || state.project.meta.path !== prev.project.meta.path) return
      const changes = globalRenames(readProgram(prev).globals, readProgram(state).globals)
      if (changes.length === 0) return
      busy = true
      try {
        for (const { from, to } of changes) {
          const s = schematicStore.getState().history.present
          if (!s.signals.some((g) => g.name.toLowerCase() === from.toLowerCase())) continue
          // The global table renamed a variable of a signal: the signal follows, and so does each use.
          renameInProgram(store, from, to)
          schematicStore.getState().apply((x) => renameSignalNamed(x, from, to))
        }
      } finally {
        busy = false
      }
    })

    const stopSchematic = schematicStore.subscribe((state, prev) => {
      if (busy || state.projectPath !== prev.projectPath || state.history === prev.history) return
      const changes = signalRenames(prev.history.present.signals, state.history.present.signals)
      if (changes.length === 0) return
      busy = true
      try {
        for (const { from, to } of changes) {
          const program = readProgram(store.getState())
          const sameVariable = from.toLowerCase() === to.toLowerCase()
          if (globalNamed(program, from) && (sameVariable || !globalNamed(program, to)))
            renameInProgram(store, from, to)
        }
      } finally {
        busy = false
      }
    })
    return () => {
      stopProgram()
      stopSchematic()
    }
  }, [store])
}
