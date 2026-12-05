// One sheet of a schematic as a DXF drawing (AutoCAD R12, ASCII), for LibreCAD and the other CAD
// tools. The drawing uses the units of the sheet (points of an A3 page), and the y axis goes up,
// as DXF wants. This file has no dependency on Node, Electron, or React.
//
// The writer uses LINE, CIRCLE, and TEXT only, on four layers: FRAME, SYMBOLS, WIRES, and TEXT.
// An ellipse and an arc become short lines, because R12 has no ellipse.
import type { Placement, Point, Schematic } from '../model/schematic'
import type { Primitive } from '../qet/model'
import { rotate, SHEET } from '../schematic/geometry'
import { type SheetOp, sheetOps } from '../schematic/sheet-ops'

export type DxfLayer = 'FRAME' | 'SYMBOLS' | 'WIRES' | 'TEXT'

export type DxfEntity =
  | { kind: 'line'; layer: DxfLayer; a: Point; b: Point }
  | { kind: 'circle'; layer: DxfLayer; c: Point; r: number }
  | { kind: 'text'; layer: DxfLayer; at: Point; height: number; text: string; align: 'left' | 'center' | 'right' }

/** The segments of a full ellipse or an arc. */
const ARC_STEPS = 32

const n = (v: number): string => (Math.round(v * 1000) / 1000).toString()

/** The entities of a symbol at its placement, in sheet coordinates (y down). */
function symbolEntities(primitives: Primitive[], at: Placement): DxfEntity[] {
  const t = (x: number, y: number): Point => {
    const r = rotate({ x, y }, at.rotation)
    return { x: r.x + at.x, y: r.y + at.y }
  }
  const polyline = (pts: Point[], closed: boolean): DxfEntity[] => {
    const out: DxfEntity[] = []
    for (let i = 1; i < pts.length; i++) out.push({ kind: 'line', layer: 'SYMBOLS', a: pts[i - 1], b: pts[i] })
    if (closed && pts.length > 2) out.push({ kind: 'line', layer: 'SYMBOLS', a: pts[pts.length - 1], b: pts[0] })
    return out
  }
  // Qt angles go counterclockwise from 3 o'clock, on a page where y goes down.
  const curve = (cx: number, cy: number, rx: number, ry: number, start: number, sweep: number): Point[] => {
    const steps = Math.max(2, Math.ceil((ARC_STEPS * Math.abs(sweep)) / 360))
    return Array.from({ length: steps + 1 }, (_, i) => {
      const rad = ((start + (sweep * i) / steps) * Math.PI) / 180
      return t(cx + rx * Math.cos(rad), cy - ry * Math.sin(rad))
    })
  }
  return primitives.flatMap((p): DxfEntity[] => {
    switch (p.kind) {
      case 'line':
        return polyline([t(p.x1, p.y1), t(p.x2, p.y2)], false)
      case 'rect':
        return polyline([t(p.x, p.y), t(p.x + p.w, p.y), t(p.x + p.w, p.y + p.h), t(p.x, p.y + p.h)], true)
      case 'polygon':
        return polyline(
          p.points.map(([x, y]) => t(x, y)),
          p.closed,
        )
      case 'ellipse':
        return p.rx === p.ry
          ? [{ kind: 'circle', layer: 'SYMBOLS', c: t(p.cx, p.cy), r: p.rx }]
          : polyline(curve(p.cx, p.cy, p.rx, p.ry, 0, 360), false)
      case 'arc':
        return polyline(curve(p.cx, p.cy, p.rx, p.ry, p.start, Math.max(-360, Math.min(360, p.sweep))), false)
      case 'text':
        return p.text.trim()
          ? [{ kind: 'text', layer: 'TEXT', at: t(p.x, p.y), height: p.size, text: p.text, align: 'left' }]
          : []
      case 'dynamic_text':
        // A dynamic text is a field for the schematic: the sheet draws the designation itself.
        return []
    }
  })
}

