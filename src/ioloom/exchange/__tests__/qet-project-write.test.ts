import { XMLParser } from 'fast-xml-parser'

import { QET_ORIGIN, schematicToQet } from '../qet-project'
import { exchangeFixture } from '../test-fixture'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  isArray: (n) => ['diagram', 'element', 'conductor', 'terminal', 'elementInformation', 'category'].includes(n),
})
type X = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

describe('schematicToQet', () => {
  const s = exchangeFixture()
  const xml = schematicToQet(s, 'Mixer <plant>')
  const project: X = parser.parse(xml).project

  it('writes a project of the format of QElectroTech 0.90, with the title of the project', () => {
    expect(project['@version']).toBe('0.90')
    expect(project['@title']).toBe('Mixer <plant>')
  })

  it('writes a diagram for each sheet, with its title block fields', () => {
    expect(project.diagram.map((d: X) => d['@title'])).toEqual(['Inputs', 'Lamps'])
    expect(project.diagram[0]).toMatchObject({
      '@order': '1',
      '@author': 'A. Teacher',
      '@date': '2026-12-05',
      '@indexrev': 'B',
      '@plant': 'Mixer',
    })
  })

  it('writes an element for each placement, with its label, its comment, its place, and its turn', () => {
    const [card, pb] = project.diagram[0].elements.element as X[]
    expect(card['@type']).toBe('embed://import/ioloom/di8.elmt')
    expect(pb.elementInformations.elementInformation).toEqual([
      expect.objectContaining({ '@name': 'label', '#text': '-S1' }),
      expect.objectContaining({ '@name': 'comment', '#text': 'Start & stop <main>' }),
    ])
    expect([Number(pb['@x']), Number(pb['@y'])]).toEqual([600 - QET_ORIGIN.x, 300 - QET_ORIGIN.y])
    const lamp = (project.diagram[1].elements.element as X[])[1]
    expect(lamp['@orientation']).toBe('1')
  })

  it('joins the two terminals of each wire by their project-wide numbers, with the wire number', () => {
    const terminals = project.diagram.flatMap((d: X) =>
      d.elements.element.flatMap((e: X) => e.terminals.terminal.map((t: X) => t['@id'])),
    )
    expect(new Set(terminals).size).toBe(terminals.length)
    const [c] = project.diagram[0].conductors.conductor as X[]
    const pbTerminals = project.diagram[0].elements.element[1].terminals.terminal.map((t: X) => t['@id'])
    expect(pbTerminals).toContain(c['@terminal1'])
    expect(c['@num']).toBe('12')
  })

  it('saves each terminal at its dock point, 4 units inside the point of the definition, as QElectroTech does', () => {
    const pb = project.diagram[0].elements.element[1] as X
    expect(pb.terminals.terminal.map((t: X) => [t['@x'], t['@y'], t['@orientation']])).toEqual([
      ['0', '-16', '0'],
      ['0', '16', '2'],
    ])
  })

  it('embeds the definition of each symbol in the collection, one time', () => {
    const imported = project.collection.category[0]
    const ioloom = imported.category[0]
    expect(ioloom['@name']).toBe('ioloom')
    expect(ioloom.element.map((e: X) => e['@name']).sort()).toEqual([
      'button.elmt',
      'di8.elmt',
      'lamp.elmt',
      'terminal.elmt',
    ])
    expect(ioloom.element[0].definition).toBeDefined()
  })
})
