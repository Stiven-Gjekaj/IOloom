// The drawing operations of a sheet: the frame, the title block, the symbols, the designations,
// the wires, and the wire numbers. The SVG renderer and the PDF export draw the same operations,
// so the two give the same page. This file has no dependency on Node, Electron, or React.
import { wireNumbers } from '../model/nets'
import type { Placement, Point, Schematic, Sheet } from '../model/schematic'
import type { ElementSymbol } from '../qet/model'
import { boundsOf, type Rect, SHEET, sheetFrame, symbolOf, wireEnds, wirePath } from './geometry'

export type SheetOp =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number }
  | { kind: 'rect'; rect: Rect; width: number }
  | { kind: 'wire'; wireId: string; points: Point[] }
  | { kind: 'text'; x: number; y: number; size: number; text: string; anchor: 'start' | 'middle' | 'end' }
  | { kind: 'symbol'; placement: Placement; symbol: ElementSymbol }

/** The labels of the title block, in the order of its cells. */
export const TITLE_FIELDS = [
  ['title', 'Title'],
  ['project', 'Project'],
  ['drawnBy', 'Drawn by'],
  ['date', 'Date'],
  ['revision', 'Revision'],
  ['sheet', 'Sheet'],
] as const

export interface TitleCell {
  label: string
  value: string
  rect: Rect
}

/** The cells of the title block: the title over the full width, then two rows of cells. */
export function titleCells(sheet: Sheet, index: number, count: number, sheetLabel?: string): TitleCell[] {
  const tb = sheetFrame().titleBlock
  const values: Record<string, string> = { ...sheet.titleBlock, sheet: sheetLabel ?? `${index + 1} / ${count}` }
  const rowH = tb.height / 3
  const cells: TitleCell[] = [
    { label: 'Title', value: values.title, rect: { x: tb.x, y: tb.y, width: tb.width, height: rowH } },
  ]
  const rest = TITLE_FIELDS.slice(1)
  const perRow = Math.ceil(rest.length / 2)
  const w = tb.width / perRow
  rest.forEach(([key, label], i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    cells.push({
      label,
      value: values[key],
      rect: { x: tb.x + col * w, y: tb.y + rowH * (row + 1), width: w, height: rowH },
    })
  })
  return cells
}

/** The frame, the column and row labels, and the title block. The sheet label replaces "n / count". */
export function frameOps(sheet: Sheet, index: number, count: number, sheetLabel?: string): SheetOp[] {
  const fr = sheetFrame()
  const band = SHEET.band
  const ops: SheetOp[] = [
    { kind: 'rect', rect: fr.outer, width: 0.75 },
    { kind: 'rect', rect: fr.inner, width: 0.75 },
  ]
  const bottom = fr.outer.y + fr.outer.height
  const right = fr.outer.x + fr.outer.width
  for (const c of fr.columns) {
    ops.push({ kind: 'line', x1: c.x, y1: fr.outer.y, x2: c.x, y2: fr.inner.y, width: 0.5 })
    ops.push({ kind: 'line', x1: c.x, y1: fr.inner.y + fr.inner.height, x2: c.x, y2: bottom, width: 0.5 })
    ops.push({ kind: 'text', x: c.x + c.width / 2, y: fr.outer.y + band - 4, size: 8, text: c.label, anchor: 'middle' })
    ops.push({ kind: 'text', x: c.x + c.width / 2, y: bottom - 4, size: 8, text: c.label, anchor: 'middle' })
  }
  for (const r of fr.rows) {
    ops.push({ kind: 'line', x1: fr.outer.x, y1: r.y, x2: fr.inner.x, y2: r.y, width: 0.5 })
    ops.push({ kind: 'line', x1: fr.inner.x + fr.inner.width, y1: r.y, x2: right, y2: r.y, width: 0.5 })
    ops.push({
      kind: 'text',
      x: fr.outer.x + band / 2,
      y: r.y + r.height / 2 + 3,
      size: 8,
      text: r.label,
      anchor: 'middle',
    })
    ops.push({ kind: 'text', x: right - band / 2, y: r.y + r.height / 2 + 3, size: 8, text: r.label, anchor: 'middle' })
  }
  for (const c of titleCells(sheet, index, count, sheetLabel)) {
    ops.push({ kind: 'rect', rect: c.rect, width: 0.75 })
    ops.push({ kind: 'text', x: c.rect.x + 3, y: c.rect.y + 7, size: 5, text: c.label, anchor: 'start' })
    const size = c.label === 'Title' ? 11 : 8
    ops.push({ kind: 'text', x: c.rect.x + 3, y: c.rect.y + c.rect.height - 5, size, text: c.value, anchor: 'start' })
  }
  return ops
}

/** Where the designation of a placement goes: to the right of the top of its box. */
export const designationAnchor = (p: Placement, s: ElementSymbol): Point => {
  const b = boundsOf(p, s)
  return { x: b.x + b.width + 3, y: b.y + 9 }
}

/** The points of each wire of a sheet that has both ends, by wire ID. */
export function sheetWirePaths(s: Schematic, sheet: Sheet): Map<string, Point[]> {
  const placements = new Map(sheet.placements.map((p) => [p.id, p]))
  const symbolFor = (p: Placement): ElementSymbol | null => {
    const copy = s.symbols[p.symbolId]
    return copy ? symbolOf(copy) : null
  }
  const out = new Map<string, Point[]>()
  for (const w of sheet.wires) {
    const ends = wireEnds(w, placements, symbolFor)
    if (ends) out.set(w.id, wirePath(ends[0], ends[1], w.bends))
  }
  return out
}

