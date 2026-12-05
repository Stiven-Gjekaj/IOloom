import type { Schematic } from '../../model/schematic'
import { symbolOf } from '../../schematic/geometry'
import { collectionDefinitions, qetToSchematic } from '../qet-import'
import { schematicToQet } from '../qet-project'
import { exchangeFixture } from '../test-fixture'

/** The schematic with the IDs replaced by what they name, so two schematics compare by content. */
function content(s: Schematic) {
  const designation = new Map(s.devices.map((d) => [d.id, d.designation]))
  return s.sheets.map((sh) => {
    const where = new Map(sh.placements.map((p) => [p.id, p]))
    const end = (e: { placementId: string; terminalId: string }) => {
      const p = where.get(e.placementId)!
      const t = symbolOf(s.symbols[p.symbolId]).terminals.find((x) => x.id === e.terminalId)!
      return `${designation.get(p.deviceId)}:${t.name}`
    }
    return {
      titleBlock: sh.titleBlock,
      placements: sh.placements.map((p) => ({
        designation: designation.get(p.deviceId),
        x: p.x,
        y: p.y,
        rotation: p.rotation,
        symbol: symbolOf(s.symbols[p.symbolId]).names.en,
      })),
      wires: sh.wires.map((w) => ({ from: end(w.from), to: end(w.to), wireNumber: w.wireNumber })),
    }
  })
}

const project = (diagrams: string, collection: string) =>
  `<project title="T" version="0.100">${diagrams}<collection><category name="import"><names/>${collection}</category></collection></project>`

const oldElement = (name: string) =>
  `<element name="${name}"><definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20">` +
  '<names><name lang="en">Coil</name></names><description>' +
  '<line x1="0" y1="-20" x2="0" y2="20" style=""/>' +
  '<terminal x="0" y="-20" orientation="n"/><terminal x="0" y="20" orientation="s"/>' +
  '</description></definition></element>'

