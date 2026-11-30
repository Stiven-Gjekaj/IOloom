// Draws a sheet as SVG: the frame, the title block, the symbols, the designations, the wires,
// and the wire numbers. The export and the editor use it. All values come from the model or are
// escaped, so the result is safe to put into the page. This file has no dependency on Node,
// Electron, or React.
import { wireNumbers } from '../model/nets'
import type { Placement, Schematic, Sheet } from '../model/schematic'
import type { ElementSymbol } from '../qet/model'
import { renderSymbolBody } from '../qet/render-svg'
import { boundsOf, type Rect, SHEET, sheetFrame, symbolOf, wireEnds, wirePath } from './geometry'

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const f = (n: number): string => (Math.round(n * 100) / 100).toString()

/** The font of the sheet texts. The PDF export embeds Noto Sans. */
export const SHEET_FONT = 'Noto Sans, Liberation Sans, Arial, sans-serif'
const text = (x: number, y: number, size: number, s: string, anchor: 'start' | 'middle' | 'end' = 'start'): string =>
  `<text x="${f(x)}" y="${f(y)}" font-size="${size}" font-family="${SHEET_FONT}" text-anchor="${anchor}" fill="black">${esc(s)}</text>`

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
export function titleCells(sheet: Sheet, index: number, count: number): TitleCell[] {
  const tb = sheetFrame().titleBlock
  const values: Record<string, string> = { ...sheet.titleBlock, sheet: `${index + 1} / ${count}` }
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

/** The frame, the column and row labels, and the title block. */
export function renderFrame(sheet: Sheet, index: number, count: number): string {
  const fr = sheetFrame()
  const rect = (r: Rect): string =>
    `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.width)}" height="${f(r.height)}" fill="none" stroke="black" stroke-width="0.75"/>`
  const out = [rect(fr.outer), rect(fr.inner)]
  const band = SHEET.band
  for (const c of fr.columns) {
    out.push(
      `<line x1="${f(c.x)}" y1="${f(fr.outer.y)}" x2="${f(c.x)}" y2="${f(fr.inner.y)}" stroke="black" stroke-width="0.5"/>`,
    )
    out.push(
      `<line x1="${f(c.x)}" y1="${f(fr.inner.y + fr.inner.height)}" x2="${f(c.x)}" y2="${f(fr.outer.y + fr.outer.height)}" stroke="black" stroke-width="0.5"/>`,
    )
    out.push(text(c.x + c.width / 2, fr.outer.y + band - 4, 8, c.label, 'middle'))
    out.push(text(c.x + c.width / 2, fr.outer.y + fr.outer.height - 4, 8, c.label, 'middle'))
  }
  for (const r of fr.rows) {
    out.push(
      `<line x1="${f(fr.outer.x)}" y1="${f(r.y)}" x2="${f(fr.inner.x)}" y2="${f(r.y)}" stroke="black" stroke-width="0.5"/>`,
    )
    out.push(
      `<line x1="${f(fr.inner.x + fr.inner.width)}" y1="${f(r.y)}" x2="${f(fr.outer.x + fr.outer.width)}" y2="${f(r.y)}" stroke="black" stroke-width="0.5"/>`,
    )
    out.push(text(fr.outer.x + band / 2, r.y + r.height / 2 + 3, 8, r.label, 'middle'))
    out.push(text(fr.outer.x + fr.outer.width - band / 2, r.y + r.height / 2 + 3, 8, r.label, 'middle'))
  }
  for (const c of titleCells(sheet, index, count)) {
    out.push(rect(c.rect))
    out.push(text(c.rect.x + 3, c.rect.y + 7, 5, c.label))
    out.push(text(c.rect.x + 3, c.rect.y + c.rect.height - 5, c.label === 'Title' ? 11 : 8, c.value))
  }
  return `<g class="ioloom-frame">${out.join('')}</g>`
}

/** Where the designation of a placement goes: to the right of the top of its box. */
export const designationAnchor = (p: Placement, s: ElementSymbol): { x: number; y: number } => {
  const b = boundsOf(p, s)
  return { x: b.x + b.width + 3, y: b.y + 9 }
}

const placementTransform = (p: Placement): string =>
  `translate(${f(p.x)} ${f(p.y)})${p.rotation ? ` rotate(${p.rotation})` : ''}`

/** One placement: its symbol and its designation. */
export function renderPlacement(p: Placement, symbol: ElementSymbol, designation: string): string {
  const { defs, body } = renderSymbolBody(symbol, `sym-${p.id}-`)
  const a = designationAnchor(p, symbol)
  return (
    `<g data-placement="${esc(p.id)}">${defs ? `<defs>${defs}</defs>` : ''}` +
    `<g transform="${placementTransform(p)}">${body}</g>${text(a.x, a.y, 9, designation)}</g>`
  )
}

/** The points of each wire of a sheet that has both ends, by wire ID. */
export function sheetWirePaths(s: Schematic, sheet: Sheet): Map<string, { x: number; y: number }[]> {
  const placements = new Map(sheet.placements.map((p) => [p.id, p]))
  const symbolFor = (p: Placement): ElementSymbol | null => {
    const copy = s.symbols[p.symbolId]
    return copy ? symbolOf(copy) : null
  }
  const out = new Map<string, { x: number; y: number }[]>()
  for (const w of sheet.wires) {
    const ends = wireEnds(w, placements, symbolFor)
    if (ends) out.set(w.id, wirePath(ends[0], ends[1], w.bends))
  }
  return out
}

/** Where the number of a wire goes: on its longest segment. */
export function wireNumberAnchor(path: { x: number; y: number }[]): { x: number; y: number; vertical: boolean } {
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

export function renderWires(s: Schematic, sheet: Sheet): string {
  const numbers = wireNumbers(s)
  const out: string[] = []
  for (const [id, path] of sheetWirePaths(s, sheet)) {
    const pts = path.map((p) => `${f(p.x)},${f(p.y)}`).join(' ')
    out.push(`<polyline data-wire="${esc(id)}" points="${pts}" fill="none" stroke="black" stroke-width="1"/>`)
    const n = numbers.get(id)
    if (n) {
      const a = wireNumberAnchor(path)
      out.push(text(a.x, a.y, 7, n, a.vertical ? 'start' : 'middle'))
    }
  }
  return `<g class="ioloom-wires">${out.join('')}</g>`
}

/** Draws one sheet as an SVG document of the size of the page, in points. */
export function renderSheetSvg(s: Schematic, sheetIndex: number): string {
  const sheet = s.sheets[sheetIndex]
  if (!sheet) throw new Error(`There is no sheet ${sheetIndex + 1}.`)
  const devices = new Map(s.devices.map((d) => [d.id, d.designation]))
  const parts = [renderFrame(sheet, sheetIndex, s.sheets.length)]
  for (const p of sheet.placements) {
    const copy = s.symbols[p.symbolId]
    if (copy) parts.push(renderPlacement(p, symbolOf(copy), devices.get(p.deviceId) ?? ''))
  }
  parts.push(renderWires(s, sheet))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.width}pt" height="${SHEET.height}pt" ` +
    `viewBox="0 0 ${SHEET.width} ${SHEET.height}" stroke-linecap="square">` +
    `<rect width="${SHEET.width}" height="${SHEET.height}" fill="white"/>${parts.join('')}</svg>`
  )
}
