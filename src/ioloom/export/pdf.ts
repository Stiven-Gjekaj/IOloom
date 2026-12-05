// Writes the sheets of a schematic as one PDF: the table of contents, then one page for each sheet, from the same drawing
// operations as the SVG. This file has no dependency on Node, Electron, or React.
// `@pdf-lib/fontkit` has only a default export in its ESM build, so a namespace import does not work.
import fontkit from '@pdf-lib/fontkit'
import { degrees, LineCapStyle, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib'

import type { Placement, Point, Schematic } from '../model/schematic'
import { dynamicTextBox, PX_PER_PT } from '../qet/measure-text'
import type { ElementSymbol, Primitive, StrokeStyle } from '../qet/model'
import { rotate, SHEET } from '../schematic/geometry'
import { contentsPages, type SheetOp, sheetOps } from '../schematic/sheet-ops'

/** The font of the PDF: a TrueType, OpenType, or WOFF font with the Latin letters. */
export interface PdfFonts {
  regular: Uint8Array
}

type Rgb = ReturnType<typeof rgb>

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [1, 1, 1],
  red: [1, 0, 0],
  green: [0, 0.5, 0],
  blue: [0, 0, 1],
  gray: [0.5, 0.5, 0.5],
  grey: [0.5, 0.5, 0.5],
  yellow: [1, 1, 0],
  orange: [1, 0.65, 0],
  brown: [0.65, 0.16, 0.16],
  darkblue: [0, 0, 0.55],
  darkgreen: [0, 0.39, 0],
  darkred: [0.55, 0, 0],
  lightgray: [0.83, 0.83, 0.83],
}

/** A colour of the model as a PDF colour, or null for "none". An unknown name is black. */
export function pdfColour(c: string): Rgb | null {
  if (c === 'none' || c === 'transparent') return null
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(c)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((h) => h + h).join('') : hex
    return rgb(
      parseInt(full.slice(0, 2), 16) / 255,
      parseInt(full.slice(2, 4), 16) / 255,
      parseInt(full.slice(4, 6), 16) / 255,
    )
  }
  const named = NAMED[c.toLowerCase()] ?? NAMED.black
  return rgb(...named)
}

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString()

/**
 * The outline of a primitive as an SVG path on the sheet: the primitive is turned and moved as
 * its placement. Gives null for a text.
 */
export function primitivePath(p: Primitive, at: Placement): { d: string; closed: boolean } | null {
  const t = (x: number, y: number): Point => {
    const r = rotate({ x, y }, at.rotation)
    return { x: r.x + at.x, y: r.y + at.y }
  }
  const pts = (list: [number, number][]): string =>
    list
      .map(([x, y], i) => {
        const q = t(x, y)
        return `${i === 0 ? 'M' : 'L'}${f(q.x)} ${f(q.y)}`
      })
      .join(' ')
  const swap = at.rotation === 90 || at.rotation === 270
  switch (p.kind) {
    case 'line':
      return {
        d: pts([
          [p.x1, p.y1],
          [p.x2, p.y2],
        ]),
        closed: false,
      }
    case 'rect':
      return {
        d: `${pts([
          [p.x, p.y],
          [p.x + p.w, p.y],
          [p.x + p.w, p.y + p.h],
          [p.x, p.y + p.h],
        ])} Z`,
        closed: true,
      }
    case 'polygon':
      return { d: `${pts(p.points)}${p.closed ? ' Z' : ''}`, closed: p.closed }
    case 'ellipse': {
      const [rx, ry] = swap ? [p.ry, p.rx] : [p.rx, p.ry]
      const a = t(p.cx - p.rx, p.cy)
      const b = t(p.cx + p.rx, p.cy)
      const r = `${f(rx)} ${f(ry)} 0 1 0`
      return { d: `M${f(a.x)} ${f(a.y)} A${r} ${f(b.x)} ${f(b.y)} A${r} ${f(a.x)} ${f(a.y)} Z`, closed: true }
    }
    case 'arc': {
      const [rx, ry] = swap ? [p.ry, p.rx] : [p.rx, p.ry]
      if (Math.abs(p.sweep) >= 360) {
        return primitivePath({ kind: 'ellipse', cx: p.cx, cy: p.cy, rx: p.rx, ry: p.ry, style: p.style }, at)
      }
      // Qt angles go counterclockwise from 3 o'clock, on a page where y goes down.
      const pt = (deg: number): Point => {
        const rad = (deg * Math.PI) / 180
        return t(p.cx + p.rx * Math.cos(rad), p.cy - p.ry * Math.sin(rad))
      }
      const a = pt(p.start)
      const b = pt(p.start + p.sweep)
      const large = Math.abs(p.sweep) > 180 ? 1 : 0
      const sweepFlag = p.sweep > 0 ? 0 : 1
      return { d: `M${f(a.x)} ${f(a.y)} A${f(rx)} ${f(ry)} 0 ${large} ${sweepFlag} ${f(b.x)} ${f(b.y)}`, closed: false }
    }
    case 'text':
    case 'dynamic_text':
      return null
  }
}

const DASH: Record<string, number[]> = { '4 2': [4, 2], '1 2': [1, 2], '4 2 1 2': [4, 2, 1, 2] }

