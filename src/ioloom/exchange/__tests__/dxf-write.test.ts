import { SHEET } from '../../schematic/geometry'
import { entitiesToDxf, sheetToDxf } from '../dxf'
import { exchangeFixture } from '../test-fixture'

/** The group code and value pairs of a DXF text. */
const pairs = (dxf: string): [number, string][] => {
  const lines = dxf.trimEnd().split('\n')
  const out: [number, string][] = []
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i]), lines[i + 1]])
  return out
}

/** The entities, each as a map of its group codes. */
const entities = (dxf: string) => {
  const out: { type: string; codes: Map<number, string> }[] = []
  for (const [code, value] of pairs(dxf)) {
    if (code === 0) out.push({ type: value, codes: new Map() })
    else out[out.length - 1]?.codes.set(code, value)
  }
  return out.filter((e) => ['LINE', 'CIRCLE', 'TEXT'].includes(e.type))
}

describe('entitiesToDxf', () => {
  it('writes an R12 file with a header, the entities, and the end', () => {
    const dxf = entitiesToDxf([{ kind: 'line', layer: 'WIRES', a: { x: 10, y: 20 }, b: { x: 30, y: 20 } }])
    const p = pairs(dxf)
    expect(p.slice(0, 4)).toEqual([
      [0, 'SECTION'],
      [2, 'HEADER'],
      [9, '$ACADVER'],
      [1, 'AC1009'],
    ])
    expect(p[p.length - 1]).toEqual([0, 'EOF'])
    expect(p.filter(([c, v]) => c === 0 && v === 'SECTION')).toHaveLength(2)
  })

  it('turns the y axis up: a point (x, y) of the sheet goes to (x, height - y)', () => {
    const [line] = entities(entitiesToDxf([{ kind: 'line', layer: 'WIRES', a: { x: 10, y: 20 }, b: { x: 30, y: 40 } }]))
    expect([10, 20, 11, 21].map((c) => Number(line.codes.get(c)))).toEqual([
      10,
      SHEET.height - 20,
      30,
      SHEET.height - 40,
    ])
    expect(line.codes.get(8)).toBe('WIRES')
  })

  it('writes a text on one line, with a percent sign that a CAD tool does not read as a control code', () => {
    const [text] = entities(
      entitiesToDxf([
        { kind: 'text', layer: 'TEXT', at: { x: 0, y: 0 }, height: 10, text: '50%\nfull', align: 'center' },
      ]),
    )
    expect(text.codes.get(1)).toBe('50%%% full')
    expect(text.codes.get(72)).toBe('1')
  })
})

describe('sheetToDxf', () => {
  const s = exchangeFixture()

  it('draws the frame, the symbols, the wires, and the texts of the sheet on their layers', () => {
    const all = entities(sheetToDxf(s, 0))
    const layers = new Set(all.map((e) => e.codes.get(8)))
    expect(layers).toEqual(new Set(['FRAME', 'SYMBOLS', 'WIRES', 'TEXT']))
    const texts = all.filter((e) => e.type === 'TEXT').map((e) => e.codes.get(1))
    expect(texts).toEqual(expect.arrayContaining(['Inputs', '-S1', '-A1', '12']))
  })

  it('keeps each point of the drawing on the page', () => {
    for (const e of entities(sheetToDxf(s, 1))) {
      for (const [x, y] of [
        [10, 20],
        [11, 21],
      ]) {
        if (!e.codes.has(x)) continue
        expect(Number(e.codes.get(x))).toBeGreaterThanOrEqual(0)
        expect(Number(e.codes.get(x))).toBeLessThanOrEqual(SHEET.width)
        expect(Number(e.codes.get(y))).toBeGreaterThanOrEqual(0)
        expect(Number(e.codes.get(y))).toBeLessThanOrEqual(SHEET.height)
      }
    }
  })
})
