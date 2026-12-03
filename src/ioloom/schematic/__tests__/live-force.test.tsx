import { act, fireEvent, render, screen } from '@testing-library/react'

import type { Signal } from '../../model/schematic'
import { type LiveHost, liveText, liveView } from '../live'
import { LiveForce } from '../live-force'

const start: Signal = { id: 's1', name: 'Start', dataType: 'BOOL', direction: 'I', comment: '' }
const level: Signal = { id: 's2', name: 'Level', dataType: 'INT', direction: 'I', comment: '' }

const online = (values: [string, string, boolean][]) =>
  act(() =>
    liveView.setState({
      online: true,
      values: new Map(values.map(([k, value, forced]) => [k, { value, forced }])),
    }),
  )

let host: LiveHost & { force: jest.Mock; release: jest.Mock }
beforeEach(() => {
  act(() => liveView.setState({ online: false, values: new Map() }))
  host = { force: jest.fn(async () => null), release: jest.fn(async () => null) }
})

describe('the force buttons of a signal', () => {
  it('shows a BOOL value as TRUE or FALSE', () => {
    expect(liveText(start, '1')).toBe('TRUE')
    expect(liveText(start, '0')).toBe('FALSE')
    expect(liveText(level, '42')).toBe('42')
  })

  it('shows nothing while no debug session runs', () => {
    const { container } = render(<LiveForce signal={start} host={host} />)
    expect(container.innerHTML).toBe('')
  })

  it('forces a BOOL signal TRUE or FALSE, and releases a forced value', async () => {
    render(<LiveForce signal={start} host={host} />)
    online([['START', '0', false]])
    expect(screen.getByLabelText('Value of Start').textContent).toBe('FALSE')
    expect((screen.getByRole('button', { name: 'Release' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Force TRUE' })))
    expect(host.force).toHaveBeenLastCalledWith('Start', 'TRUE')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Force FALSE' })))
    expect(host.force).toHaveBeenLastCalledWith('Start', 'FALSE')
    online([['START', '1', true]])
    expect(screen.getByLabelText('Value of Start').textContent).toBe('TRUE (forced)')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Release' })))
    expect(host.release).toHaveBeenCalledWith('Start')
  })

  it('forces an INT signal to a typed value, and shows the message of a failed force', async () => {
    host.force.mockResolvedValueOnce('The debugger did not force Level.')
    render(<LiveForce signal={level} host={host} />)
    online([['LEVEL', '42', false]])
    expect(screen.getByLabelText('Value of Level').textContent).toBe('42')
    const field = screen.getByLabelText('Force value of Level')
    fireEvent.change(field, { target: { value: ' 7 ' } })
    await act(async () => fireEvent.keyDown(field, { key: 'Enter' }))
    expect(host.force).toHaveBeenLastCalledWith('Level', '7')
    expect(screen.getByRole('alert').textContent).toBe('The debugger did not force Level.')
  })

  it('shows the value with no buttons when the window has no debugger', () => {
    render(<LiveForce signal={start} />)
    online([['START', '1', false]])
    expect(screen.getByLabelText('Value of Start').textContent).toBe('TRUE')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