/** Where the number of a wire goes: on its longest segment. */
export function wireNumberAnchor(path: Point[]): Point & { vertical: boolean } {
  let best = 1
  let bestLen = -1
  for (let i = 1; i < path.length; i++) {
    const len = Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y)
    if (len > bestLen) {
      best = i
      bestLen = len
    }
  }
  const a = path[best - 1]
  const b = path[best]
  const vertical = a.x === b.x
  return { x: (a.x + b.x) / 2 + (vertical ? 3 : 0), y: (a.y + b.y) / 2 + (vertical ? 3 : -3), vertical }
}

/** The symbols with their designations. */
export function placementOps(s: Schematic, sheet: Sheet): SheetOp[] {
  const designations = new Map(s.devices.map((d) => [d.id, d.designation]))
  const ops: SheetOp[] = []
  for (const p of sheet.placements) {
    const copy = s.symbols[p.symbolId]
    if (!copy) continue
    const symbol = symbolOf(copy)
    const a = designationAnchor(p, symbol)
    ops.push({ kind: 'symbol', placement: p, symbol })
    ops.push({ kind: 'text', x: a.x, y: a.y, size: 9, text: designations.get(p.deviceId) ?? '', anchor: 'start' })
  }
  return ops
}

/** The wires with their numbers. */
export function wireOps(s: Schematic, sheet: Sheet): SheetOp[] {
  const numbers = wireNumbers(s)
  const ops: SheetOp[] = []
  for (const [wireId, points] of sheetWirePaths(s, sheet)) {
    ops.push({ kind: 'wire', wireId, points })
    const n = numbers.get(wireId)
    if (n) {
      const a = wireNumberAnchor(points)
      ops.push({ kind: 'text', x: a.x, y: a.y, size: 7, text: n, anchor: a.vertical ? 'start' : 'middle' })
    }
  }
  return ops
}

/** All operations of one sheet, in the order of drawing. */
export function sheetOps(s: Schematic, sheetIndex: number): SheetOp[] {
  const sheet = s.sheets[sheetIndex]
  if (!sheet) throw new Error(`There is no sheet ${sheetIndex + 1}.`)
  return [...frameOps(sheet, sheetIndex, s.sheets.length), ...placementOps(s, sheet), ...wireOps(s, sheet)]
}

/** The columns of the table of contents: the label, the left edge in the drawing area, and the value. */
const CONTENTS_COLUMNS: { label: string; x: number; value: (sheet: Sheet, index: number, page: number) => string }[] = [
  { label: 'Sheet', x: 0, value: (_, i) => String(i + 1) },
  { label: 'Title', x: 70, value: (sh) => sh.titleBlock.title },
  { label: 'Date', x: 600, value: (sh) => sh.titleBlock.date },
  { label: 'Revision', x: 760, value: (sh) => sh.titleBlock.revision },
  { label: 'Page', x: 880, value: (_, __, page) => String(page) },
]
const CONTENTS_ROW = 18

/** The sheets that one page of contents lists. */
export function contentsRowsPerPage(): number {
  const f = sheetFrame()
  return Math.floor((f.inner.height - f.titleBlock.height - 90) / CONTENTS_ROW)
}

/**
 * The pages of the table of contents at the start of a PDF: each lists sheets with their number,
 * title, date, revision, and page in the PDF. Each page has the frame and the title block of the
 * first sheet, with the title "Contents".
 */
export function contentsPages(s: Schematic): SheetOp[][] {
  const first = s.sheets[0]
  if (!first) return []
  const perPage = contentsRowsPerPage()
  const pageCount = Math.ceil(s.sheets.length / perPage)
  const f = sheetFrame()
  const left = f.inner.x + 40
  const top = f.inner.y + 50
  return Array.from({ length: pageCount }, (_, pageIndex) => {
    const label = pageCount > 1 ? `Contents ${pageIndex + 1} / ${pageCount}` : 'Contents'
    const ops = frameOps(
      { ...first, titleBlock: { ...first.titleBlock, title: 'Contents' } },
      0,
      s.sheets.length,
      label,
    )
    ops.push({ kind: 'text', x: left, y: top - 20, size: 16, text: 'Contents', anchor: 'start' })
    for (const c of CONTENTS_COLUMNS)
      ops.push({ kind: 'text', x: left + c.x, y: top + 10, size: 9, text: c.label, anchor: 'start' })
    ops.push({ kind: 'line', x1: left, y1: top + 15, x2: left + 960, y2: top + 15, width: 0.75 })
    s.sheets.slice(pageIndex * perPage, (pageIndex + 1) * perPage).forEach((sh, row) => {
      const i = pageIndex * perPage + row
      const y = top + 15 + (row + 1) * CONTENTS_ROW
      for (const c of CONTENTS_COLUMNS) {
        ops.push({ kind: 'text', x: left + c.x, y, size: 9, text: c.value(sh, i, pageCount + i + 1), anchor: 'start' })
      }
    })
    return ops
  })
}
