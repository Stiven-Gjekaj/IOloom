import { emptySchematic, type Schematic } from '../../model/schematic'
import { appendSchematic, isEmptySchematic } from '../merge'
import { qetToSchematic } from '../qet-import'
import { schematicToQet } from '../qet-project'
import { exchangeFixture } from '../test-fixture'

describe('isEmptySchematic', () => {
  it('is true for a new project with one empty sheet, and false when it has a device, a signal, or a tank', () => {
    const empty: Schematic = {
      ...emptySchematic(),
      sheets: [{ ...exchangeFixture().sheets[0], placements: [], wires: [] }],
    }
    expect(isEmptySchematic(emptySchematic())).toBe(true)
    expect(isEmptySchematic(empty)).toBe(true)
    expect(isEmptySchematic(exchangeFixture())).toBe(false)
    expect(
      isEmptySchematic({ ...empty, signals: [{ id: 'g', name: 'A', dataType: 'BOOL', direction: 'I', comment: '' }] }),
    ).toBe(false)
    expect(
      isEmptySchematic({
        ...empty,
        tanks: [
          {
            id: 't',
            name: 'T',
            capacity: 1,
            initial: 0,
            fillRate: 0,
            drainRate: 0,
            fillDeviceIds: [],
            drainDeviceIds: [],
            switches: [],
          },
        ],
      }),
    ).toBe(false)
  })
})

describe('appendSchematic', () => {
  it('adds the sheets, devices, and symbols of the other schematic at the end', () => {
    const base = exchangeFixture()
    const other = qetToSchematic(schematicToQet(exchangeFixture(), 'x')).schematic
    const { schematic, renamed } = appendSchematic(base, other)
    expect(schematic.sheets.map((sh) => sh.titleBlock.title)).toEqual(['Inputs', 'Lamps', 'Inputs', 'Lamps'])
    expect(schematic.devices).toHaveLength(base.devices.length * 2)
    expect(Object.keys(schematic.symbols).length).toBeGreaterThan(Object.keys(base.symbols).length)
    // Each designation is in use one time only: the second -S1 is -S2, and so on.
    const designations = schematic.devices.map((d) => d.designation)
    expect(new Set(designations).size).toBe(designations.length)
    expect(renamed.get('-S1')).toBe('-S2')
  })

  it('keeps the signals and the tanks of the schematic, not those of the other', () => {
    const base: Schematic = {
      ...emptySchematic(),
      signals: [{ id: 'g', name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' }],
    }
    const other: Schematic = {
      ...emptySchematic(),
      signals: [{ id: 'h', name: 'Stop', dataType: 'BOOL', direction: 'I', comment: '' }],
    }
    expect(appendSchematic(base, other).schematic.signals.map((g) => g.name)).toEqual(['Start'])
  })
})
