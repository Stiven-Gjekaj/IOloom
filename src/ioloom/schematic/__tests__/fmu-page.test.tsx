// The FMU page of the schematic editor (phase P16).
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import JSZip from 'jszip'

import { emptySchematic } from '../../model/schematic'
import { SchematicEditor } from '../editor'
import type { OpenedFile, SchematicHost } from '../host'
import { schematicStore } from '../store'

class NoResize {
  observe(): void {}
  disconnect(): void {}
}

const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<fmiModelDescription fmiVersion="2.0" modelName="Feedthrough" guid="{37B954F1-CC86-4D8F-B97F-C7C36F6670D2}">
  <CoSimulation modelIdentifier="Feedthrough"/>
  <ModelVariables>
    <ScalarVariable name="Float64_fixed_parameter" valueReference="5" causality="parameter" variability="fixed"><Real start="0"/></ScalarVariable>
    <ScalarVariable name="Float64_continuous_input" valueReference="7" causality="input"><Real start="0"/></ScalarVariable>
    <ScalarVariable name="Float64_continuous_output" valueReference="8" causality="output"><Real/></ScalarVariable>
    <ScalarVariable name="Boolean_input" valueReference="27" causality="input"><Boolean start="false"/></ScalarVariable>
  </ModelVariables>
</fmiModelDescription>`

async function fmuFile(): Promise<OpenedFile> {
  const zip = new JSZip()
  zip.file('modelDescription.xml', MODEL)
  zip.file('binaries/linux64/Feedthrough.so', 'x')
  return { name: 'Feedthrough.fmu', data: await zip.generateAsync({ type: 'uint8array' }) }
}

const host = (file: OpenedFile | null): SchematicHost => ({
  saveExport: jest.fn(async () => null),
  pdfFont: async () => undefined,
  openImport: jest.fn(async () => file),
  fmu: {
    store: jest.fn(async () => undefined),
    start: jest.fn(),
    tick: jest.fn(),
    stop: jest.fn(),
  },
})

beforeAll(() => {
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = NoResize
})
beforeEach(() => {
  act(() => {
    schematicStore.getState().open('/project', {})
    schematicStore.getState().apply(() => ({
      ...emptySchematic(),
      signals: [
        { id: 'q1', name: 'Speed', dataType: 'REAL', direction: 'Q', comment: '' },
        { id: 'q2', name: 'Run', dataType: 'BOOL', direction: 'Q', comment: '' },
        { id: 'i1', name: 'Echo', dataType: 'INT', direction: 'I', comment: '' },
      ],
    }))
  })
})

describe('the FMU page', () => {
  it('imports an FMU from the Exchange panel, and lists its inputs, outputs, and parameters', async () => {
    const h = host(await fmuFile())
    render(<SchematicEditor host={h} projectName='demo' />)
    await act(async () => {
      screen.getByText('Exchange', { exact: true }).closest('details')!.open = true
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import FMU' }))
    })
    expect(h.openImport).toHaveBeenCalledWith(['fmu'])
    // The project keeps a copy of the FMU for the FMU helper.
    const id = schematicStore.getState().history.present.fmus![0].id
    expect(h.fmu!.store).toHaveBeenCalledWith(id, expect.any(Uint8Array))
    expect(screen.getByText('Imported Feedthrough.fmu: 2 inputs, 1 outputs, 1 parameters.')).toBeTruthy()
    const card = screen.getByRole('region', { name: 'FMU Feedthrough' })
    expect(within(card).getByText(/binaries for linux64/)).toBeTruthy()
    expect(
      within(card).getByText(/runs the binary of this FMU for this computer in its own helper process/),
    ).toBeTruthy()
    expect(
      within(card).getByText(/With no such binary, it runs the built-in model of the Reference FMU Feedthrough/),
    ).toBeTruthy()
    expect(within(card).getAllByRole('row')).toHaveLength(5)
    expect(screen.getByRole('tab', { name: 'FMU (1)' }).getAttribute('aria-selected')).toBe('true')
  })

  it('links a variable only to a signal of the right direction and type, and saves the link', async () => {
    const h = host(await fmuFile())
    render(<SchematicEditor host={h} projectName='demo' />)
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'FMU (0)' }))
    })
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('toolbar', { name: 'FMU tools' })).getByRole('button', { name: 'Import FMU' }),
      )
    })
    const options = (name: string) =>
      within(screen.getByRole('combobox', { name: `Signal of ${name}` }))
        .getAllByRole('option')
        .map((o) => o.textContent)
    expect(options('Float64_continuous_input')).toEqual(['None', 'Speed (Q, REAL)'])
    expect(options('Boolean_input')).toEqual(['None', 'Run (Q, BOOL)'])
    expect(options('Float64_continuous_output')).toEqual(['None', 'Echo (I, INT)'])
    expect(screen.queryByRole('combobox', { name: 'Signal of Float64_fixed_parameter' })).toBeNull()
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Signal of Float64_continuous_output' }), {
        target: { value: 'i1' },
      })
    })
    const fmu = schematicStore.getState().history.present.fmus![0]
    expect(fmu.links).toEqual([{ variable: 'Float64_continuous_output', signalId: 'i1' }])
    expect(Object.keys(schematicStore.getState().files())).toContain(`fmu/${fmu.id}.json`)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    })
    expect(schematicStore.getState().history.present.fmus).toBeUndefined()
  })
})
