import { clampRaw, isAnalogInputAddress, parseScale, rawFor, scaled, scaledText, sliderLimits } from '../analog'

// The pressure sensor of the class: 4-20 mA on %IW1, read as 4000 to 20000, is 0 to 16 barg.
const pressure = { rawLow: 4000, rawHigh: 20000, low: 0, high: 16, unit: 'barg' }

describe('the scale of an analog input', () => {
  it('turns 4000 to 20000 raw into 0 to 16 barg', () => {
    expect(scaled(4000, pressure)).toBe(0)
    expect(scaled(12000, pressure)).toBe(8)
    expect(scaled(20000, pressure)).toBe(16)
    expect(scaledText(10000, pressure)).toBe('6.00 barg')
  })

  it('does not limit the value to the range, so a broken wire shows below 0', () => {
    expect(scaled(0, pressure)).toBe(-4)
  })

  it('gives the raw value for a value of the process', () => {
    expect(rawFor(8, pressure)).toBe(12000)
  })

  it('reads the fields, also with a decimal comma, and refuses an empty raw range', () => {
    expect(parseScale({ rawLow: '4000', rawHigh: '20000', low: '0', high: '16', unit: ' barg ' })).toEqual(pressure)
    expect(parseScale({ rawLow: '0', rawHigh: '27648', low: '0', high: '2,5', unit: 'm' })?.high).toBe(2.5)
    expect(parseScale({ rawLow: '4000', rawHigh: '4000', low: '0', high: '16', unit: '' })).toBeNull()
    expect(parseScale({ rawLow: '', rawHigh: '20000', low: '0', high: '16', unit: '' })).toBeNull()
  })
})

describe('the raw value', () => {
  it('keeps the slider inside the type, from 0', () => {
    expect(sliderLimits('INT')).toEqual([0, 32767])
    expect(sliderLimits('WORD')).toEqual([0, 65535])
    expect(sliderLimits('DINT')).toEqual([0, 65535])
    expect(clampRaw(40000, 'INT')).toBe(32767)
    expect(clampRaw(-5, 'INT')).toBe(0)
    expect(clampRaw(12000.4, 'INT')).toBe(12000)
  })

  it('finds the address of an input word', () => {
    expect(isAnalogInputAddress('%IW1')).toBe(true)
    expect(isAnalogInputAddress('%iw100')).toBe(true)
    expect(isAnalogInputAddress('%IX0.0')).toBe(false)
    expect(isAnalogInputAddress('%QW1')).toBe(false)
    expect(isAnalogInputAddress(undefined)).toBe(false)
  })
})