function drawPath(
  page: PDFPage,
  d: string,
  style: { stroke: Rgb | null; fill: Rgb | null; width: number; dash: number[] | null },
): void {
  if (!style.stroke && !style.fill) return
  page.drawSvgPath(d, {
    x: 0,
    y: SHEET.height,
    ...(style.stroke ? { borderColor: style.stroke, borderWidth: style.width } : { borderWidth: 0 }),
    ...(style.fill ? { color: style.fill } : {}),
    ...(style.dash ? { borderDashArray: style.dash } : {}),
    borderLineCap: LineCapStyle.Projecting,
  })
}

// Draws a text with its baseline start at (x, y) on the sheet, turned clockwise by `rotation`.
function drawText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size: number,
  colour: Rgb,
  rotation = 0,
): void {
  if (text === '') return
  page.drawText(text, { x, y: SHEET.height - y, size, font, color: colour, rotate: degrees(-rotation) })
}

function drawSymbol(page: PDFPage, font: PDFFont, symbol: ElementSymbol, at: Placement): void {
  const style = (s: StrokeStyle, closed: boolean) => ({
    stroke: s.stroke === 'none' ? null : pdfColour(s.stroke),
    // A hatch fill draws as no fill in the PDF.
    fill: closed ? pdfColour(s.fill) : null,
    width: s.width,
    dash: s.dash ? (DASH[s.dash] ?? null) : null,
  })
  for (const p of symbol.primitives) {
    if (p.kind === 'text') {
      const q = rotate({ x: p.x, y: p.y }, at.rotation)
      drawText(
        page,
        font,
        p.text,
        q.x + at.x,
        q.y + at.y,
        p.size * PX_PER_PT,
        pdfColour(p.color) ?? rgb(0, 0, 0),
        p.rotation + at.rotation,
      )
      continue
    }
    if (p.kind === 'dynamic_text') {
      const box = dynamicTextBox(p)
      for (const line of box.lines) {
        // Turn the line about the corner of its box, then as the placement.
        const local = rotate(
          { x: line.x - p.x, y: line.baseline - p.y },
          ((((Math.round(p.rotation / 90) * 90) % 360) + 360) % 360) as Placement['rotation'],
        )
        const q = rotate({ x: local.x + p.x, y: local.y + p.y }, at.rotation)
        drawText(
          page,
          font,
          line.text,
          q.x + at.x,
          q.y + at.y,
          p.size * PX_PER_PT,
          pdfColour(p.color) ?? rgb(0, 0, 0),
          p.rotation + at.rotation,
        )
      }
      continue
    }
    const path = primitivePath(p, at)
    if (path) drawPath(page, path.d, style(p.style, path.closed))
  }
}

function drawOp(page: PDFPage, font: PDFFont, op: SheetOp): void {
  const black = rgb(0, 0, 0)
  switch (op.kind) {
    case 'line':
      drawPath(page, `M${f(op.x1)} ${f(op.y1)} L${f(op.x2)} ${f(op.y2)}`, {
        stroke: black,
        fill: null,
        width: op.width,
        dash: null,
      })
      return
    case 'rect': {
      const r = op.rect
      const d = `M${f(r.x)} ${f(r.y)} L${f(r.x + r.width)} ${f(r.y)} L${f(r.x + r.width)} ${f(r.y + r.height)} L${f(r.x)} ${f(r.y + r.height)} Z`
      drawPath(page, d, { stroke: black, fill: null, width: op.width, dash: null })
      return
    }
    case 'wire':
      drawPath(page, op.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join(' '), {
        stroke: black,
        fill: null,
        width: 1,
        dash: null,
      })
      return
    case 'text': {
      const w = font.widthOfTextAtSize(op.text, op.size)
      const x = op.anchor === 'middle' ? op.x - w / 2 : op.anchor === 'end' ? op.x - w : op.x
      drawText(page, font, op.text, x, op.y, op.size, black)
      return
    }
    case 'symbol':
      drawSymbol(page, font, op.symbol, op.placement)
  }
}

/**
 * Writes a schematic as a PDF: the table of contents, then each sheet on one page. With no fonts, the PDF uses Helvetica,
 * which has only the Western European letters.
 */
export async function schematicPdf(s: Schematic, fonts?: PdfFonts, title = 'Schematic'): Promise<Uint8Array> {
  if (s.sheets.length === 0) throw new Error('The schematic has no sheet.')
  const doc = await PDFDocument.create()
  let font: PDFFont
  if (fonts) {
    doc.registerFontkit(fontkit)
    font = await doc.embedFont(fonts.regular, { subset: true })
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica)
  }
  doc.setTitle(title)
  doc.setCreator('IOloom')
  doc.setProducer('IOloom')
  // The table of contents comes first; it gives the page of each sheet.
  for (const ops of contentsPages(s)) {
    const page = doc.addPage([SHEET.width, SHEET.height])
    for (const op of ops) drawOp(page, font, op)
  }
  s.sheets.forEach((_, i) => {
    const page = doc.addPage([SHEET.width, SHEET.height])
    for (const op of sheetOps(s, i)) drawOp(page, font, op)
  })
  return doc.save()
}
