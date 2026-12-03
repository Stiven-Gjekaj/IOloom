import { act, fireEvent, render, screen } from '@testing-library/react'

import { ids } from '../../model/ops'
import type { Signal, SymbolCopy } from '../../model/schematic'
import { SchematicEditor } from '../editor'
import type { SchematicHost } from '../host'
import { liveView } from '../live'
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
})
