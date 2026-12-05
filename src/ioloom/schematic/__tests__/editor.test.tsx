import { act, fireEvent, render, screen } from '@testing-library/react'

import { addWire, ids } from '../../model/ops'
import { newTank } from '../../model/plant'
import type { Signal, SymbolCopy } from '../../model/schematic'
import { SchematicEditor } from '../editor'
import type { SchematicHost } from '../host'
import { liveView } from '../live'
import { clearFaults, plantView } from '../plant-run'
import { schematicStore } from '../store'

// jsdom has no ResizeObserver and no PointerEvent. A PointerEvent here is a MouseEvent with a pointer ID.
class TestPointerEvent extends MouseEvent {
  pointerId: number
  constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) {
    super(type, init)
    this.pointerId = init.pointerId ?? 1
  }
}
class NoResize {
  observe(): void {}
  disconnect(): void {}
}

// A small element of its own, with one terminal on top and one at the bottom.
const coil: SymbolCopy = {
  id: 'coil',
  source: { library: 'x', uuid: '{c}' },
  xml:
    `<definition type="element" width="20" height="40" hotspot_x="10" hotspot_y="20"><uuid uuid="{c}"/>` +
    `<names><name lang="en">Coil</name></names><description><rect x="-10" y="-10" width="20" height="20"/>` +
    `<terminal uuid="{top}" x="0" y="-20" orientation="n"/><terminal uuid="{bottom}" x="0" y="20" orientation="s"/>` +
    `</description></definition>`,
}

const host: SchematicHost = {
  saveExport: jest.fn(async () => '/out/file.svg'),
  pdfFont: async () => undefined,
  openImport: async () => null,
}

let n = 0
beforeAll(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = NoResize
  ;(globalThis as { PointerEvent?: unknown }).PointerEvent = TestPointerEvent
})
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  act(() => {
    schematicStore.getState().open('/project', {})
    schematicStore.getState().ensureSheet()
  })
})

const place = (x: number) =>
  act(() => {
    schematicStore.getState().startPlacing({ symbol: coil, englishName: 'Coil' })
    schematicStore.getState().placeAt({ x, y: 200 })
  })

