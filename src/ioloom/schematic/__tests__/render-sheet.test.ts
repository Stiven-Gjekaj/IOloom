import { addSheet, addWire, ids, placeSymbol, setTitleBlock } from '../../model/ops'
import { emptySchematic, type SymbolCopy } from '../../model/schematic'
import { renderSheetSvg } from '../render-sheet'
import { titleCells } from '../sheet-ops'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

// A small element of its own, with one terminal on top and one at the bottom.
const copy: SymbolCopy = {
  id: 'coil',
  source: { library: 'x', uuid: '{c}' },
  xml:
    `<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><uuid uuid="{c}"/>` +
    `<names><name lang="en">Coil</name></names><description><rect x="-10" y="-10" width="20" height="20"/>` +
    `<terminal uuid="{top}" x="0" y="-20" orientation="n"/><terminal uuid="{bottom}" x="0" y="20" orientation="s"/>` +
    `</description></definition>`,
}

function sheet() {
  const a = addSheet(emptySchematic())
  const s = setTitleBlock(a.schematic, a.sheetId, { title: 'Motor <start> & stop', drawnBy: 'SG' })
  const b = placeSymbol(s, a.sheetId, copy, { x: 200, y: 200 }, 'Coil')
  const c = placeSymbol(b.schematic, a.sheetId, copy, { x: 300, y: 200 }, 'Coil')
  const w = addWire(
    c.schematic,
    a.sheetId,
    { placementId: b.placementId, terminalId: '{bottom}' },
    { placementId: c.placementId, terminalId: '{bottom}' },
  )
  return w!.schematic
}

describe('the sheet renderer', () => {
  it('draws the frame, the escaped title block, the symbols, the designations, and the wires', () => {
    const svg = renderSheetSvg(sheet(), 0)
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1190pt" height="842pt"/)
    expect(svg).toContain('Motor &lt;start&gt; &amp; stop')
    expect(svg).toContain('>-K1</text>')
    expect(svg).toContain('>-K2</text>')
    expect(svg).toContain('<g transform="translate(200 200)">')
    expect(svg).toContain('points="200,220 200,230 300,230 300,220"')
    // The wire number of the only net.
    expect(svg).toMatch(/>1<\/text>/)
    expect(svg).toContain('>1 / 1</text>')
  })

  it('gives the cells of the title block in its corner', () => {
    const s = sheet()
    const cells = titleCells(s.sheets[0], 0, 3)
    expect(cells.map((c) => c.label)).toEqual(['Title', 'Project', 'Drawn by', 'Date', 'Revision', 'Sheet'])
    expect(cells.find((c) => c.label === 'Sheet')?.value).toBe('1 / 3')
    expect(cells.find((c) => c.label === 'Drawn by')?.value).toBe('SG')
  })

  it('refuses a sheet that does not exist', () => {
    expect(() => renderSheetSvg(sheet(), 4)).toThrow('There is no sheet 5.')
  })
})