describe('qetToSchematic', () => {
  it('reads back what schematicToQet wrote, with no change of content', () => {
    const s = exchangeFixture()
    const back = qetToSchematic(schematicToQet(s, 'Mixer'))
    expect(back.warnings).toEqual([])
    expect(back.title).toBe('Mixer')
    expect(content(back.schematic)).toEqual(content(s))
    expect(back.schematic.devices.find((d) => d.designation === '-S1')?.description).toBe('Start & stop <main>')
  })

  it('gives each terminal of an old element a UUID, and finds the terminals by their dock point', () => {
    const xml = project(
      '<diagram title="One"><elements>' +
        '<element type="embed://import/relays/coil.elmt" uuid="{a}" x="100" y="100" orientation="0"><terminals>' +
        '<terminal x="0" y="-16" orientation="0" id="7"/><terminal x="0" y="16" orientation="2" id="8"/></terminals>' +
        '<elementInformations><elementInformation name="label">-K1</elementInformation></elementInformations></element>' +
        '<element type="embed://import/relays/coil.elmt" uuid="{b}" x="300" y="100" orientation="0"><terminals>' +
        '<terminal x="0" y="-16" orientation="0" id="9"/><terminal x="0" y="16" orientation="2" id="10"/></terminals>' +
        '<elementInformations><elementInformation name="label">-K1</elementInformation></elementInformations></element>' +
        '</elements><conductors><conductor terminal1="8" terminal2="9" num="5"/></conductors></diagram>',
      `<category name="relays"><names/>${oldElement('coil.elmt')}</category>`,
    )
    const { schematic: s, warnings } = qetToSchematic(xml)
    expect(warnings).toEqual([])
    const terminals = symbolOf(Object.values(s.symbols)[0]).terminals.map((t) => t.id)
    expect(terminals.every((id) => id.length > 0)).toBe(true)
    expect(new Set(terminals).size).toBe(2)
    // Two elements with the label -K1 are one device.
    expect(s.devices.map((d) => d.designation)).toEqual(['-K1'])
    expect(content(s)[0].wires).toEqual([{ from: '-K1:', to: '-K1:', wireNumber: '5' }])
  })

  it('finds a terminal at a decimal place, such as 3.24 in the definition and -0.76 in the project', () => {
    const def =
      '<element name="sw.elmt"><definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20">' +
      '<names><name lang="en">Switch</name></names><description>' +
      '<terminal x="0" y="3.24" orientation="s" name="P1" uuid="{p1}"/><terminal x="10" y="3.24" orientation="s" name="P2" uuid="{p2}"/>' +
      '</description></definition></element>'
    const element = (uuid: string, x: number, first: number) =>
      `<element type="embed://import/sw.elmt" uuid="${uuid}" x="${x}" y="100"><terminals>` +
      `<terminal x="0" y="-0.76" orientation="2" id="${first}"/><terminal x="10" y="-0.759" orientation="2" id="${first + 1}"/>` +
      '</terminals></element>'
    const xml = project(
      `<diagram title="One"><elements>${element('{a}', 100, 0)}${element('{b}', 300, 2)}</elements>` +
        '<conductors><conductor terminal1="1" terminal2="2"/></conductors></diagram>',
      def,
    )
    const { schematic: s, warnings } = qetToSchematic(xml)
    expect(warnings).toEqual([])
    const [wire] = content(s)[0].wires
    expect([wire.from.split(':')[1], wire.to.split(':')[1]]).toEqual(['P2', 'P1'])
  })

  it('reads the terminal numbers of each diagram apart, because each diagram counts from 0 again', () => {
    const diagram = (title: string, label: string) =>
      `<diagram title="${title}"><elements>` +
      `<element type="embed://import/relays/coil.elmt" uuid="{${title}}" x="100" y="100" orientation="0"><terminals>` +
      '<terminal x="0" y="-16" orientation="0" id="0"/><terminal x="0" y="16" orientation="2" id="1"/></terminals>' +
      `<elementInformations><elementInformation name="label">${label}</elementInformation></elementInformations></element>` +
      '</elements><conductors><conductor terminal1="0" terminal2="1"/></conductors></diagram>'
    const xml = project(
      diagram('One', '-K1') + diagram('Two', '-K2'),
      `<category name="relays"><names/>${oldElement('coil.elmt')}</category>`,
    )
    const { schematic: s, warnings } = qetToSchematic(xml)
    expect(warnings).toEqual([])
    expect(content(s).map((sh) => sh.wires[0].from)).toEqual(['-K1:', '-K2:'])
  })

  it('reads a conductor of QElectroTech 0.100, which names its elements and terminals by UUID', () => {
    const def =
      '<element name="lamp.elmt"><definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20">' +
      '<names><name lang="en">Lamp</name></names><description>' +
      '<terminal x="0" y="-20" orientation="n" name="X1" uuid="{t1}"/><terminal x="0" y="20" orientation="s" name="X2" uuid="{t2}"/>' +
      '</description></definition></element>'
    const element = (uuid: string, x: number) =>
      `<element type="embed://import/lamp.elmt" uuid="${uuid}" x="${x}" y="100" orientation="0"><terminals/></element>`
    const xml = project(
      `<diagram title="One"><elements>${element('{e1}', 100)}${element('{e2}', 300)}</elements>` +
        '<conductors><conductor element1="{e1}" terminal1="{t2}" element2="{e2}" terminal2="{t1}"/></conductors></diagram>',
      def,
    )
    const { schematic: s, warnings } = qetToSchematic(xml)
    expect(warnings).toEqual([])
    expect(s.devices.map((d) => d.designation)).toEqual(['-P1', '-P2'])
    expect(content(s)[0].wires).toEqual([{ from: '-P1:X2', to: '-P2:X1', wireNumber: undefined }])
  })

  it('warns about an element with no definition, and goes on', () => {
    const xml = project(
      '<diagram title="One"><elements><element type="embed://import/x.elmt" uuid="{a}" x="0" y="0"/></elements></diagram>',
      '',
    )
    expect(qetToSchematic(xml).warnings).toEqual([
      'An element of the sheet "One" has no definition in the project: embed://import/x.elmt.',
    ])
  })

  it('refuses a file that is not a project', () => {
    expect(() => qetToSchematic('<definition/>')).toThrow('not a QElectroTech project')
  })
})

describe('collectionDefinitions', () => {
  it('reads the XML entities in a name, as the type of an element has them read', () => {
    const defs = collectionDefinitions(
      project('', `<category name="a&amp;b"><names/>${oldElement('c.elmt')}</category>`),
    )
    expect([...defs.keys()]).toEqual(['import/a&b/c.elmt'])
  })

  it('gives each definition by its path in the categories', () => {
    const defs = collectionDefinitions(
      project(
        '',
        `<category name="a"><names/><category name="b"><names/>${oldElement('c.elmt')}</category></category>`,
      ),
    )
    expect([...defs.keys()]).toEqual(['import/a/b/c.elmt'])
  })
})