describe('the schematic editor', () => {
  it('shows the title block of the sheet when nothing is selected, and saves a change of it', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    const title = screen.getByLabelText('Title')
    fireEvent.change(title, { target: { value: 'Control' } })
    fireEvent.blur(title)
    expect(schematicStore.getState().history.present.sheets[0].titleBlock.title).toBe('Control')
    expect(screen.getByRole('tab', { name: '1 Control' })).toBeTruthy()
  })

  it('draws a placed symbol with its designation, and selects it on a click', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    act(() => schematicStore.getState().select({ placements: [], wires: [] }))
    const g = document.querySelector('[data-designation="-K1"]')
    expect(g).not.toBeNull()
    fireEvent.pointerDown(g!.querySelector('rect')!, { button: 0, pointerId: 1 })
    fireEvent.pointerUp(g!, { pointerId: 1 })
    expect(schematicStore.getState().selection.placements).toHaveLength(1)
    // The properties show the device, and a new designation renames it.
    const designation = screen.getByLabelText('Designation')
    fireEvent.change(designation, { target: { value: '-KM1' } })
    fireEvent.keyDown(designation, { key: 'Enter' })
    expect(document.querySelector('[data-designation="-KM1"]')).not.toBeNull()
  })

  it('draws a wire from a click on one terminal to a click on another', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    place(300)
    const terminals = document.querySelectorAll('[data-terminal]')
    expect(terminals).toHaveLength(4)
    fireEvent.pointerDown(terminals[1], { button: 0, pointerId: 1 })
    fireEvent.pointerDown(terminals[3], { button: 0, pointerId: 1 })
    expect(schematicStore.getState().history.present.sheets[0].wires).toHaveLength(1)
    expect(document.querySelectorAll('[data-wire]').length).toBeGreaterThan(0)
  })

  it('deletes with the Delete key, and undoes with the Undo button', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    fireEvent.keyDown(screen.getByLabelText('Schematic editor'), { key: 'Delete' })
    expect(schematicStore.getState().history.present.sheets[0].placements).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(schematicStore.getState().history.present.sheets[0].placements).toHaveLength(1)
  })

  it('finds a device by its designation', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    place(300)
    act(() => schematicStore.getState().select({ placements: [], wires: [] }))
    const find = screen.getByLabelText('Find a device')
    fireEvent.change(find, { target: { value: 'K2' } })
    fireEvent.keyDown(find, { key: 'Enter' })
    const p = schematicStore.getState().history.present.sheets[0].placements[1]
    expect(schematicStore.getState().selection.placements).toEqual([p.id])
    expect(screen.getByText('1 of 1')).toBeTruthy()
  })

  it('exports the sheet as SVG through the host', async () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    await act(async () => {
      screen.getByText('Exchange', { exact: true }).closest('details')!.open = true
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }))
    })
    const [name, kind, data] = (host.saveExport as jest.Mock).mock.calls[0]
    expect([name, kind]).toEqual(['demo-sheet-1.svg', 'svg'])
    expect(new TextDecoder().decode(data)).toMatch(/^<svg /)
    expect(screen.getByRole('status').textContent).toContain('Exported to /out/file.svg.')
  })

  it('shows the live state of the devices and the card channels while a debug session runs', () => {
    render(<SchematicEditor host={host} projectName='demo' />)
    // The coil of -K1, and a card -A1 whose top terminal is the channel DI0.
    place(200)
    const card: SymbolCopy = {
      ...coil,
      id: 'card',
      xml: coil.xml.replace('<terminal uuid="{top}"', '<terminal name="DI0" uuid="{top}"'),
    }
    act(() => {
      schematicStore.getState().startPlacing({ symbol: card, englishName: 'PLC card' })
      schematicStore.getState().placeAt({ x: 400, y: 200 })
    })
    const [k1, a1] = schematicStore.getState().history.present.devices.map((d) => d.id)
    const signals: Signal[] = [
      { id: 's1', name: 'Motor', dataType: 'BOOL', direction: 'Q', comment: '', fieldDevice: { deviceId: k1 } },
      {
        id: 's2',
        name: 'Start',
        dataType: 'BOOL',
        direction: 'I',
        comment: '',
        channel: { deviceId: a1, terminal: 'DI0' },
      },
      { id: 's3', name: 'Level', dataType: 'INT', direction: 'I', comment: '', fieldDevice: { deviceId: k1 } },
    ]
    act(() => schematicStore.getState().apply((x) => ({ ...x, signals })))
    const k1Group = () =>
      document.querySelector(
        `[data-placement="${schematicStore.getState().history.present.sheets[0].placements[0].id}"]`,
      )
    expect(k1Group()?.getAttribute('data-live')).toBeNull()

    act(() =>
      liveView.setState({
        online: true,
        values: new Map([
          ['MOTOR', { value: '1', forced: false }],
          ['START', { value: 'FALSE', forced: true }],
          ['LEVEL', { value: '42', forced: false }],
        ]),
      }),
    )
    expect(k1Group()?.getAttribute('data-live')).toBe('on')
    expect(k1Group()?.querySelector('[data-live-text]')?.textContent).toBe('Level = 42')
    const channel = document.querySelector('[data-live-channel="DI0"]')
    expect(channel?.getAttribute('data-live')).toBe('off')
    expect(channel?.querySelector('circle')?.getAttribute('fill')).toBe('#4080FF')

    act(() => liveView.setState({ online: false, values: new Map() }))
    expect(k1Group()?.getAttribute('data-live')).toBeNull()
    expect(document.querySelector('[data-live-channel]')).toBeNull()
  })

  it('breaks a wire, trips a device, and makes an input stick, from the properties', () => {
    clearFaults()
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    place(400)
    const sheet = () => schematicStore.getState().history.present.sheets[0]
    const [p1, p2] = sheet().placements.map((p) => p.id)
    act(() =>
      schematicStore
        .getState()
        .apply(
          (x) =>
            addWire(
              x,
              sheet().id,
              { placementId: p1, terminalId: '{bottom}' },
              { placementId: p2, terminalId: '{top}' },
            )!.schematic,
        ),
    )
    const wireId = sheet().wires[0].id
    const k1 = sheet().placements[0].deviceId
    act(() =>
      schematicStore.getState().apply((x) => ({
        ...x,
        signals: [
          { id: 'g', name: 'High', dataType: 'BOOL', direction: 'I', comment: '', fieldDevice: { deviceId: k1 } },
          { id: 'a', name: 'Level', dataType: 'INT', direction: 'I', comment: '', fieldDevice: { deviceId: k1 } },
        ],
        tanks: [{ ...newTank('T'), transmitter: { deviceId: k1, min: 5530, max: 27648 } }],
      })),
    )

    act(() => schematicStore.getState().select({ placements: [], wires: [wireId] }))
    fireEvent.click(screen.getByRole('button', { name: 'Break wire' }))
    expect(document.querySelector(`[data-wire="${wireId}"]`)?.getAttribute('data-broken')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Plant (1 faults)' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Repair wire' }))
    expect(document.querySelector(`[data-wire="${wireId}"]`)?.getAttribute('data-broken')).toBeNull()

    act(() => schematicStore.getState().select({ placements: [p1], wires: [] }))
    fireEvent.click(screen.getByRole('button', { name: 'Trip' }))
    expect(document.querySelector(`[data-placement="${p1}"]`)?.getAttribute('data-tripped')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Stuck TRUE' }))
    expect(screen.getByLabelText('Stuck sensor of High').textContent).toContain('stuck at TRUE')
    expect(plantView.getState().faults).toEqual([
      { kind: 'tripped', deviceId: k1 },
      { kind: 'stuck', signalId: 'g', value: true },
    ])

    // The Plant page lists the faults with the designations and names of the schematic.
    fireEvent.click(screen.getByRole('tab', { name: 'Plant (2 faults)' }))
    const faults = screen.getByLabelText('Faults')
    expect(faults.textContent).toContain('-K1 is tripped')
    expect(faults.textContent).toContain('High is stuck at TRUE')
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(plantView.getState().faults).toEqual([])

    // The analog signal of the transmitter sticks at a value, or goes out of its range.
    act(() => schematicStore.getState().setPage('sheets'))
    act(() => schematicStore.getState().select({ placements: [p1], wires: [] }))
    fireEvent.change(screen.getByLabelText('Stuck value of Level'), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Stuck at value' }))
    expect(plantView.getState().faults).toEqual([{ kind: 'stuck', signalId: 'a', value: 1000 }])
    expect(screen.getByLabelText('Analog fault of Level').textContent).toContain('stuck at 1000')
    fireEvent.click(screen.getByRole('button', { name: 'Below range' }))
    expect(plantView.getState().faults).toEqual([{ kind: 'range', signalId: 'a', high: false }])
    fireEvent.click(screen.getByRole('button', { name: 'No fault' }))
    expect(plantView.getState().faults).toEqual([])
  })

  it('adds a tank on the Plant page, links it to devices, and shows its level', () => {
    clearFaults()
    render(<SchematicEditor host={host} projectName='demo' />)
    place(200)
    act(() => schematicStore.getState().setPage('plant'))
    expect(screen.getByRole('status', { name: 'Plant state' }).textContent).toBe(
      'The plant runs while a debug session runs.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add tank' }))
    const tank = () => schematicStore.getState().history.present.tanks[0]
    expect(tank()).toMatchObject({ name: 'Tank 1', capacity: 1000, initial: 0 })
    const capacity = screen.getByLabelText('Capacity (l)')
    fireEvent.change(capacity, { target: { value: '2000' } })
    fireEvent.keyDown(capacity, { key: 'Enter' })
    fireEvent.change(capacity, { target: { value: '-5' } })
    fireEvent.blur(capacity)
    expect(tank().capacity).toBe(2000)
    expect((capacity as HTMLInputElement).value).toBe('2000')
    const k1 = schematicStore.getState().history.present.devices[0].id
    fireEvent.change(screen.getByLabelText('Fill device'), { target: { value: k1 } })
    fireEvent.click(screen.getByRole('button', { name: 'Add switch' }))
    expect(tank()).toMatchObject({ fillDeviceIds: [k1], switches: [{ deviceId: k1, at: 50 }] })
    // A transmitter with a live zero: 4 mA to 20 mA in 0 to 27648.
    fireEvent.change(screen.getByLabelText('Level transmitter'), { target: { value: k1 } })
    const empty = screen.getByLabelText('Transmitter value at empty')
    fireEvent.change(empty, { target: { value: '5530' } })
    fireEvent.keyDown(empty, { key: 'Enter' })
    expect(tank().transmitter).toEqual({ deviceId: k1, min: 5530, max: 27648 })
    // A value at empty that is not less than the value at full does not go in.
    fireEvent.change(empty, { target: { value: '30000' } })
    fireEvent.blur(empty)
    expect(tank().transmitter).toEqual({ deviceId: k1, min: 5530, max: 27648 })
    fireEvent.change(screen.getByLabelText('Level transmitter'), { target: { value: '' } })
    expect(tank().transmitter).toBeUndefined()
    // The feedback of the fill device, and a flow switch.
    fireEvent.click(screen.getByRole('button', { name: 'Add feedback' }))
    expect(tank().feedbacks).toEqual([{ deviceId: k1, of: k1 }])
    fireEvent.change(screen.getByLabelText('Feedback 1'), { target: { value: '' } })
    expect(tank().feedbacks).toBeUndefined()
    fireEvent.change(screen.getByLabelText('Flow switch'), { target: { value: k1 } })
    expect(tank().flowSwitchIds).toEqual([k1])
    fireEvent.change(screen.getByLabelText('Flow switch'), { target: { value: '' } })
    expect(tank().flowSwitchIds).toBeUndefined()
    // A low level switch with a normally closed contact.
    fireEvent.change(screen.getByLabelText('Switch 1 operates'), { target: { value: 'below' } })
    fireEvent.change(screen.getByLabelText('Switch 1 contact'), { target: { value: 'NC' } })
    expect(tank().switches).toEqual([{ deviceId: k1, at: 50, below: true, contact: 'NC' }])
    fireEvent.change(screen.getByLabelText('Switch 1 contact'), { target: { value: 'NO' } })
    expect(tank().switches).toEqual([{ deviceId: k1, at: 50, below: true }])
    // A second fill device, for example the second pump of a pump station.
    fireEvent.change(screen.getByLabelText('Fill device 2'), { target: { value: k1 } })
    expect(tank().fillDeviceIds).toEqual([k1, k1])
    fireEvent.change(screen.getByLabelText('Fill device'), { target: { value: '' } })
    expect(tank().fillDeviceIds).toEqual([k1])

    // A demand of 4 litres a second, which the teacher can change while the plant runs.
    fireEvent.click(screen.getByRole('button', { name: 'Add demand step' }))
    const flow = screen.getByLabelText('Demand step 1 flow (l/s)')
    fireEvent.change(flow, { target: { value: '4' } })
    fireEvent.keyDown(flow, { key: 'Enter' })
    expect(tank().demand).toEqual({ steps: [{ from: 0, flow: 4 }], repeat: 0 })
    expect(screen.getByTestId('demand-Tank 1').textContent).toBe('4')
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 1' }))
    expect(tank().demand).toBeUndefined()

    act(() => plantView.setState({ levels: new Map([[tank().id, 500]]), running: true }))
    expect(screen.getByRole('meter', { name: 'Level of Tank 1' }).getAttribute('aria-valuenow')).toBe('25')
    expect(screen.getByTestId('level-Tank 1').textContent).toBe('500 l (25 %)')
    expect(screen.getByRole('status', { name: 'Plant state' }).textContent).toBe('The plant runs.')
    act(() => plantView.setState({ levels: new Map(), running: false }))

    // A window with no simulator has no power cycle.
    expect(screen.queryByRole('button', { name: 'Power cycle' })).toBeNull()

    // The tank is part of the schematic, so Undo takes it back.
    act(() => {
      for (let i = 0; i < 19; i++) schematicStore.getState().undo()
    })
    expect(schematicStore.getState().history.present.tanks).toEqual([])
  })

  it('does a power cycle of the simulator from the Plant page while a debug session runs', async () => {
    const powerCycle = jest.fn(async () => true)
    render(<SchematicEditor host={{ ...host, powerCycle }} projectName='demo' />)
    act(() => schematicStore.getState().setPage('plant'))
    const button = screen.getByRole('button', { name: 'Power cycle' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    act(() => liveView.setState({ online: true, values: new Map() }))
    expect(button.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(button)
    })
    expect(powerCycle).toHaveBeenCalledTimes(1)
    act(() => liveView.setState({ online: false, values: new Map() }))
  })
})
