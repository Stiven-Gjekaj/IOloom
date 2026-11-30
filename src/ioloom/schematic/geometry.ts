// The geometry of a sheet: the frame, the positions of terminals, and the paths of wires.
// One unit is one PDF point (1/72 inch). This file has no dependency on Node, Electron, or React.
import type { Placement, Point, Rotation, SymbolCopy, Wire } from '../model/schematic'
import type { ElementSymbol, Orientation } from '../qet/model'
import { readElmt } from '../qet/read-elmt'

/** The grid of the sheet. QElectroTech draws its elements on a grid of 10 units. */
export const GRID = 10

export const snap = (v: number): number => Math.round(v / GRID) * GRID
export const snapPoint = (p: Point): Point => ({ x: snap(p.x), y: snap(p.y) })

// Parsed symbols, by the text of the element. The text is the key, so a changed copy parses again.
const parsed = new Map<string, ElementSymbol>()

/** Reads the element of a symbol copy. The result is kept. */
export function symbolOf(copy: SymbolCopy): ElementSymbol {
  let s = parsed.get(copy.xml)
  if (!s) {
    s = readElmt(copy.xml)
    parsed.set(copy.xml, s)
  }
  return s
}

/** Turns a point about the origin, clockwise on a page where y goes down. */
export function rotate(p: Point, r: Rotation): Point {
  switch (r) {
    case 0:
      return { x: p.x, y: p.y }
    case 90:
      return { x: -p.y, y: p.x }
    case 180:
      return { x: -p.x, y: -p.y }
    case 270:
      return { x: p.y, y: -p.x }
  }
}

const ORDER: Orientation[] = ['n', 'e', 's', 'w']
export const rotateOrientation = (o: Orientation, r: Rotation): Orientation => ORDER[(ORDER.indexOf(o) + r / 90) % 4]

const STEP: Record<Orientation, Point> = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
}

export interface TerminalPoint extends Point {
  id: string
  name: string
  orientation: Orientation
}

/** The terminals of a placement, on the sheet. */
export function terminalsOf(p: Placement, symbol: ElementSymbol): TerminalPoint[] {
  return symbol.terminals.map((t) => {
    const r = rotate(t, p.rotation)
    return {
      id: t.id,
      name: t.name,
      x: p.x + r.x,
      y: p.y + r.y,
      orientation: rotateOrientation(t.orientation, p.rotation),
    }
  })
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The box of a placement on the sheet. */
export function boundsOf(p: Placement, symbol: ElementSymbol): Rect {
  const corners = [
    { x: -symbol.hotspotX, y: -symbol.hotspotY },
    { x: symbol.width - symbol.hotspotX, y: -symbol.hotspotY },
    { x: -symbol.hotspotX, y: symbol.height - symbol.hotspotY },
    { x: symbol.width - symbol.hotspotX, y: symbol.height - symbol.hotspotY },
  ].map((c) => rotate(c, p.rotation))
  const xs = corners.map((c) => c.x + p.x)
  const ys = corners.map((c) => c.y + p.y)
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  }
}

export const unionRect = (rects: Rect[]): Rect | null => {
  if (rects.length === 0) return null
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  const right = Math.max(...rects.map((r) => r.x + r.width))
  const bottom = Math.max(...rects.map((r) => r.y + r.height))
  return { x, y, width: right - x, height: bottom - y }
}

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** The length of the straight lead of a wire out of a terminal. */
export const LEAD = GRID

/**
 * The points of a wire: from the terminal, a lead in the direction of the terminal, the bends,
 * the lead of the other terminal, and that terminal. Each segment is horizontal or vertical:
 * between two points that are not on one line, the path goes along x first, then along y.
 */