const ALIGN: Record<'start' | 'middle' | 'end', 'left' | 'center' | 'right'> = {
  start: 'left',
  middle: 'center',
  end: 'right',
}

/** The entities of the drawing operations of a sheet, in sheet coordinates (y down). */
export function opsToEntities(ops: SheetOp[]): DxfEntity[] {
  return ops.flatMap((op): DxfEntity[] => {
    switch (op.kind) {
      case 'line':
        return [{ kind: 'line', layer: 'FRAME', a: { x: op.x1, y: op.y1 }, b: { x: op.x2, y: op.y2 } }]
      case 'rect': {
        const { x, y, width: w, height: h } = op.rect
        const c = [
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
        ]
        return c.map((a, i) => ({ kind: 'line', layer: 'FRAME', a, b: c[(i + 1) % 4] }))
      }
      case 'wire':
        return op.points.slice(1).map((b, i) => ({ kind: 'line', layer: 'WIRES', a: op.points[i], b }))
      case 'text':
        return op.text.trim()
          ? [
              {
                kind: 'text',
                layer: 'TEXT',
                at: { x: op.x, y: op.y },
                height: op.size,
                text: op.text,
                align: ALIGN[op.anchor],
              },
            ]
          : []
      case 'symbol':
        return symbolEntities(op.symbol.primitives, op.placement)
    }
  })
}

/** A DXF text value: one line. A reader of R12 reads "%%" as a control code, and "%%%" as one "%". */
const dxfText = (s: string): string => s.replace(/[\r\n]+/g, ' ').replace(/%/g, '%%%')

/** The text of a DXF file with the entities. The y axis goes up, so a point (x, y) of the sheet goes to (x, H - y). */
export function entitiesToDxf(
  entities: DxfEntity[],
  height: number = SHEET.height,
  width: number = SHEET.width,
): string {
  const out: string[] = []
  const pair = (code: number, value: string | number) => out.push(String(code), String(value))
  const yUp = (y: number) => height - y
  pair(0, 'SECTION')
  pair(2, 'HEADER')
  pair(9, '$ACADVER')
  pair(1, 'AC1009')
  pair(9, '$EXTMIN')
  pair(10, 0)
  pair(20, 0)
  pair(9, '$EXTMAX')
  pair(10, width)
  pair(20, height)
  pair(0, 'ENDSEC')
  pair(0, 'SECTION')
  pair(2, 'ENTITIES')
  for (const e of entities) {
    if (e.kind === 'line') {
      pair(0, 'LINE')
      pair(8, e.layer)
      pair(10, n(e.a.x))
      pair(20, n(yUp(e.a.y)))
      pair(30, 0)
      pair(11, n(e.b.x))
      pair(21, n(yUp(e.b.y)))
      pair(31, 0)
    } else if (e.kind === 'circle') {
      pair(0, 'CIRCLE')
      pair(8, e.layer)
      pair(10, n(e.c.x))
      pair(20, n(yUp(e.c.y)))
      pair(30, 0)
      pair(40, n(e.r))
    } else {
      pair(0, 'TEXT')
      pair(8, e.layer)
      pair(10, n(e.at.x))
      pair(20, n(yUp(e.at.y)))
      pair(30, 0)
      // The size of the sheet text is the font size; the cap height of a font is about 0.7 of it.
      pair(40, n(e.height * 0.7))
      pair(1, dxfText(e.text))
      if (e.align !== 'left') {
        pair(72, e.align === 'center' ? 1 : 2)
        pair(11, n(e.at.x))
        pair(21, n(yUp(e.at.y)))
        pair(31, 0)
      }
    }
  }
  pair(0, 'ENDSEC')
  pair(0, 'EOF')
  return `${out.join('\n')}\n`
}

/** One sheet of the schematic as the text of a DXF file. */
export const sheetToDxf = (s: Schematic, sheetIndex: number): string =>
  entitiesToDxf(opsToEntities(sheetOps(s, sheetIndex)))
