import {
  DEVICES_FILE,
  emptyTitleBlock,
  FORMAT_VERSION,
  fromFiles,
  ROOT_FILE,
  type Schematic,
  SchematicFileError,
  sheetPath,
  SIGNALS_FILE,
  symbolPath,
  tankPath,
  toFiles,
} from '../schematic'
import { dropDeadSignalLinks } from '../schematic'

// Each test builds its own schematic.
function sample(): Schematic {
  return {
    devices: [
      { id: 'd1', designation: '-K1', description: 'Main contactor' },
      { id: 'd-unused', designation: '-X9', description: '' },
    ],
    symbols: {
      coil: { id: 'coil', source: { library: 'qet/coil.elmt', uuid: '{c}' }, xml: '<definition/>' },
      unused: { id: 'unused', source: { library: 'qet/x.elmt', uuid: '{x}' }, xml: '<definition/>' },
    },
    sheets: [
      {
        id: 's1',
        titleBlock: { ...emptyTitleBlock(), title: 'Control' },
        placements: [
          { id: 'p1', deviceId: 'd1', symbolId: 'coil', x: 100, y: 200, rotation: 90 },
          { id: 'p2', deviceId: 'd1', symbolId: 'coil', x: 300, y: 200, rotation: 0 },
        ],
        wires: [
          {
            id: 'w1',
            from: { placementId: 'p1', terminalId: '{t1}' },
            to: { placementId: 'p2', terminalId: '{t2}' },
            bends: [{ x: 200, y: 250 }],
            wireNumber: '7',
          },
        ],
      },
    ],
    signals: [
      {
        id: 'g1',
        name: 'Start',
        dataType: 'BOOL',
        direction: 'I',
        comment: 'Start button',
        channel: { deviceId: 'd1', terminal: 'DI0' },
      },
    ],
    tanks: [
      {
        id: 't1',
        name: 'Tank 1',
        capacity: 1000,
        initial: 100,
        fillRate: 50,
        drainRate: 20,
        fillDeviceIds: ['d1'],
        drainDeviceIds: [],
        demand: { steps: [{ from: 0, flow: 5 }], repeat: 60 },
        feedbacks: [{ deviceId: 'd1', of: 'd1' }],
        flowSwitchIds: ['d1'],
        switches: [
          { deviceId: 'd1', at: 80 },
          { deviceId: 'd1', at: 10, below: true, contact: 'NC' },
        ],
        transmitter: { deviceId: 'd1', min: 200, max: 1000 },
      },
    ],
  }
}

