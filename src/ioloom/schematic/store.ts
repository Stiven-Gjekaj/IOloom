// The state of the schematic editor: the schematic with its undo history, the sheet on screen,
// the selection, the tool, and the clipboard. This file has no dependency on Node, Electron, or React.
import { createStore } from 'zustand/vanilla'

import { commit, type History, redo, startHistory, undo } from '../model/history'
import * as ops from '../model/ops'
import {
  emptySchematic,
  fromFiles,
  type Point,
  type Schematic,
  type SymbolCopy,
  type TitleBlock,
  toFiles,
  type WireEnd,
} from '../model/schematic'

export type Tool = 'select' | 'wire' | 'place'

/** The page of the editor: the sheets, the signal table, the plant, or the FMUs. */
export type Page = 'sheets' | 'signals' | 'plant' | 'fmu'

export interface Selection {
  placements: string[]
  wires: string[]
}

export interface PlaceRequest {
  symbol: SymbolCopy
  /** The English name of the symbol. It gives the letter of the designation. */
  englishName: string
}

export interface SchematicState {
  /** The folder of the open project, or null when no project is open. */
  projectPath: string | null
  history: History<Schematic>
  /** The schematic as it is on the disk. The editor has unsaved changes when the present one is different. */
  saved: Schematic
  sheetIndex: number
  selection: Selection
  tool: Tool
  placing: PlaceRequest | null
  /** The first end of the wire that the wire tool draws, and its bends. */
  wireStart: WireEnd | null
  wireBends: Point[]
  clipboard: ops.Clip | null
  /** A message for the user, such as a file that did not load. */
  message: string | null
  page: Page
  /** A placement that the view must show. The number changes for each new request. */
  focus: { placementId: string; seq: number } | null
}

const noSelection: Selection = { placements: [], wires: [] }

export interface SchematicActions {
  /** Opens the schematic of a project from its files. A file that is not valid gives a message and an empty schematic. */
  open(projectPath: string, files: Record<string, string>): void
  close(): void
  /** Gives the files of the present schematic. */
  files(): Record<string, string>
  /** Marks a schematic as the one on the disk. Give the schematic that was written, so a later edit stays unsaved. */
  markSaved(written: Schematic): void
  isDirty(): boolean
  /** Adds a first sheet when there is none. This is not a change: a project with no drawing stays unchanged. */
  ensureSheet(): void
  /** Applies an edit to the present schematic as one undo step. */
  apply(edit: (s: Schematic) => Schematic): void
  undo(): void
  redo(): void
  setSheet(index: number): void
  addSheet(): void
  deleteSheet(): void
  setTitleBlock(fields: Partial<TitleBlock>): void
  select(selection: Selection): void
  setTool(tool: Tool): void
  startPlacing(request: PlaceRequest): void
  placeAt(at: Point): void
  /** A click on a terminal with the wire tool: the first one starts a wire, the second one ends it. */
  wireTerminal(end: WireEnd): void
  wireBend(at: Point): void
  cancel(): void
  moveSelection(dx: number, dy: number): void
  rotateSelection(): void
  deleteSelection(): void
  copySelection(): void
  paste(): void
  align(mode: ops.AlignMode): void
  setDesignation(placementId: string, designation: string): void
  setDescription(deviceId: string, description: string): void
  setWireNumber(wireId: string, wireNumber: string): void
  setMessage(message: string | null): void
  setPage(page: Page): void
  /** Shows the first symbol of a device: its sheet, the selection, and the view. */
  showDevice(deviceId: string): void
}

export type SchematicStore = SchematicState & SchematicActions

/** The distance of a pasted copy from the original, so that the user sees it. */
export const PASTE_OFFSET: Point = { x: 20, y: 20 }

const initial = (): SchematicState => {
  const empty = emptySchematic()
  return {
    projectPath: null,
    history: startHistory(empty),
    saved: empty,
    sheetIndex: 0,
    selection: noSelection,
    tool: 'select',
    placing: null,
    wireStart: null,
    wireBends: [],
    clipboard: null,
    message: null,
    page: 'sheets',
    focus: null,
  }
}

