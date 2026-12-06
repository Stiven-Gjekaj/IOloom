import { XMLParser } from 'fast-xml-parser'

import { AML, amlId, schematicToAml } from '../aml-export'
import { projectFixture } from '../test-fixture'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  isArray: (n) => ['InternalElement', 'ExternalInterface', 'InternalLink', 'Attribute', 'RoleRequirements'].includes(n),
})
type X = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const roleOf = (e: X): string => e.RoleRequirements?.[0]?.['@RefBaseRoleClassPath'] ?? ''
const attr = (e: X, name: string): string | undefined => (e.Attribute ?? []).find((a: X) => a['@Name'] === name)?.Value
function all(e: X): X[] {
  return [e, ...(e.InternalElement ?? []).flatMap(all)]
}

describe('schematicToAml', () => {
  const s = projectFixture()
  const xml = schematicToAml(s, {
    title: 'Mixer <plant>',
    now: new Date('2026-12-05T10:00:00Z'),
    addressOf: (g) => (g.name === 'Start' ? '%IX0.0' : undefined),
  })
  const file: X = parser.parse(xml).CAEXFile
  const project: X = file.InstanceHierarchy.InternalElement[0]
  const elements = all(project)
  const byRole = (r: string) => elements.filter((e) => roleOf(e) === r)

  it('writes a CAEX 3.0 file of AutomationML, with IOloom as the source', () => {
    expect(file['@xmlns']).toBe('http://www.dke.de/CAEX')
    expect(file['@SchemaVersion']).toBe('3.0')
    expect(file['@FileName']).toBe('Mixer__plant_.aml')
    expect(file.SuperiorStandardVersion).toBe('AutomationML 2.10')
    expect(file.SourceDocumentInformation).toMatchObject({
      '@OriginName': 'IOloom',
      '@LastWritingDateTime': '2026-12-05T10:00:00.000Z',
      '@OriginProjectTitle': 'Mixer <plant>',
    })
    expect(project['@Name']).toBe('Mixer <plant>')
  })

  it('writes each device, sheet, wire, signal, and tank with its IOloom role', () => {
    expect(byRole(AML.device).map((e) => attr(e, 'Designation'))).toEqual(s.devices.map((d) => d.designation))
    expect(byRole(AML.sheet).map((e) => attr(e, 'Title'))).toEqual(['Inputs', 'Lamps'])
    expect(byRole(AML.wire)).toHaveLength(2)
    expect(byRole(AML.placement)).toHaveLength(4)
    expect(byRole(AML.signal).map((e) => e['@Name'])).toEqual(['Start', 'Level', 'Lamp'])
    expect(byRole(AML.tank).map((e) => e['@Name'])).toEqual(['Mixer tank', 'Empty'])
  })

  it('gives each signal a SignalInterface, its data, and its PLC address', () => {
    const start = byRole(AML.signal)[0]
    expect(start.ExternalInterface[0]).toMatchObject({
      '@Name': 'Value',
      '@ID': amlId.value('sig-start'),
      '@RefBaseClassPath': AML.signalInterface,
    })
    expect(attr(start, 'DataType')).toBe('BOOL')
    expect(attr(start, 'Comment')).toBe('Start & stop <main>')
    expect(attr(start, 'Address')).toBe('%IX0.0')
    expect(attr(byRole(AML.signal)[1], 'Address')).toBeUndefined()
  })

  it('joins a signal to its channel and its field device with internal links', () => {
    const card = s.devices[0].id
    const links: X[] = project.InternalLink
    expect(links).toContainEqual(
      expect.objectContaining({
        '@RefPartnerSideA': amlId.value('sig-start'),
        '@RefPartnerSideB': amlId.channel(card, 'DI0'),
      }),
    )
    expect(links).toContainEqual(
      expect.objectContaining({
        '@RefPartnerSideA': amlId.value('sig-lamp'),
        '@RefPartnerSideB': amlId.field(s.devices[3].id),
      }),
    )
    // Each side of each link is an interface in the file.
    const interfaceIds = new Set(elements.flatMap((e) => (e.ExternalInterface ?? []).map((i: X) => i['@ID'])))
    for (const l of links) {
      expect(interfaceIds).toContain(l['@RefPartnerSideA'])
      expect(interfaceIds).toContain(l['@RefPartnerSideB'])
    }
    // 2 links of signals and 1 of a field device, 5 of the tank (2 fill devices), 4 of the wire ends.
    expect(links).toHaveLength(12)
  })

  it('keeps the symbols in a SystemUnitClass library, with their .elmt text', () => {
    const lib = file.SystemUnitClassLib
    expect(lib['@Name']).toBe(AML.symbolLib)
    const classes: X[] = Array.isArray(lib.SystemUnitClass) ? lib.SystemUnitClass : [lib.SystemUnitClass]
    expect(classes.map((c) => attr(c, 'SymbolId')).sort()).toEqual(Object.keys(s.symbols).sort())
    expect(attr(classes.find((c) => attr(c, 'SymbolId') === 'lamp')!, 'Elmt')).toBe(s.symbols.lamp.xml)
  })
})
