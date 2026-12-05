import { emptySchematic } from '../../model/schematic'
import { boundsOf, sheetFrame, symbolOf } from '../../schematic/geometry'
import { sheetToDxf } from '../dxf'
import { addDrawingSheet, readDxf } from '../dxf-import'
import { exchangeFixture } from '../test-fixture'

const dxf = (entities: string[]) =>
  [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    ...entities,
    '0',
    'ENDSEC',
    '0',
    'EOF',
    '',
  ].join('\n')

const sample = dxf([
  ...['0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '100', '21', '0'],
  ...['0', 'CIRCLE', '8', '0', '10', '50', '20', '50', '40', '10'],
  ...['0', 'ARC', '8', '0', '10', '50', '20', '50', '40', '20', '50', '0', '51', '90'],
  ...[
    '0',
    'LWPOLYLINE',
    '8',
    '0',
    '90',
    '3',
    '70',
    '1',
    '10',
    '0',
    '20',
    '0',
    '10',
    '10',
    '20',
    '0',
    '10',
    '10',
    '20',
    '10',
  ],
  ...['0', 'POLYLINE', '8', '0', '66', '1', '70', '0'],
  ...['0', 'VERTEX', '8', '0', '10', '1', '20', '2'],
  ...['0', 'VERTEX', '8', '0', '10', '3', '20', '4'],
  ...['0', 'SEQEND', '8', '0'],
  ...['0', 'TEXT', '8', '0', '10', '5', '20', '80', '40', '5', '1', 'Tank 20%%dC'],
  ...['0', 'INSERT', '8', '0', '2', 'BLOCK1', '10', '0', '20', '0'],
])

describe('readDxf', () => {
  it('reads lines, circles, arcs, both kinds of polyline, and texts, and counts the rest', () => {
    const d = readDxf(sample)
    expect(d.entities.map((e) => e.kind)).toEqual(['line', 'circle', 'arc', 'polyline', 'polyline', 'text'])
    expect(d.entities[3]).toEqual({
      kind: 'polyline',
      points: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      closed: true,
    })
    expect(d.entities[4]).toEqual({
      kind: 'polyline',
      points: [
        [1, 2],
        [3, 4],
      ],
      closed: false,
    })
    expect(d.entities[5]).toMatchObject({ kind: 'text', text: 'Tank 20°C', height: 5 })
    expect(d.skipped).toEqual({ INSERT: 1 })
  })

  it('reads what sheetToDxf wrote: each line, circle, and text of the sheet', () => {
    const written = sheetToDxf(exchangeFixture(), 0)
    const d = readDxf(written)
    const count = (type: string) => written.split('\n').filter((l, i, all) => l === '0' && all[i + 1] === type).length
    expect(d.entities.filter((e) => e.kind === 'line')).toHaveLength(count('LINE'))
    expect(d.entities.filter((e) => e.kind === 'circle')).toHaveLength(count('CIRCLE'))
    expect(d.entities.filter((e) => e.kind === 'text').map((e) => (e.kind === 'text' ? e.text : ''))).toContain('-S1')
  })

  it('refuses a file with no ENTITIES section', () => {
    expect(() => readDxf('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n')).toThrow('no ENTITIES section')
  })
})

describe('addDrawingSheet', () => {
  it('adds a sheet with the drawing as one symbol that fits the drawing area above the title block', () => {
    const { schematic: s, sheetId } = addDrawingSheet(emptySchematic(), 'pump room.dxf', readDxf(sample))
    const sheet = s.sheets.find((sh) => sh.id === sheetId)!
    expect(sheet.titleBlock.title).toBe('pump room')
    expect(sheet.placements).toHaveLength(1)
    const symbol = symbolOf(s.symbols[sheet.placements[0].symbolId])
    expect(symbol.terminals).toEqual([])
    expect(symbol.primitives.map((p) => p.kind)).toEqual(['line', 'ellipse', 'arc', 'polygon', 'polygon', 'text'])
    const box = boundsOf(sheet.placements[0], symbol)
    const frame = sheetFrame()
    expect(box.x).toBeGreaterThanOrEqual(frame.inner.x)
    expect(box.x + box.width).toBeLessThanOrEqual(frame.inner.x + frame.inner.width)
    expect(box.y + box.height).toBeLessThanOrEqual(frame.titleBlock.y)
    expect(s.devices[0]).toMatchObject({ designation: '', description: 'Drawing pump room.dxf' })
  })

  it('refuses a drawing with nothing that it can read', () => {
    expect(() => addDrawingSheet(emptySchematic(), 'x.dxf', { entities: [], skipped: { INSERT: 2 } })).toThrow(
      'has no line',
    )
  })
})
