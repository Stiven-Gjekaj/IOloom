/**
 * @jest-environment node
 */
// Work item S1: a performance test with a schematic of 50 sheets. Each sheet has 20 symbols and
// 19 wires, so the schematic has 1000 symbols and 950 wires. Each operation that works on the
// whole schematic must end in a time that a user does not wait for. Each limit is about 20 times
// the time on a laptop of 2026, so a slow runner passes and a slow change fails.
import { sheetToDxf } from '../exchange/dxf'
import { qetToSchematic } from '../exchange/qet-import'
import { schematicToQet } from '../exchange/qet-project'
import { schematicPdf } from '../export/pdf'
import { wireCheck } from '../model/checks'
import { wireNumbers } from '../model/nets'
import { addSheet, addWire, ids, placeSymbol } from '../model/ops'
import { emptySchematic, fromFiles, type Schematic, type SymbolCopy, toFiles } from '../model/schematic'
import { buildReport } from '../reports/reports'
import { renderSheetSvg } from '../schematic/render-sheet'

const relay: SymbolCopy = {
  id: 'relay',
  source: { library: 'user/test/relay.elmt', uuid: '{relay}' },
  xml:
    '<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><uuid uuid="{relay}"/>' +
    '<names><name lang="en">Relay</name></names><description>' +
    '<rect x="-10" y="-10" width="20" height="20" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    '<arc x="-6" y="-6" width="12" height="12" start="0" angle="180" style="line-style:normal;line-weight:normal;filling:none;color:black"/>' +
    '<terminal x="0" y="-20" orientation="n" name="A1" uuid="{a1}"/><terminal x="0" y="20" orientation="s" name="A2" uuid="{a2}"/>' +
    '</description></definition>',
}

function bigSchematic(): Schematic {
  let n = 0
  ids.next = () => `id-${++n}`
  let s = emptySchematic()
  for (let sheet = 0; sheet < 50; sheet++) {
    const added = addSheet(s, { title: `Sheet ${sheet + 1}`, project: 'Large plant' })
    s = added.schematic
    let previous: string | null = null
    for (let i = 0; i < 20; i++) {
      const at = { x: 80 + (i % 10) * 100, y: 150 + Math.floor(i / 10) * 250 }
      const placed = placeSymbol(s, added.sheetId, relay, at, 'Relay')
      s = placed.schematic
      if (previous) {
        const from = { placementId: previous, terminalId: '{a2}' }
        const to = { placementId: placed.placementId, terminalId: '{a1}' }
        s = addWire(s, added.sheetId, from, to)!.schematic
      }
      previous = placed.placementId
    }
  }
  return s
}

/** Runs the work and gives the time it took, in milliseconds. */
const timed = async (work: () => unknown): Promise<number> => {
  const start = performance.now()
  await work()
  return performance.now() - start
}

describe('a schematic of 50 sheets', () => {
  const s = bigSchematic()
  const times: Record<string, number> = {}

  afterAll(() => {
    // The times go into the log of CI, so a slow change shows before it reaches a limit.
    console.log(
      Object.entries(times)
        .map(([k, v]) => `${k}: ${Math.round(v)} ms`)
        .join('\n'),
    )
  })

  it('has 1000 symbols and 950 wires', () => {
    expect(s.sheets).toHaveLength(50)
    expect(s.sheets.flatMap((sh) => sh.placements)).toHaveLength(1000)
    expect(s.sheets.flatMap((sh) => sh.wires)).toHaveLength(950)
  })

  it('saves and loads its files', async () => {
    times['save and load'] = await timed(() => expect(fromFiles(toFiles(s)).sheets).toHaveLength(50))
    expect(times['save and load']).toBeLessThan(1000)
  })

  it('numbers its wires and checks its wiring', async () => {
    times['wire numbers and wire check'] = await timed(() => {
      expect(wireNumbers(s).size).toBe(950)
      wireCheck(s)
    })
    expect(times['wire numbers and wire check']).toBeLessThan(1000)
  })

  it('draws each sheet as SVG and as DXF', async () => {
    times['SVG and DXF of each sheet'] = await timed(() => {
      for (let i = 0; i < 50; i++) {
        renderSheetSvg(s, i)
        sheetToDxf(s, i)
      }
    })
    expect(times['SVG and DXF of each sheet']).toBeLessThan(3000)
  })

  it('writes its PDF of 51 pages', async () => {
    times['PDF'] = await timed(async () => expect((await schematicPdf(s)).length).toBeGreaterThan(0))
    expect(times['PDF']).toBeLessThan(6000)
  }, 60000)

  it('goes out as a QElectroTech project and comes back', async () => {
    times['QElectroTech out and back'] = await timed(() =>
      expect(qetToSchematic(schematicToQet(s, 'Large plant')).schematic.sheets).toHaveLength(50),
    )
    expect(times['QElectroTech out and back']).toBeLessThan(2000)
  })

  it('builds each report', async () => {
    times['reports'] = await timed(() => {
      for (const kind of ['parts', 'terminals', 'wires', 'cables', 'io'] as const) buildReport(kind, s, () => '')
    })
    expect(times['reports']).toBeLessThan(1000)
  })
})
