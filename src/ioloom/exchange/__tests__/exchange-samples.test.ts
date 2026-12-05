/**
 * @jest-environment node
 */
// The exit test of P9 (docs/roadmap.md) runs in the exchange job of CI. This file gives that job
// its files, and reads the files of other tools:
// - With EXCHANGE_SAMPLES_DIR set, it writes the Tank Fill example as `tank_fill.qet` and its
//   sheet as `tank_fill-sheet-1.dxf`. The job then opens them in QElectroTech and LibreCAD.
// - With QET_EXAMPLE set to a project that QElectroTech wrote, it reads that project.
// - With QET_SAVED set to the Tank Fill export after QElectroTech saved it again, it reads it and
//   finds each device and each wire of the example.
// With none set, the tests do nothing.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { fromFiles } from '../../model/schematic'
import { sheetToDxf } from '../dxf'
import { qetToSchematic } from '../qet-import'
import { schematicToQet } from '../qet-project'

const samples = process.env.EXCHANGE_SAMPLES_DIR
const qetExample = process.env.QET_EXAMPLE
const qetSaved = process.env.QET_SAVED

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))

function tankFill() {
  const dir = join(__dirname, '..', '..', '..', '..', 'resources', 'examples', 'tank_fill', 'ioloom')
  return fromFiles(
    Object.fromEntries(walk(dir).map((f) => [relative(dir, f).replace(/\\/g, '/'), readFileSync(f, 'utf8')])),
  )
}

;(samples ? it : it.skip)('writes the Tank Fill example as a QElectroTech project and as DXF', () => {
  const s = tankFill()
  mkdirSync(samples!, { recursive: true })
  const qet = schematicToQet(s, 'Tank Fill')
  writeFileSync(join(samples!, 'tank_fill.qet'), qet)
  writeFileSync(join(samples!, 'tank_fill-sheet-1.dxf'), sheetToDxf(s, 0))
  // The project opens in IOloom again with each placement and each wire.
  const back = qetToSchematic(qet)
  expect(back.warnings).toEqual([])
  expect(back.schematic.sheets[0].placements).toHaveLength(s.sheets[0].placements.length)
  expect(back.schematic.sheets[0].wires).toHaveLength(s.sheets[0].wires.length)
})
;(qetExample ? it : it.skip)('reads a project that QElectroTech wrote, with no warning', () => {
  const { schematic, warnings } = qetToSchematic(readFileSync(qetExample!, 'utf8'))
  expect(warnings).toEqual([])
  expect(schematic.sheets.length).toBeGreaterThan(0)
  expect(schematic.sheets.flatMap((sh) => sh.placements).length).toBeGreaterThan(10)
  expect(schematic.sheets.flatMap((sh) => sh.wires).length).toBeGreaterThan(10)
})
;(qetSaved ? it : it.skip)('reads the Tank Fill project that QElectroTech saved, with each device and wire', () => {
  const s = tankFill()
  const { schematic, warnings } = qetToSchematic(readFileSync(qetSaved!, 'utf8'))
  expect(warnings).toEqual([])
  const designations = (x: typeof s) => x.devices.map((d) => d.designation).sort()
  expect(designations(schematic)).toEqual(designations(s))
  expect(schematic.sheets[0].placements).toHaveLength(s.sheets[0].placements.length)
  expect(schematic.sheets[0].wires).toHaveLength(s.sheets[0].wires.length)
})
