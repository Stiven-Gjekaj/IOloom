// The boards that the schematic editor can link the PLC I/O cards to. A seam keeps the list up to
// date with the pin map of the project. This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import { type BoardMap, COURSE_BOARDS } from './boards'

export interface BoardViewState {
  boards: readonly BoardMap[]
}

export const boardView = createStore<BoardViewState>()(() => ({ boards: COURSE_BOARDS }))