export function createSchematicStore() {
  return createStore<SchematicStore>()((set, get) => {
    const present = (): Schematic => get().history.present
    const sheetId = (): string | null => present().sheets[get().sheetIndex]?.id ?? null
    const edit = (f: (s: Schematic, sheet: string) => Schematic): void => {
      const id = sheetId()
      if (id) get().apply((s) => f(s, id))
    }
    return {
      ...initial(),

      open(projectPath, files) {
        let schematic: Schematic
        let message: string | null = null
        try {
          schematic = fromFiles(files)
        } catch (e) {
          schematic = emptySchematic()
          message = `The schematic did not open. ${e instanceof Error ? e.message : String(e)}`
        }
        set({ ...initial(), projectPath, history: startHistory(schematic), saved: schematic, message })
      },

      close() {
        set(initial())
      },

      markSaved(written) {
        set({ saved: written })
      },

      files() {
        return toFiles(present())
      },

      isDirty() {
        return present() !== get().saved
      },

      ensureSheet() {
        const { history, saved } = get()
        if (history.present.sheets.length > 0) return
        const s = ops.addSheet(history.present).schematic
        // The present and the saved state move together, so this is not a change.
        set({ history: { ...history, present: s }, saved: history.present === saved ? s : saved, sheetIndex: 0 })
      },

      apply(f) {
        const { history } = get()
        const next = f(history.present)
        if (next === history.present) return
        const sheets = next.sheets.length
        set({ history: commit(history, next), sheetIndex: Math.min(get().sheetIndex, Math.max(0, sheets - 1)) })
      },

      undo() {
        const h = undo(get().history)
        set({
          history: h,
          selection: noSelection,
          sheetIndex: Math.min(get().sheetIndex, Math.max(0, h.present.sheets.length - 1)),
        })
      },

      redo() {
        const h = redo(get().history)
        set({
          history: h,
          selection: noSelection,
          sheetIndex: Math.min(get().sheetIndex, Math.max(0, h.present.sheets.length - 1)),
        })
      },

      setSheet(index) {
        if (index < 0 || index >= present().sheets.length) return
        set({ sheetIndex: index, selection: noSelection, wireStart: null, wireBends: [] })
      },

      addSheet() {
        const r = ops.addSheet(present())
        get().apply(() => r.schematic)
        set({ sheetIndex: r.schematic.sheets.length - 1, selection: noSelection })
      },

      deleteSheet() {
        edit((s, id) => ops.deleteSheet(s, id))
        set({ selection: noSelection })
      },

      setTitleBlock(fields) {
        edit((s, id) => ops.setTitleBlock(s, id, fields))
      },

      select(selection) {
        set({ selection })
      },

      setTool(tool) {
        set({ tool, wireStart: null, wireBends: [], placing: tool === 'place' ? get().placing : null })
      },

      startPlacing(request) {
        set({ tool: 'place', placing: request, wireStart: null, wireBends: [] })
      },

      placeAt(at) {
        const { placing } = get()
        const id = sheetId()
        if (!placing || !id) return
        const r = ops.placeSymbol(present(), id, placing.symbol, at, placing.englishName)
        get().apply(() => r.schematic)
        set({ tool: 'select', placing: null, selection: { placements: [r.placementId], wires: [] } })
      },

      wireTerminal(end) {
        const { wireStart, wireBends } = get()
        const id = sheetId()
        if (!id) return
        if (!wireStart) {
          set({ tool: 'wire', wireStart: end, wireBends: [] })
          return
        }
        const r = ops.addWire(present(), id, wireStart, end, wireBends)
        if (r) {
          get().apply(() => r.schematic)
          set({ selection: { placements: [], wires: [r.wireId] } })
        }
        set({ wireStart: null, wireBends: [] })
      },

      wireBend(at) {
        if (get().wireStart) set({ wireBends: [...get().wireBends, at] })
      },

      cancel() {
        const { tool, wireStart } = get()
        if (tool === 'wire' && wireStart) set({ wireStart: null, wireBends: [] })
        else set({ tool: 'select', placing: null, wireStart: null, wireBends: [], selection: noSelection })
      },

      moveSelection(dx, dy) {
        const { placements } = get().selection
        if (placements.length) edit((s, id) => ops.movePlacements(s, id, placements, dx, dy))
      },

      rotateSelection() {
        const { placements } = get().selection
        if (placements.length) edit((s, id) => ops.rotatePlacements(s, id, placements))
      },

      deleteSelection() {
        const { placements, wires } = get().selection
        if (placements.length || wires.length) edit((s, id) => ops.deleteItems(s, id, placements, wires))
        set({ selection: noSelection })
      },

      copySelection() {
        const id = sheetId()
        const { placements } = get().selection
        if (id && placements.length) set({ clipboard: ops.copyItems(present(), id, placements) })
      },

      paste() {
        const { clipboard } = get()
        const id = sheetId()
        if (!clipboard || !id || clipboard.placements.length === 0) return
        const r = ops.pasteClip(present(), id, clipboard, PASTE_OFFSET)
        get().apply(() => r.schematic)
        // The next paste goes one step further, so the copies do not lie on each other.
        const moved = ops.copyItems(r.schematic, id, r.placementIds)
        set({ selection: { placements: r.placementIds, wires: [] }, clipboard: moved })
      },

      align(mode) {
        const { placements } = get().selection
        edit((s, id) => ops.alignPlacements(s, id, placements, mode))
      },

      setDesignation(placementId, designation) {
        get().apply((s) => ops.setDesignation(s, placementId, designation))
      },

      setDescription(deviceId, description) {
        get().apply((s) => ops.setDescription(s, deviceId, description))
      },

      setWireNumber(wireId, wireNumber) {
        edit((s, id) => ops.setWireNumber(s, id, wireId, wireNumber))
      },

      setMessage(message) {
        set({ message })
      },

      setPage(page) {
        set({ page })
      },

      showDevice(deviceId) {
        const sheets = present().sheets
        const sheetIndex = sheets.findIndex((sh) => sh.placements.some((p) => p.deviceId === deviceId))
        if (sheetIndex < 0) return
        const placement = sheets[sheetIndex].placements.find((p) => p.deviceId === deviceId)!
        set({
          page: 'sheets',
          sheetIndex,
          tool: 'select',
          placing: null,
          wireStart: null,
          wireBends: [],
          selection: { placements: [placement.id], wires: [] },
          focus: { placementId: placement.id, seq: (get().focus?.seq ?? 0) + 1 },
        })
      },
    }
  })
}

/** The one editor store of the window. */
export const schematicStore = createSchematicStore()
