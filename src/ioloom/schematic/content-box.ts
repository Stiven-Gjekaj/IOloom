// The box of the drawing on the sheet on screen, for zoom to fit.
// This file has no dependency on Node, Electron, or React.
import { boundsOf, type Rect, SHEET, symbolOf, unionRect } from './geometry'
import { sheetWirePaths } from './sheet-ops'
import { schematicStore } from './store'

/** The box of everything on a sheet, or the page when the sheet is empty. */
export function contentBox(): Rect {
  const { history, sheetIndex } = schematicStore.getState()
  const s = history.present
  const sheet = s.sheets[sheetIndex]
  const rects: Rect[] = []
  for (const p of sheet?.placements ?? []) {
    const copy = s.symbols[p.symbolId]
    if (copy) rects.push(boundsOf(p, symbolOf(copy)))
  }
  if (sheet)
    for (const path of sheetWirePaths(s, sheet).values()) {
      const xs = path.map((p) => p.x)
      const ys = path.map((p) => p.y)
      rects.push({
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      })
    }
  const u = unionRect(rects)
  return u && u.width > 0 && u.height > 0 ? u : { x: 0, y: 0, width: SHEET.width, height: SHEET.height }
}
