// The program as the schematic editor sees it: the global variables, the POUs, and the diagrams.
// A seam keeps it up to date. The signal table, the cross-references, and the checks read it.
// This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import type { Program } from '../program/program'

export interface ProgramViewState {
  /** The program of the open project, or null when no project is open. */
  program: Program | null
}

export const emptyProgram = (): Program => ({ globals: [], pous: [], ladderFlows: [], fbdFlows: [] })

export const programView = createStore<ProgramViewState>()(() => ({ program: null }))
