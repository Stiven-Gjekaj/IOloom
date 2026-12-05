import { fromFiles, toFiles } from '../../model/schematic'
import { schematicToAml } from '../aml-export'
import { amlToSchematic } from '../aml-import'
import { projectFixture } from '../test-fixture'

describe('amlToSchematic', () => {
  // The exit test of P16 (docs/roadmap.md): an export, then an import into an empty project, gives
  // the same signals, devices, and links.
  it('reads its own export back into the same project', () => {
    const s = projectFixture()
    const r = amlToSchematic(schematicToAml(s, { title: 'Mixer <plant>' }))
    expect(r.warnings).toEqual([])
    expect(r.title).toBe('Mixer <plant>')
    expect(r.schematic.signals).toEqual(s.signals)
    expect(r.schematic.devices).toEqual(s.devices)
    expect(r.schematic.tanks).toEqual(s.tanks)
    expect(r.schematic.sheets).toEqual(s.sheets)
    expect(r.schematic.symbols).toEqual(s.symbols)
  })

  it('gives a project that saves and opens with the same files', () => {
    const s = projectFixture()
    const imported = amlToSchematic(schematicToAml(s, { title: 'Mixer' })).schematic
    expect(toFiles(imported)).toEqual(toFiles(s))
    expect(fromFiles(toFiles(imported))).toEqual(fromFiles(toFiles(s)))
  })

  it('keeps the order of the placements on a sheet', () => {
    const s = projectFixture()
    const reversed = { ...s, sheets: s.sheets.map((sh) => ({ ...sh, placements: [...sh.placements].reverse() })) }
    const r = amlToSchematic(schematicToAml(reversed, { title: 'x' })).schematic
    expect(r.sheets.map((sh) => sh.placements.map((p) => p.id))).toEqual(
      reversed.sheets.map((sh) => sh.placements.map((p) => p.id)),
    )
  })

  it('reads the elements with an IOloom role and gives a warning for the others', () => {
    const xml = `<?xml version="1.0"?>
<CAEXFile xmlns="http://www.dke.de/CAEX" SchemaVersion="3.0" FileName="a.aml">
  <SourceDocumentInformation OriginName="Other" OriginID="o" OriginVersion="1" LastWritingDateTime="2026-12-05T00:00:00Z"/>
  <InstanceHierarchy Name="Line">
    <InternalElement Name="Robot" ID="r1">
      <RoleRequirements RefBaseRoleClassPath="AutomationMLBaseRoleClassLib/AutomationMLBaseRole/Resource"/>
    </InternalElement>
    <InternalElement Name="Start" ID="g1">
      <Attribute Name="DataType"><Value>REAL</Value></Attribute>
      <Attribute Name="Direction"><Value>Q</Value></Attribute>
      <RoleRequirements RefBaseRoleClassPath="IOloomRoleClassLib/Signal"/>
    </InternalElement>
  </InstanceHierarchy>
</CAEXFile>`
    const r = amlToSchematic(xml)
    expect(r.schematic.signals).toEqual([{ id: 'g1', name: 'Start', dataType: 'REAL', direction: 'Q', comment: '' }])
    expect(r.warnings).toEqual([
      '1 element with the role "AutomationMLBaseRoleClassLib/AutomationMLBaseRole/Resource" not read.',
    ])
    expect(r.title).toBe('Line')
  })

  it('refuses a file that is not CAEX', () => {
    expect(() => amlToSchematic('<project/>')).toThrow('not an AutomationML file')
  })
})
