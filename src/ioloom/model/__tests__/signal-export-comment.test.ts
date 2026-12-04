import { emptySchematic, type Schematic, type Signal } from '../schematic'
import { exportedSignalComment, signalPlace } from '../signals'

const start: Signal = {
  id: 'g1',
  name: 'Start',
  dataType: 'BOOL',
  direction: 'I',
  comment: 'Start push button',
  channel: { deviceId: 'card', terminal: 'DI3' },
  fieldDevice: { deviceId: 'button' },
}

const schematic = (): Schematic => ({
  ...emptySchematic(),
  devices: [
    { id: 'card', designation: '-A1', description: '' },
    { id: 'button', designation: '-S1', description: '' },
  ],
  signals: [start],
})

describe('signalPlace', () => {
  it('names the field device and the channel of the signal', () => {
    expect(signalPlace(schematic(), start)).toBe('-S1 at -A1 DI3')
  })

  it('names only what the signal has', () => {
    expect(signalPlace(schematic(), { ...start, fieldDevice: undefined })).toBe('-A1 DI3')
    expect(signalPlace(schematic(), { ...start, channel: undefined })).toBe('-S1')
    expect(signalPlace(schematic(), { ...start, channel: undefined, fieldDevice: undefined })).toBe('')
  })
})

describe('exportedSignalComment', () => {
  it('gives the signal comment and the place when the program has no comment', () => {
    expect(exportedSignalComment(schematic(), start, '')).toBe('Start push button (-S1 at -A1 DI3)')
  })

  it('keeps the comment of the program and adds the place', () => {
    expect(exportedSignalComment(schematic(), start, 'Green button')).toBe('Green button (-S1 at -A1 DI3)')
  })

  it('does not add the place two times', () => {
    expect(exportedSignalComment(schematic(), start, 'Start (-S1 at -A1 DI3)')).toBe('Start (-S1 at -A1 DI3)')
  })

  it('gives the place alone when no comment exists', () => {
    expect(exportedSignalComment(schematic(), { ...start, comment: '' }, '')).toBe('-S1 at -A1 DI3')
  })
})
