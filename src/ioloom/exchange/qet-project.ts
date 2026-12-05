// A schematic as a QElectroTech project (`.qet`), in the format of QElectroTech 0.90. A newer
// QElectroTech opens this format too. This file has no dependency on Node, Electron, or React.
//
// The parts of the format:
// - Each sheet is a `<diagram>`. Its title block fields are attributes of the diagram.
// - Each placement is an `<element>`. Its `type` names an element in the embedded collection,
//   `embed://import/ioloom/<name>.elmt`. The label of the element is the designation of the device.
// - Each terminal of an element has a number. A `<conductor>` joins two terminals by these
//   numbers. QElectroTech needs a number to be unique in its diagram; this writer makes it unique
//   in the project.
// - The `<collection>` holds the `.elmt` text of each symbol, so the project opens with no library.
import type { Placement, Schematic, SymbolCopy } from '../model/schematic'
import type { Orientation } from '../qet/model'
import { SHEET, sheetFrame, symbolOf } from '../schematic/geometry'

/** The format version of the project. QElectroTech 0.90 writes it, and later versions read it. */
export const QET_VERSION = '0.90'

/** The category of the embedded collection that holds the symbols of IOloom. */
export const QET_CATEGORY = 'ioloom'

/** The origin of the diagram on the sheet of IOloom: QElectroTech starts its diagram at the frame. */
export const QET_ORIGIN = { x: SHEET.margin, y: SHEET.margin } as const

const ORIENTATION_NUMBER: Record<Orientation, number> = { n: 0, e: 1, s: 2, w: 3 }

/** The length of the line of a terminal in QElectroTech. */
const TERMINAL_LENGTH = 4
const OUTWARD: Record<Orientation, [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }

/**
 * Where a project saves a terminal of an element: QElectroTech saves the point where the line of
 * the terminal meets the element, 4 units inside the point of the definition.
 */
export function qetTerminalDock(t: { x: number; y: number; orientation: Orientation }): { x: number; y: number } {
  const [dx, dy] = OUTWARD[t.orientation]
  return { x: t.x - TERMINAL_LENGTH * dx, y: t.y - TERMINAL_LENGTH * dy }
}

/** An attribute value with the five XML characters escaped. */
export const xmlEscape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

const attrs = (a: Record<string, string | number>): string =>
  Object.entries(a)
    .map(([k, v]) => `${k}="${xmlEscape(String(v))}"`)
    .join(' ')

/** The name of the element of a symbol in the embedded collection. */
export const qetElementName = (symbolId: string): string => `${symbolId.replace(/[^A-Za-z0-9_-]/g, '_')}.elmt`

/** The `<definition>` of a symbol, with no XML declaration before it. */
const definitionOf = (copy: SymbolCopy): string => copy.xml.replace(/^\s*<\?xml[^>]*\?>\s*/, '').trim()

/** The QElectroTech grid of the frame: the columns and rows of the sheet of IOloom. */
function borderAttrs(): Record<string, string | number> {
  const f = sheetFrame()
  return {
    cols: SHEET.columns,
    colsize: Math.round(f.columns[0].width),
    rows: SHEET.rows,
    rowsize: Math.round(f.rows[0].height),
    height: Math.round(f.inner.height),
    displaycols: 'true',
    displayrows: 'true',
  }
}

/** Writes the schematic as the text of a `.qet` file. The title is the title of the project. */
export function schematicToQet(s: Schematic, title: string): string {
  const devices = new Map(s.devices.map((d) => [d.id, d]))
  // Each terminal of each placement gets a project-wide number. A wire names its two ends by them.
  const terminalNumber = new Map<string, number>()
  let next = 0
  const key = (placementId: string, terminalId: string) => `${placementId}|${terminalId}`

  const elementXml = (p: Placement): string => {
    const copy = s.symbols[p.symbolId]
    if (!copy) return ''
    const symbol = symbolOf(copy)
    const terminals = symbol.terminals.map((t) => {
      const n = next++
      terminalNumber.set(key(p.id, t.id), n)
      const dock = qetTerminalDock(t)
      return `          <terminal ${attrs({ x: dock.x, y: dock.y, orientation: ORIENTATION_NUMBER[t.orientation], id: n })}/>`
    })
    const device = devices.get(p.deviceId)
    const info = [
      device?.designation ? ['label', device.designation] : null,
      device?.description ? ['comment', device.description] : null,
    ].filter((x): x is [string, string] => x !== null)
    return [
      `      <element ${attrs({
        type: `embed://import/${QET_CATEGORY}/${qetElementName(p.symbolId)}`,
        uuid: `{${p.id}}`,
        x: p.x - QET_ORIGIN.x,
        y: p.y - QET_ORIGIN.y,
        z: 10,
        orientation: p.rotation / 90,
        prefix: '',
        freezeLabel: 'false',
      })}>`,
      '        <terminals>',
      ...terminals,
      '        </terminals>',
      '        <inputs/>',
      '        <elementInformations>',
      ...info.map(
        ([name, value]) =>
          `          <elementInformation show="1" name="${name}">${xmlEscape(value)}</elementInformation>`,
      ),
      '        </elementInformations>',
      '      </element>',
    ].join('\n')
  }

  const diagrams = s.sheets.map((sh, i) => {
    const elements = sh.placements.map(elementXml).filter(Boolean)
    const conductors = sh.wires.flatMap((w) => {
      const a = terminalNumber.get(key(w.from.placementId, w.from.terminalId))
      const b = terminalNumber.get(key(w.to.placementId, w.to.terminalId))
      if (a === undefined || b === undefined) return []
      return [
        `      <conductor ${attrs({ terminal1: a, terminal2: b, num: w.wireNumber ?? '', type: 'multi', x: 0, y: 0 })}/>`,
      ]
    })
    const tb = sh.titleBlock
    return [
      `  <diagram ${attrs({
        order: i + 1,
        title: tb.title,
        author: tb.drawnBy,
        date: tb.date,
        indexrev: tb.revision,
        plant: tb.project,
        folio: '%id/%total',
        version: QET_VERSION,
        ...borderAttrs(),
      })}>`,
      '    <elements>',
      ...elements,
      '    </elements>',
      '    <conductors>',
      ...conductors,
      '    </conductors>',
      '  </diagram>',
    ].join('\n')
  })

  const used = [...new Set(s.sheets.flatMap((sh) => sh.placements.map((p) => p.symbolId)))]
  const collection = used
    .filter((id) => s.symbols[id])
    .map((id) =>
      [`      <element name="${xmlEscape(qetElementName(id))}">`, definitionOf(s.symbols[id]), '      </element>'].join(
        '\n',
      ),
    )

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<project ${attrs({ title, version: QET_VERSION })}>`,
    ...diagrams,
    '  <collection>',
    '    <category name="import">',
    '      <names><name lang="en">Imported elements</name></names>',
    `    <category name="${QET_CATEGORY}">`,
    '      <names><name lang="en">IOloom</name></names>',
    ...collection,
    '    </category>',
    '    </category>',
    '  </collection>',
    '</project>',
    '',
  ].join('\n')
}