describe('the schematic files', () => {
  it('reads back what it writes, with no unused device or symbol', () => {
    const files = toFiles(sample())
    expect(Object.keys(files).sort()).toEqual(
      [DEVICES_FILE, ROOT_FILE, SIGNALS_FILE, sheetPath('s1'), symbolPath('coil'), tankPath('t1')].sort(),
    )
    const back = fromFiles(files)
    const expected = sample()
    expected.devices = expected.devices.filter((d) => d.id === 'd1')
    delete expected.symbols.unused
    expect(back).toEqual(expected)
  })

  it('gives an empty schematic for a project with no schematic', () => {
    expect(fromFiles({})).toEqual({ devices: [], sheets: [], symbols: {}, signals: [], tanks: [] })
  })

  it('reads a project from IOloom 0.5, which has no plant folder, with no tanks', () => {
    const files = toFiles(sample())
    delete files[tankPath('t1')]
    expect(fromFiles(files).tanks).toEqual([])
  })

  it('reads a tank file of IOloom 1.0, which has one fill device and one drain device', () => {
    const files = toFiles(sample())
    const { fillDeviceIds: _f, drainDeviceIds: _d, ...old } = sample().tanks[0]
    files[tankPath('t1')] = JSON.stringify({
      formatVersion: 1,
      tank: { ...old, fillDeviceId: 'd1', drainDeviceId: 'd2' },
    })
    expect(fromFiles(files).tanks[0]).toEqual({ ...sample().tanks[0], fillDeviceIds: ['d1'], drainDeviceIds: ['d2'] })
    files[tankPath('t1')] = JSON.stringify({ formatVersion: 1, tank: old })
    expect(fromFiles(files).tanks[0]).toEqual({ ...sample().tanks[0], fillDeviceIds: [], drainDeviceIds: [] })
  })

  it('names a transmitter whose value at 0 % is not less than its value at 100 %', () => {
    const files = toFiles(sample())
    const tank = { ...sample().tanks[0], transmitter: { deviceId: 'd1', min: 1000, max: 1000 } }
    files[tankPath('t1')] = JSON.stringify({ formatVersion: 1, tank })
    expect(() => fromFiles(files)).toThrow(/tank\.transmitter: the value at 0 %/)
  })

  it('names a tank file that is not valid', () => {
    const files = toFiles(sample())
    files[tankPath('t1')] = JSON.stringify({ formatVersion: 1, tank: { ...sample().tanks[0], capacity: 0 } })
    expect(() => fromFiles(files)).toThrow(/ioloom\/plant\/t1\.json: tank\.capacity/)
  })

  it('removes the links of a tank to a device that no placement uses', () => {
    const s = sample()
    s.tanks[0] = {
      ...s.tanks[0],
      fillDeviceIds: ['d1', 'd-unused'],
      drainDeviceIds: ['d-unused'],
      feedbacks: [...s.tanks[0].feedbacks!, { deviceId: 'd1', of: 'd-unused' }],
      flowSwitchIds: ['d1', 'd-unused'],
      switches: [...s.tanks[0].switches, { deviceId: 'd-unused', at: 20 }],
    }
    expect(dropDeadSignalLinks(s).tanks).toEqual(sample().tanks)
    expect(dropDeadSignalLinks(sample())).toEqual(sample())
  })

  it('keeps the board in ioloom.json, and reads a file with no board as no board', () => {
    const s = { ...sample(), board: 'raspberry-pi-openplc' }
    const files = toFiles(s)
    expect(JSON.parse(files[ROOT_FILE])).toMatchObject({ board: 'raspberry-pi-openplc' })
    expect(fromFiles(files).board).toBe('raspberry-pi-openplc')
    const none = toFiles(sample())
    expect(JSON.parse(none[ROOT_FILE])).not.toHaveProperty('board')
    expect(fromFiles(none)).not.toHaveProperty('board')
  })

  it('reads a project from IOloom 0.3, which has no signal file, with no signals', () => {
    const files = toFiles(sample())
    delete files[SIGNALS_FILE]
    expect(fromFiles(files).signals).toEqual([])
  })

  it('names the signal file when a signal is not valid', () => {
    const files = toFiles(sample())
    files[SIGNALS_FILE] = JSON.stringify({ formatVersion: 1, signals: [{ id: 'g', name: 'X', dataType: 'WORD' }] })
    expect(() => fromFiles(files)).toThrow(/ioloom\/signals\.json: signals\.0\.dataType/)
  })

  it('makes a file name that is safe from an ID', () => {
    expect(sheetPath('a/../b c')).toBe('sheets/a____b_c.json')
  })

  it('names the file and the field of a value that is not valid', () => {
    const files = toFiles(sample())
    const sheet = JSON.parse(files[sheetPath('s1')])
    sheet.sheet.placements[0].rotation = 45
    files[sheetPath('s1')] = JSON.stringify(sheet)
    expect(() => fromFiles(files)).toThrow(SchematicFileError)
    expect(() => fromFiles(files)).toThrow(/ioloom\/sheets\/s1\.json: sheet\.placements\.0\.rotation/)
  })

  it('refuses a file of a newer format', () => {
    const files = toFiles(sample())
    files[DEVICES_FILE] = JSON.stringify({ formatVersion: FORMAT_VERSION + 1, devices: [] })
    expect(() => fromFiles(files)).toThrow(`format ${FORMAT_VERSION + 1}`)
  })

  it('refuses a missing file, bad JSON, a missing device, and a wire to a missing placement', () => {
    const missing = toFiles(sample())
    delete missing[symbolPath('coil')]
    expect(() => fromFiles(missing)).toThrow('symbols/coil.json: the file is missing.')

    const bad = toFiles(sample())
    bad[ROOT_FILE] = '{'
    expect(() => fromFiles(bad)).toThrow('ioloom/ioloom.json: the file is not valid JSON')

    const noDevice = toFiles(sample())
    noDevice[DEVICES_FILE] = JSON.stringify({ formatVersion: 1, devices: [] })
    expect(() => fromFiles(noDevice)).toThrow('names device d1')

    const s = sample()
    s.sheets[0].wires[0].to.placementId = 'gone'
    expect(() => fromFiles(toFiles(s))).toThrow('names placement gone')
  })
})