export function wirePath(from: TerminalPoint, to: TerminalPoint, bends: Point[]): Point[] {
  const out = (t: TerminalPoint): Point => ({
    x: t.x + STEP[t.orientation].x * LEAD,
    y: t.y + STEP[t.orientation].y * LEAD,
  })
  const raw = [from, out(from), ...bends, out(to), to].map((p) => ({ x: p.x, y: p.y }))
  const path: Point[] = [raw[0]]
  for (const q of raw.slice(1)) {
    const p = path[path.length - 1]
    if (p.x !== q.x && p.y !== q.y) path.push({ x: q.x, y: p.y })
    path.push(q)
  }
  // Remove a point that is the same as the one before it, or that is on a line between its neighbours.
  const clean: Point[] = []
  for (const q of path) {
    const p = clean[clean.length - 1]
    if (p && p.x === q.x && p.y === q.y) continue
    const o = clean[clean.length - 2]
    if (o && p && ((o.x === p.x && p.x === q.x) || (o.y === p.y && p.y === q.y))) clean[clean.length - 1] = q
    else clean.push(q)
  }
  return clean
}

/** The ends of a wire on the sheet, or null if a placement or a terminal is missing. */
export function wireEnds(
  wire: Wire,
  placements: Map<string, Placement>,
  symbolFor: (p: Placement) => ElementSymbol | null,
): [TerminalPoint, TerminalPoint] | null {
  const end = (placementId: string, terminalId: string): TerminalPoint | null => {
    const p = placements.get(placementId)
    const s = p ? symbolFor(p) : null
    return (p && s && terminalsOf(p, s).find((t) => t.id === terminalId)) || null
  }
  const a = end(wire.from.placementId, wire.from.terminalId)
  const b = end(wire.to.placementId, wire.to.terminalId)
  return a && b ? [a, b] : null
}

/** The distance from a point to a path of horizontal and vertical segments. */
export function distanceToPath(p: Point, path: Point[]): number {
  let best = Infinity
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const x = Math.max(Math.min(a.x, b.x), Math.min(p.x, Math.max(a.x, b.x)))
    const y = Math.max(Math.min(a.y, b.y), Math.min(p.y, Math.max(a.y, b.y)))
    best = Math.min(best, Math.hypot(p.x - x, p.y - y))
  }
  return best
}

/** The sheet: A3 landscape, with a frame of columns and rows and a title block. */
export const SHEET = {
  width: 1190,
  height: 842,
  /** The space between the edge of the page and the outer frame line. */
  margin: 20,
  /** The band of the column and row labels. */
  band: 14,
  columns: 10,
  rows: 6,
  titleBlock: { width: 420, height: 70 },
} as const

export interface SheetFrame {
  outer: Rect
  inner: Rect
  columns: { label: string; x: number; width: number }[]
  rows: { label: string; y: number; height: number }[]
  titleBlock: Rect
}

export function sheetFrame(): SheetFrame {
  const { width, height, margin, band, columns, rows, titleBlock } = SHEET
  const outer = { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin }
  const inner = { x: outer.x + band, y: outer.y + band, width: outer.width - 2 * band, height: outer.height - 2 * band }
  const cw = inner.width / columns
  const rh = inner.height / rows
  return {
    outer,
    inner,
    columns: Array.from({ length: columns }, (_, i) => ({ label: String(i + 1), x: inner.x + i * cw, width: cw })),
    rows: Array.from({ length: rows }, (_, i) => ({
      label: String.fromCharCode(65 + i),
      y: inner.y + i * rh,
      height: rh,
    })),
    titleBlock: {
      x: inner.x + inner.width - titleBlock.width,
      y: inner.y + inner.height - titleBlock.height,
      width: titleBlock.width,
      height: titleBlock.height,
    },
  }
}

/** The column and row of a point on the sheet, such as "3B", or null outside the frame. */
export function gridReference(p: Point): string | null {
  const f = sheetFrame()
  const col = f.columns.find((c) => p.x >= c.x && p.x < c.x + c.width)
  const row = f.rows.find((r) => p.y >= r.y && p.y < r.y + r.height)
  return col && row ? `${col.label}${row.label}` : null
}

/** The scale and the offset that show a box in a view, with a margin. */
export function fitView(
  box: Rect,
  view: { width: number; height: number },
  margin = 20,
): { zoom: number; x: number; y: number } {
  const zoom = Math.min((view.width - 2 * margin) / box.width, (view.height - 2 * margin) / box.height)
  return {
    zoom,
    x: (view.width - box.width * zoom) / 2 - box.x * zoom,
    y: (view.height - box.height * zoom) / 2 - box.y * zoom,
  }
}
