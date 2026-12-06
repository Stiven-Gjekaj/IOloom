import { act, fireEvent, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'

import { RASPBERRY_PI } from '../../hardware/boards'
import { IO_CARDS } from '../../library/io-cards'
import { toCsv } from '../../model/io-list'
import { ids } from '../../model/ops'
import { addSignal } from '../../model/signals'
import type { Program } from '../../program/program'
import { cardSymbol } from '../create'
import { SchematicEditor } from '../editor'
import type { ProgramHost, SchematicHost } from '../host'
import { programView } from '../program-view'
import { schematicStore } from '../store'

class NoResize {
  observe(): void {}
  disconnect(): void {}
}

const bool = (name: string, cls?: string) => ({
  name,
  ...(cls ? { class: cls } : {}),
  type: { definition: 'base-type', value: 'BOOL' },
  location: '%IX0.0',
  documentation: '',
})

// A program with the global Start, used by a contact in rung 2 of main.
const program = (): Program => ({
  globals: [bool('Start')],
  pous: [{ name: 'main', interface: { variables: [bool('Start', 'external')] }, body: { language: 'ld', value: {} } }],
  ladderFlows: [
    {
      name: 'main',
      rungs: [
        { id: 'r1', nodes: [] },
        { id: 'r2', nodes: [{ id: 'c1', type: 'contact', data: { variant: 'default', variable: { name: 'Start' } } }] },
      ],
    },
  ],
  fbdFlows: [],
})

let programHost: jest.Mocked<ProgramHost>
let host: SchematicHost
let n = 0
beforeAll(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = NoResize
})
beforeEach(() => {
  n = 0
  ids.next = () => `id${++n}`
  programHost = {
    addGlobals: jest.fn<string | null, Parameters<ProgramHost['addGlobals']>>(() => null),
    setGlobal: jest.fn<string | null, Parameters<ProgramHost['setGlobal']>>(() => null),
    openUse: jest.fn<void, Parameters<ProgramHost['openUse']>>(),
  }
  host = {
    saveExport: jest.fn(async () => '/out/list.csv'),
    pdfFont: async () => undefined,
    openImport: jest.fn(async () => null),
    program: programHost,
  }
  act(() => {
    schematicStore.getState().open('/project', {})
    schematicStore.getState().ensureSheet()
    programView.setState({ program: program() })
  })
})

