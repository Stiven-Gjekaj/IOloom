import { emptySchematic, type Schematic, type Signal } from '../../model/schematic'
import { isTrue, liveKey, liveMarks, type LiveValue } from '../live'

const signal = (over: Partial<Signal> & Pick<Signal, 'id' | 'name'>): Signal => ({
  dataType: 'BOOL',
  direction: 'I',
  comment: '',
  ...over,
})

function schematic(signals: Signal[]): Schematic {
  return { ...emptySchematic(), signals }
}

const values = (entries: Record<string, string | [string, boolean]>): Map<string, LiveValue> =>
  new Map(
    Object.entries(entries).map(([k, v]) => [
      liveKey(k),
      typeof v === 'string' ? { value: v, forced: false } : { value: v[0], forced: v[1] },
    ]),
  )

describe('the live marks', () => {
  it('reads the BOOL values of the debugger', () => {
    expect(isTrue('1')).toBe(true)
    expect(isTrue('TRUE')).toBe(true)
    expect(isTrue('true')).toBe(true)
    expect(isTrue('0')).toBe(false)
    expect(isTrue('FALSE')).toBe(false)
  })

  it('marks the field device and the card channel of a BOOL signal', () => {
    const s = schematic([
      signal({ id: 'a', name: 'Start', fieldDevice: { deviceId: 'S1' }, channel: { deviceId: 'A1', terminal: 'DI0' } }),
      signal({ id: 'b', name: 'Motor', direction: 'Q', fieldDevice: { deviceId: 'K1' } }),
    ])
    const marks = liveMarks(s, values({ start: '1', MOTOR: 'FALSE' }))
    expect(marks.devices.get('S1')).toEqual({ on: true, forced: false })
    expect(marks.devices.get('K1')).toEqual({ on: false, forced: false })
    expect(marks.channels.get('A1')?.get('DI0')).toEqual({ on: true, forced: false })
  })

  it('shows the value of an INT or REAL signal as text', () => {
    const s = schematic([
      signal({ id: 'a', name: 'Level', dataType: 'INT', fieldDevice: { deviceId: 'B1' } }),
      signal({ id: 'b', name: 'Flow', dataType: 'REAL', fieldDevice: { deviceId: 'B1' } }),
    ])
    expect(liveMarks(s, values({ Level: '42', Flow: '1.5' })).devices.get('B1')).toEqual({
      text: 'Level = 42, Flow = 1.5',
      forced: false,
    })
  })

  it('is on when one BOOL signal of a device is TRUE, and forced when one value is forced', () => {
    const s = schematic([
      signal({ id: 'a', name: 'A', fieldDevice: { deviceId: 'K1' } }),
      signal({ id: 'b', name: 'B', fieldDevice: { deviceId: 'K1' } }),
    ])
    expect(liveMarks(s, values({ A: ['0', true], B: '1' })).devices.get('K1')).toEqual({ on: true, forced: true })
    expect(liveMarks(s, values({ A: '0', B: '0' })).devices.get('K1')).toEqual({ on: false, forced: false })
  })

  it('marks nothing for a signal with no value', () => {
    const s = schematic([signal({ id: 'a', name: 'Start', fieldDevice: { deviceId: 'S1' } })])
    const marks = liveMarks(s, values({ Other: '1' }))
    expect(marks.devices.size).toBe(0)
    expect(marks.channels.size).toBe(0)
  })
})
