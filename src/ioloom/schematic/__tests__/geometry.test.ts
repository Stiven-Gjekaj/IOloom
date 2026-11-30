import type { Placement, SymbolCopy } from '../../model/schematic'
import {
  boundsOf,
  distanceToPath,
  fitView,
  gridReference,
  rotate,
  rotateOrientation,
  sheetFrame,
  snap,
  symbolOf,
  terminalsOf,
  wireEnds,
  wirePath,
} from '../geometry'

// A small element of its own: a box 20 x 40 with the hotspot at its centre, a terminal on top and one at the bottom.
const copy: SymbolCopy = {
  id: 'c',
  source: { library: 'x', uuid: '{c}' },
  xml:
    `<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><uuid uuid="{c}"/>` +
    `<names><name lang="en">Coil</name></names><description>` +
    `<rect x="-10" y="-10" width="20" height="20"/>` +
    `<terminal uuid="{top}" x="0" y="-20" orientation="n"/><terminal uuid="{bottom}" x="0" y="20" orientation="s"/>` +
    `</description></definition>`,
}
const place = (x: number, y: number, rotation: Placement['rotation'] = 0): Placement => ({
  id: `p${x}`,
  deviceId: 'd',
  symbolId: 'c',
  x,
  y,
  rotation,
})

describe('the sheet geometry', () => {
  it('snaps to the grid of 10', () => {
    expect([snap(14), snap(15), snap(-6)]).toEqual([10, 20, -10])
  })

  it('turns points and terminal directions clockwise', () => {
    expect(rotate({ x: 0, y: -20 }, 90)).toEqual({ x: 20, y: 0 })
    expect(rotate({ x: 0, y: -20 }, 180)).toEqual({ x: -0, y: 20 })
    expect(rotate({ x: 0, y: -20 }, 270)).toEqual({ x: -20, y: -0 })
    expect(rotateOrientation('n', 90)).toBe('e')
    expect(rotateOrientation('w', 180)).toBe('e')
  })

  it('gives the terminals and the box of a placement on the sheet', () => {
    const s = symbolOf(copy)
    expect(terminalsOf(place(100, 100), s).map((t) => [t.x, t.y, t.orientation])).toEqual([
      [100, 80, 'n'],
      [100, 120, 's'],
    ])
    expect(terminalsOf(place(100, 100, 90), s).map((t) => [t.x, t.y, t.orientation])).toEqual([
      [120, 100, 'e'],
      [80, 100, 'w'],
    ])
    expect(boundsOf(place(100, 100, 90), s)).toEqual({ x: 80, y: 90, width: 40, height: 20 })
  })

  it('keeps the parsed symbol', () => {
    expect(symbolOf(copy)).toBe(symbolOf({ ...copy }))
  })

  it('routes a wire with only horizontal and vertical segments, through the bends', () => {
    const a = { id: 'a', name: '', x: 100, y: 120, orientation: 's' as const }
    const b = { id: 'b', name: '', x: 200, y: 80, orientation: 'n' as const }
    const path = wirePath(a, b, [])
    expect(path).toEqual([
      { x: 100, y: 120 },
      { x: 100, y: 130 },
      { x: 200, y: 130 },
      // The lead of b goes up to y 70, then the path comes back down: the clean-up drops the fold.
      { x: 200, y: 80 },
    ])
    for (let i = 1; i < path.length; i++) expect(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y).toBe(true)
    // A straight wire between two terminals that face each other has two points.
    const c = { id: 'c', name: '', x: 100, y: 200, orientation: 'n' as const }
    expect(wirePath(a, c, [])).toEqual([
      { x: 100, y: 120 },
      { x: 100, y: 200 },
    ])
    expect(wirePath(a, b, [{ x: 150, y: 160 }])).toContainEqual({ x: 150, y: 160 })
  })

  it('finds the ends of a wire, or null when a placement is missing', () => {
    const s = symbolOf(copy)
    const p1 = place(100, 100)
    const p2 = place(200, 100)
    const placements = new Map([
      [p1.id, p1],
      [p2.id, p2],
    ])
    const wire = {
      id: 'w',
      from: { placementId: p1.id, terminalId: '{bottom}' },
      to: { placementId: p2.id, terminalId: '{top}' },
      bends: [],
    }
    expect(wireEnds(wire, placements, () => s)?.map((t) => [t.x, t.y])).toEqual([
      [100, 120],
      [200, 80],
    ])
    expect(wireEnds({ ...wire, to: { placementId: 'none', terminalId: '{top}' } }, placements, () => s)).toBeNull()
  })

  it('measures the distance to a path', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ]
    expect(distanceToPath({ x: 50, y: 5 }, path)).toBe(5)
    expect(distanceToPath({ x: 110, y: 25 }, path)).toBe(10)
  })

  it('has a frame with columns, rows, and a title block in the corner', () => {
    const f = sheetFrame()
    expect(f.columns).toHaveLength(10)
    expect(f.rows.map((r) => r.label).join('')).toBe('ABCDEF')
    expect(f.titleBlock.x + f.titleBlock.width).toBeCloseTo(f.inner.x + f.inner.width)
    expect(gridReference({ x: f.inner.x + 1, y: f.inner.y + 1 })).toBe('1A')
    expect(gridReference({ x: 0, y: 0 })).toBeNull()
  })

  it('fits a box in a view', () => {
    const v = fitView({ x: 0, y: 0, width: 100, height: 50 }, { width: 240, height: 240 }, 20)
    expect(v.zoom).toBe(2)
    expect([v.x, v.y]).toEqual([20, 70])
  })
})
