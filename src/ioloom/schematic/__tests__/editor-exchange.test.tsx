// The exchange and report controls of the schematic editor (phase P9).
import { act, fireEvent, render, screen } from '@testing-library/react'

import { schematicToAml } from '../../exchange/aml-export'
import { schematicToQet } from '../../exchange/qet-project'
import { exchangeFixture, projectFixture } from '../../exchange/test-fixture'
import { emptySchematic } from '../../model/schematic'
import { ids } from '../../model/ops'
import { SchematicEditor } from '../editor'
import type { OpenedFile, SchematicHost } from '../host'
import { schematicStore } from '../store'

class NoResize {
  observe(): void {}
  disconnect(): void {}
}

const encode = (t: string) => new TextEncoder().encode(t)
const decode = (d: Uint8Array) => new TextDecoder().decode(d)

function hostOpening(file: OpenedFile | null): SchematicHost {
  return {
    saveExport: jest.fn(async (name: string) => `/out/${name}`),
    pdfFont: async () => undefined,
    openImport: jest.fn(async () => file),
  }
}

let n = 0
beforeAll(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = NoResize
})
beforeEach(() => {
  const s = exchangeFixture()
  n = 0
  ids.next = () => `e${++n}`
  act(() => {
    schematicStore.getState().open('/project', {})
    schematicStore.getState().apply(() => s)
  })
})

const click = async (name: string) => {
  await act(async () => {
    const panel = screen.getByText('Exchange', { exact: true }).closest('details')!
    panel.open = true
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

describe('the exchange of the schematic editor', () => {
  it('exports the sheet as DXF and the schematic as a QElectroTech project', async () => {
    const host = hostOpening(null)
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Export DXF')
    await click('Export QET')
    const calls = (host.saveExport as jest.Mock).mock.calls
    expect(calls.map(([name, kind]) => [name, kind])).toEqual([
      ['demo-sheet-1.dxf', 'dxf'],
      ['demo.qet', 'qet'],
    ])
    expect(decode(calls[0][2])).toMatch(/^0\nSECTION\n2\nHEADER/)
    expect(decode(calls[1][2])).toContain('<project title="demo" version="0.90">')
  })

  it('imports a QElectroTech project as sheets at the end, gives a designation in use a new number, and shows the first new sheet', async () => {
    const host = hostOpening({ name: 'other.qet', data: encode(schematicToQet(exchangeFixture(), 'Other')) })
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Import QET')
    expect(host.openImport).toHaveBeenCalledWith(['qet'])
    const st = schematicStore.getState()
    expect(st.history.present.sheets).toHaveLength(4)
    expect(st.sheetIndex).toBe(2)
    expect(screen.getByRole('status').textContent).toContain(
      'Imported other.qet: 2 sheets. Designations in use changed: -A1 is -A2',
    )
  })

  it('imports a DXF drawing onto a new sheet, and names what it could not read', async () => {
    const dxf = [
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      '0',
      'LINE',
      '10',
      '0',
      '20',
      '0',
      '11',
      '50',
      '21',
      '0',
      '0',
      'INSERT',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n')
    const host = hostOpening({ name: 'room.dxf', data: encode(dxf) })
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Import DXF')
    const sheets = schematicStore.getState().history.present.sheets
    expect(sheets.map((sh) => sh.titleBlock.title)).toEqual(['Inputs', 'Lamps', 'room'])
    expect(screen.getByRole('status').textContent).toContain('Imported room.dxf as a drawing. Not read: 1 INSERT.')
  })

  it('exports the project as an AutomationML file', async () => {
    const host = hostOpening(null)
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Export AML')
    const [name, kind, data] = (host.saveExport as jest.Mock).mock.calls[0]
    expect([name, kind]).toEqual(['demo.aml', 'aml'])
    expect(decode(data)).toContain('<CAEXFile xmlns="http://www.dke.de/CAEX" SchemaVersion="3.0" FileName="demo.aml">')
  })

  it('imports an AutomationML file into an empty schematic, with its signals and tanks', async () => {
    const project = projectFixture()
    const host = hostOpening({ name: 'mixer.aml', data: encode(schematicToAml(project, { title: 'Mixer' })) })
    act(() => schematicStore.getState().apply(() => emptySchematic()))
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Import AML')
    expect(host.openImport).toHaveBeenCalledWith(['aml'])
    const s = schematicStore.getState().history.present
    expect(s.signals).toEqual(project.signals)
    expect(s.tanks).toEqual(project.tanks)
    expect(s.devices).toEqual(project.devices)
    expect(screen.getByRole('status').textContent).toContain('Imported mixer.aml: 4 devices, 3 signals, 2 tanks.')
  })

  it('refuses an AutomationML file in a schematic that is not empty', async () => {
    const host = hostOpening({ name: 'mixer.aml', data: encode(schematicToAml(projectFixture(), { title: 'Mixer' })) })
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Import AML')
    expect(screen.getByRole('status').textContent).toContain('An AutomationML file opens only in an empty schematic.')
    expect(schematicStore.getState().history.present.signals).toEqual([])
  })

  it('says why an import failed', async () => {
    const host = hostOpening({ name: 'bad.qet', data: encode('<definition/>') })
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Import QET')
    expect(screen.getByRole('status').textContent).toContain(
      'The import failed. The file is not a QElectroTech project',
    )
    expect(schematicStore.getState().history.present.sheets).toHaveLength(2)
  })
})

describe('the reports of the schematic editor', () => {
  it('writes the chosen report as CSV, with the column names first', async () => {
    const host = hostOpening(null)
    render(<SchematicEditor host={host} projectName='demo' />)
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Report' }), { target: { value: 'wires' } })
    })
    await click('Report CSV')
    const [name, kind, data] = (host.saveExport as jest.Mock).mock.calls[0]
    expect([name, kind]).toEqual(['demo-wires.csv', 'csv'])
    expect(decode(data).split('\r\n')[0]).toBe('Wire,From,To,Sheet,Place')
    expect(screen.getByRole('status').textContent).toContain('Exported the wire list to /out/demo-wires.csv.')
  })

  it('writes a report as PDF and as XLSX', async () => {
    const host = hostOpening(null)
    render(<SchematicEditor host={host} projectName='demo' />)
    await click('Report PDF')
    await click('Report XLSX')
    const calls = (host.saveExport as jest.Mock).mock.calls
    expect(calls.map(([name, kind]) => [name, kind])).toEqual([
      ['demo-parts.pdf', 'pdf'],
      ['demo-parts.xlsx', 'xlsx'],
    ])
    expect(decode(calls[0][2].slice(0, 5))).toBe('%PDF-')
    // An XLSX file is a ZIP archive.
    expect(decode(calls[1][2].slice(0, 2))).toBe('PK')
  })
})