const addStart = () =>
  act(() => {
    schematicStore
      .getState()
      .apply((s) => addSignal(s, { name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' }).schematic)
  })
const openSignals = () => {
  render(<SchematicEditor host={host} projectName='demo' />)
  fireEvent.click(screen.getByRole('tab', { name: /Signals/ }))
}

describe('the signal table', () => {
  afterEach(async () => {
    await act(() => i18next.changeLanguage('en'))
  })

  it('speaks Albanian when the interface is in Albanian', async () => {
    addStart()
    openSignals()
    await act(() => i18next.changeLanguage('sq'))
    const table = screen.getByRole('table', { name: 'Sinjalet' })
    expect((within(table).getByLabelText('Adresa e Start') as HTMLInputElement).value).toBe('%IX0.0')
    expect(within(table).getByRole('columnheader', { name: 'Adresë' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Shto sinjal' })).toBeTruthy()
    expect(screen.getByLabelText('Pllaka')).toBeTruthy()
  })

  it('shows a signal with its address, its variable, and its uses, and opens a use', () => {
    addStart()
    openSignals()
    const table = screen.getByRole('table', { name: 'Signals' })
    expect((within(table).getByLabelText('Address of Start') as HTMLInputElement).value).toBe('%IX0.0')
    expect(within(table).getByText('Global')).toBeTruthy()
    fireEvent.click(within(table).getByRole('button', { name: 'main, rung 2' }))
    expect(programHost.openUse).toHaveBeenCalledWith(expect.objectContaining({ pou: 'main', rung: 2, nodeId: 'c1' }))
  })

  it('renames a signal, and refuses a name that is not valid', () => {
    addStart()
    openSignals()
    const name = screen.getByLabelText('Name of Start')
    fireEvent.change(name, { target: { value: 'StartPB' } })
    fireEvent.blur(name)
    expect(schematicStore.getState().history.present.signals[0].name).toBe('StartPB')
    const again = screen.getByLabelText('Name of StartPB')
    fireEvent.change(again, { target: { value: '9x' } })
    fireEvent.keyDown(again, { key: 'Enter' })
    expect(schematicStore.getState().history.present.signals[0].name).toBe('StartPB')
    expect(screen.getByRole('status').textContent).toMatch(/not an IEC identifier/)
  })

  it('adds a signal, then creates the variable with the address of its channel', () => {
    openSignals()
    fireEvent.click(screen.getByRole('button', { name: 'Add signal' }))
    expect(schematicStore.getState().history.present.signals[0].name).toBe('Signal')
    act(() => {
      schematicStore.getState().startPlacing({
        symbol: cardSymbol(IO_CARDS.find((c) => c.key === 'digital-input-8')!),
        englishName: 'Digital input card',
      })
      schematicStore.getState().placeAt({ x: 100, y: 100 })
    })
    fireEvent.click(screen.getByRole('tab', { name: /Signals/ }))
    const card = schematicStore.getState().history.present.devices[0].id
    fireEvent.change(screen.getByLabelText('Channel of Signal'), { target: { value: `${card}|DI2` } })
    fireEvent.click(screen.getByRole('button', { name: 'Create variables (1)' }))
    expect(programHost.addGlobals).toHaveBeenCalledWith([
      {
        name: 'Signal',
        class: 'global',
        type: { definition: 'base-type', value: 'BOOL' },
        location: '%IX0.2',
        documentation: '',
      },
    ])
  })

  it('links the cards to a board: each signal shows its board terminal, and the check compares the addresses', () => {
    addStart()
    openSignals()
    act(() => {
      schematicStore.getState().startPlacing({
        symbol: cardSymbol(IO_CARDS.find((c) => c.key === 'digital-input-8')!),
        englishName: 'Digital input card',
      })
      schematicStore.getState().placeAt({ x: 100, y: 100 })
    })
    fireEvent.click(screen.getByRole('tab', { name: /Signals/ }))
    const card = schematicStore.getState().history.present.devices[0].id
    fireEvent.change(screen.getByLabelText('Channel of Start'), { target: { value: `${card}|DI0` } })
    expect(screen.queryByLabelText('Terminal of Start')).toBeNull()
    fireEvent.change(screen.getByLabelText('Board'), { target: { value: RASPBERRY_PI.id } })
    expect(schematicStore.getState().history.present.board).toBe(RASPBERRY_PI.id)
    expect(screen.getByLabelText('Terminal of Start').textContent).toBe('pin 3 (GPIO2)')
    expect(screen.queryByText(/but the program uses/)).toBeNull()
    // The global variable of Start moves to %IX0.3: the wire goes to pin 3, and the program reads pin 11.
    act(() => {
      const p = program()
      p.globals[0] = { ...p.globals[0], location: '%IX0.3' }
      programView.setState({ program: p })
    })
    expect(screen.getByText(/but the program uses %IX0.3, which is pin 11 \(GPIO17\)/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Board'), { target: { value: '' } })
    expect(schematicStore.getState().history.present).not.toHaveProperty('board')
  })

  it('makes signals from the channels of a card', () => {
    act(() => {
      schematicStore.getState().startPlacing({
        symbol: cardSymbol(IO_CARDS.find((c) => c.key === 'analog-output-2')!),
        englishName: 'Analog output card',
      })
      schematicStore.getState().placeAt({ x: 100, y: 100 })
    })
    openSignals()
    fireEvent.click(screen.getByRole('button', { name: 'Signals from cards' }))
    expect(schematicStore.getState().history.present.signals.map((g) => g.name)).toEqual(['A1_AQ0', 'A1_AQ1'])
  })

  it('exports the I/O list, and imports it back with no change', async () => {
    addStart()
    openSignals()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    })
    const [name, kind, data] = (host.saveExport as jest.Mock).mock.calls[0] as [string, string, Uint8Array]
    expect([name, kind]).toEqual(['demo-io-list.csv', 'csv'])
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(data)
    const id = schematicStore.getState().history.present.signals[0].id
    expect(text).toBe(
      toCsv([
        ['Signal ID', 'Name', 'Type', 'Direction', 'Address', 'Card', 'Channel', 'Field device', 'Comment'],
        [id, 'Start', 'BOOL', 'I', '%IX0.0', '', '', '', ''],
      ]),
    )
    const before = schematicStore.getState().history
    ;(host.openImport as jest.Mock).mockResolvedValue({ name: 'list.csv', data })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import I/O list' }))
    })
    expect(schematicStore.getState().history).toBe(before)
    expect(programHost.setGlobal).not.toHaveBeenCalled()
    expect(schematicStore.getState().message).toBe('Imported list.csv. No change.')
  })

  it('lists the signals of a selected device and its uses in the program', () => {
    act(() => {
      schematicStore.getState().startPlacing({
        symbol: cardSymbol(IO_CARDS.find((c) => c.key === 'digital-input-8')!),
        englishName: 'Digital input card',
      })
      schematicStore.getState().placeAt({ x: 100, y: 100 })
    })
    addStart()
    const card = schematicStore.getState().history.present.devices[0].id
    act(() => {
      const st = schematicStore.getState()
      st.apply((s) => ({
        ...s,
        signals: s.signals.map((g) => ({ ...g, channel: { deviceId: card, terminal: 'DI0' } })),
      }))
      st.showDevice(card)
    })
    render(<SchematicEditor host={host} projectName='demo' />)
    const box = screen.getByLabelText('Signals of the device')
    expect(box.textContent).toContain('Start · DI0')
    fireEvent.click(within(box).getByRole('button', { name: 'main, rung 2' }))
    expect(programHost.openUse).toHaveBeenCalled()
  })
})
