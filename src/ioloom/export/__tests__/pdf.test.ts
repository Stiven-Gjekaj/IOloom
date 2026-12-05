/**
 * @jest-environment node
 */
import { PDFDocument } from 'pdf-lib'

import { addSheet, addWire, ids, placeSymbol, setTitleBlock } from '../../model/ops'
import { emptySchematic, type Placement, type Schematic, type SymbolCopy } from '../../model/schematic'
import { pdfColour, primitivePath, schematicPdf } from '../pdf'

let n = 0
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
})

// A small element of its own with each kind of primitive.
const copy: SymbolCopy = {
  id: 'all',
  source: { library: 'x', uuid: '{a}' },
  xml:
    `<definition type="element" width="40" height="40" hotspot_x="20" hotspot_y="20"><uuid uuid="{a}"/>` +
    `<names><name lang="en">Lamp</name></names><description>` +
    `<line x1="-20" y1="0" x2="20" y2="0" style="line-style:dashed"/><rect x="-10" y="-10" width="20" height="20" style="filling:red"/>` +
    `<ellipse x="-5" y="-5" width="10" height="10"/><arc x="-8" y="-8" width="16" height="16" start="0" angle="90"/>` +
    `<polygon x1="0" y1="0" x2="5" y2="5" x3="0" y3="5"/><text x="0" y="0" text="L" size="9"/>` +
    `<dynamic_text x="0" y="10" font="Sans,9"><text>Tag</text></dynamic_text>` +
    `<terminal uuid="{t1}" x="0" y="-20" orientation="n"/><terminal uuid="{t2}" x="0" y="20" orientation="s"/>` +
    `</description></definition>`,
}

function twoSheets(): Schematic {
  const a = addSheet(emptySchematic())
  let s = setTitleBlock(a.schematic, a.sheetId, { title: 'Control' })
  const p1 = placeSymbol(s, a.sheetId, copy, { x: 200, y: 200 }, 'Lamp')
  const p2 = placeSymbol(p1.schematic, a.sheetId, copy, { x: 300, y: 200 }, 'Lamp')
  s = addWire(
    p2.schematic,
    a.sheetId,
    { placementId: p1.placementId, terminalId: '{t2}' },
    { placementId: p2.placementId, terminalId: '{t2}' },
  )!.schematic
  const b = addSheet(s, { title: 'Power' })
  return placeSymbol(b.schematic, b.sheetId, copy, { x: 100, y: 100 }, 'Lamp').schematic
}

describe('the PDF export', () => {
  it('writes a page of contents, then one A3 landscape page for each sheet', async () => {
    const bytes = await schematicPdf(twoSheets(), undefined, 'Motor start')
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(3)
    expect(doc.getPage(0).getSize()).toEqual({ width: 1190, height: 842 })
    expect(doc.getTitle()).toBe('Motor start')
  })

  it('refuses a schematic with no sheet', async () => {
    await expect(schematicPdf(emptySchematic())).rejects.toThrow('no sheet')
  })

  it('turns and moves the outline of a primitive as its placement', () => {
    const at: Placement = { id: 'p', deviceId: 'd', symbolId: 's', x: 100, y: 50, rotation: 90 }
    const style = { stroke: 'black', fill: 'none', hatch: null, width: 1, dash: null }
    expect(primitivePath({ kind: 'line', x1: 0, y1: -20, x2: 0, y2: 0, style }, at)?.d).toBe('M120 50 L100 50')
    expect(primitivePath({ kind: 'rect', x: 0, y: 0, w: 10, h: 5, rx: 0, ry: 0, style }, at)).toEqual({
      d: 'M100 50 L100 60 L95 60 L95 50 Z',
      closed: true,
    })
    // A turn of 90 degrees swaps the radii of an ellipse.
    expect(primitivePath({ kind: 'ellipse', cx: 0, cy: 0, rx: 10, ry: 4, style }, at)?.d).toContain('A4 10 0 1 0')
    expect(primitivePath({ kind: 'text', x: 0, y: 0, text: 'a', size: 9, color: 'black', rotation: 0 }, at)).toBeNull()
  })

  it('reads the colours of the model', () => {
    expect(pdfColour('none')).toBeNull()
    expect(pdfColour('#ff0000')).toEqual(pdfColour('red'))
    expect(pdfColour('#f00')).toEqual(pdfColour('red'))
    expect(pdfColour('unknownname')).toEqual(pdfColour('black'))
  })
})
