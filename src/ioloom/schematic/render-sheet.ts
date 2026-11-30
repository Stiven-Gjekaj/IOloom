// Draws a sheet as SVG. The export and the editor use it. All values come from the model or are
// escaped, so the result is safe to put into the page. This file has no dependency on Node,
// Electron, or React.
import type { Schematic } from '../model/schematic'
import { renderSymbolBody } from '../qet/render-svg'
import { SHEET } from './geometry'
import { type SheetOp, sheetOps } from './sheet-ops'

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const f = (n: number): string => (Math.round(n * 100) / 100).toString()

/** The font of the sheet texts. The PDF export embeds Noto Sans. */
export const SHEET_FONT = 'Noto Sans, Liberation Sans, Arial, sans-serif'

/** Draws operations as SVG elements. */
export function opsToSvg(ops: SheetOp[]): string {
  return ops
    .map((op) => {
      switch (op.kind) {
        case 'line':
          return `<line x1="${f(op.x1)}" y1="${f(op.y1)}" x2="${f(op.x2)}" y2="${f(op.y2)}" stroke="black" stroke-width="${op.width}"/>`
        case 'rect':
          return `<rect x="${f(op.rect.x)}" y="${f(op.rect.y)}" width="${f(op.rect.width)}" height="${f(op.rect.height)}" fill="none" stroke="black" stroke-width="${op.width}"/>`
        case 'wire': {
          const pts = op.points.map((p) => `${f(p.x)},${f(p.y)}`).join(' ')
          return `<polyline data-wire="${esc(op.wireId)}" points="${pts}" fill="none" stroke="black" stroke-width="1"/>`
        }
        case 'text':
          return op.text === ''
            ? ''
            : `<text x="${f(op.x)}" y="${f(op.y)}" font-size="${op.size}" font-family="${SHEET_FONT}" text-anchor="${op.anchor}" fill="black">${esc(op.text)}</text>`
        case 'symbol': {
          const p = op.placement
          const { defs, body } = renderSymbolBody(op.symbol, `sym-${esc(p.id)}-`)
          const transform = `translate(${f(p.x)} ${f(p.y)})${p.rotation ? ` rotate(${p.rotation})` : ''}`
          return `<g data-placement="${esc(p.id)}">${defs ? `<defs>${defs}</defs>` : ''}<g transform="${transform}">${body}</g></g>`
        }
      }
    })
    .join('')
}

/** Draws one sheet as an SVG document of the size of the page, in points. */
export function renderSheetSvg(s: Schematic, sheetIndex: number): string {
  const body = opsToSvg(sheetOps(s, sheetIndex))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.width}pt" height="${SHEET.height}pt" ` +
    `viewBox="0 0 ${SHEET.width} ${SHEET.height}" stroke-linecap="square">` +
    `<rect width="${SHEET.width}" height="${SHEET.height}" fill="white"/>${body}</svg>`
  )
}
