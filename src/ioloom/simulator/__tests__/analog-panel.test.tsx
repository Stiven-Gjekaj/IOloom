import '@root/frontend/locales/i18n'

import { act, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { useState } from 'react'

import type { AnalogInput } from '../analog'
import { AnalogPanel, type AnalogScaleFields } from '../analog-panel'

const pressure: AnalogInput = { key: 'SP:Raw_AI0', name: 'Raw_AI0', location: '%IW1', type: 'INT' }

function Harness({ onForce }: { onForce: (input: AnalogInput, raw: number) => Promise<string | null> }) {
  const [scales, setScales] = useState<Record<string, AnalogScaleFields>>({})
  return (
    <AnalogPanel
      inputs={[pressure]}
      values={new Map()}
      forced={new Set()}
      onForce={onForce}
      onRelease={() => Promise.resolve(null)}
      scales={scales}
      onScaleChange={(input, fields) => setScales({ ...scales, [input.key]: fields })}
    />
  )
}

afterEach(async () => {
  await act(() => i18next.changeLanguage('en'))
})

describe('the analog inputs window', () => {
  it('forces the raw value of %IW1 and shows 4000 to 20000 raw as 0 to 16 barg', async () => {
    const onForce = jest.fn().mockResolvedValue(null)
    render(<Harness onForce={onForce} />)

    for (const [label, value] of [
      ['Lowest raw value of Raw_AI0', '4000'],
      ['Highest raw value of Raw_AI0', '20000'],
      ['Scaled value of Raw_AI0 at the lowest raw value', '0'],
      ['Scaled value of Raw_AI0 at the highest raw value', '16'],
      ['Unit of Raw_AI0', 'barg'],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    }
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Raw value of Raw_AI0'), { target: { value: '12000' } })
    })

    expect(onForce).toHaveBeenCalledWith(pressure, 12000)
    expect(document.querySelector('[data-analog-scaled]')?.textContent).toBe('= 8.00 barg')
  })

  it('shows no scaled value until the range is complete', async () => {
    render(<Harness onForce={jest.fn().mockResolvedValue(null)} />)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Raw value of Raw_AI0'), { target: { value: '12000' } })
    })
    expect(document.querySelector('[data-analog-scaled]')?.textContent).toBe('')
  })

  it('sends only the newest value while a force is on its way', async () => {
    let finish: (() => void) | null = null
    const onForce = jest.fn(
      () =>
        new Promise<string | null>((resolve) => {
          finish = () => resolve(null)
        }),
    )
    render(<Harness onForce={onForce} />)
    const slider = screen.getByLabelText('Raw value of Raw_AI0')
    await act(async () => {
      fireEvent.change(slider, { target: { value: '1000' } })
      fireEvent.change(slider, { target: { value: '2000' } })
      fireEvent.change(slider, { target: { value: '3000' } })
    })
    await act(async () => finish?.())
    await act(async () => finish?.())
    expect(onForce.mock.calls.map((call) => (call as unknown[])[1])).toEqual([1000, 3000])
  })

  it('shows the error of a force', async () => {
    render(<Harness onForce={jest.fn().mockResolvedValue('The debugger does not know Raw_AI0.')} />)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Raw value of Raw_AI0'), { target: { value: '5' } })
    })
    expect(screen.getByRole('alert').textContent).toBe('The debugger does not know Raw_AI0.')
  })

  it('speaks Albanian when the interface is in Albanian', async () => {
    await act(() => i18next.changeLanguage('sq'))
    render(<Harness onForce={jest.fn().mockResolvedValue(null)} />)
    expect(screen.getByRole('region', { name: 'Hyrjet analoge' })).toBeTruthy()
  })
})
