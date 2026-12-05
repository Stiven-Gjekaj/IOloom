import '@root/frontend/locales/i18n'

import { act, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'

import { TruthTablePanel } from '../truth-table-panel'
import { bools, rung } from './fixtures/ladder-builder'

// Seminar 7, exercise 1: three smoke sensors, each 0 when it sees smoke. M1 = 1 in rows 0, 3, 5, 6 and
// M2 = 1 in rows 0, 1, 2, 4 of the seminar table (row number = S3 S2 S1 as bits).
const tunnel = (withFault: boolean) => [
  rung('M1', [
    ['/S1', '/S2', '/S3'],
    ['S1', 'S2', '/S3'],
    ['S1', '/S2', 'S3'],
    ...(withFault ? [] : [['/S1', 'S2', 'S3']]),
  ]),
  rung('M2', [
    ['/S1', '/S2'],
    ['/S1', '/S3'],
    ['/S2', '/S3'],
  ]),
]

const types = bools('S1', 'S2', 'S3', 'M1', 'M2')

function show(withFault: boolean) {
  render(
    <TruthTablePanel pouName='Tunnel' networks={tunnel(withFault)} language='ld' types={types} onClose={jest.fn()} />,
  )
}

function typeSeminarTable() {
  fireEvent.change(screen.getByLabelText(/M1 = 1/), { target: { value: '0, 3, 5, 6' } })
  fireEvent.change(screen.getByLabelText(/M2 = 1/), { target: { value: '0, 1, 2, 4' } })
  fireEvent.click(screen.getByRole('button', { name: 'Check' }))
}

afterEach(async () => {
  await act(() => i18next.changeLanguage('en'))
})

describe('the truth table window', () => {
  it('shows eight rows with the inputs S3 S2 S1 and the outputs of the program', () => {
    show(false)
    const headers = Array.from(document.querySelectorAll('[data-truth-table] thead th')).map((th) => th.textContent)
    expect(headers.slice(0, 6)).toEqual(['Row', 'S3', 'S2', 'S1', 'M1', 'M2'])
    expect(document.querySelectorAll('[data-truth-table] tbody tr')).toHaveLength(8)
    const row3 = Array.from(document.querySelectorAll('[data-row="3"] td')).map((td) => td.textContent)
    expect(row3.slice(0, 6)).toEqual(['3', '0', '1', '1', '1', '0'])
  })

  it('agrees with the table of seminar 7, exercise 1', () => {
    show(false)
    typeSeminarTable()
    expect(screen.getByRole('status').textContent).toBe('The program agrees with the table.')
    expect(document.querySelectorAll('[data-differs]')).toHaveLength(0)
  })

  it('marks the row where a faulty program does not agree', () => {
    show(true)
    typeSeminarTable()
    expect(screen.getByRole('status').textContent).toBe('The program does not agree with the table in rows 6.')
    expect(Array.from(document.querySelectorAll('[data-differs]')).map((tr) => tr.getAttribute('data-row'))).toEqual([
      '6',
    ])
  })

  it('cycles a cell through 0, 1, and empty', () => {
    show(false)
    const cell = screen.getByRole('button', { name: 'M1 in row 0' })
    fireEvent.click(cell)
    expect(cell.textContent).toBe('0')
    fireEvent.click(cell)
    expect(cell.textContent).toBe('1')
    fireEvent.click(cell)
    expect(cell.textContent).toBe(' ')
  })

  it('says why it gives no table for a self-holding contact', () => {
    render(
      <TruthTablePanel
        pouName='Motor'
        networks={[rung('Run', [['Start'], ['Run']])]}
        language='ld'
        types={bools('Start', 'Run')}
        onClose={jest.fn()}
      />,
    )
    expect(screen.getByRole('status').textContent).toMatch(/^Run keeps its value/)
  })

  it('speaks Albanian when the interface is in Albanian', async () => {
    await act(() => i18next.changeLanguage('sq'))
    show(false)
    expect(screen.getByRole('dialog', { name: 'Tabela e vërtetësisë' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Kontrollo' })).toBeTruthy()
  })
})
